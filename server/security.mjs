import crypto from 'node:crypto';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import {atomicWrite} from '../desktop/store.mjs';
import {providerInfo} from '../ui/providers.mjs';

const scrypt=promisify(crypto.scrypt);
const validPasswordHash=value=>typeof value==='string'&&/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(value);
export const MIN_PASSWORD_LENGTH=6;
const validPassword=password=>typeof password==='string'&&password.length>=MIN_PASSWORD_LENGTH&&password.length<=256;
export const fail=(status,message,code)=>Object.assign(new Error(message),{status,code});
export async function passwordHash(password){
  if(!validPassword(password))throw Error('密码需要 '+MIN_PASSWORD_LENGTH+'–256 个字符。');
  const salt=crypto.randomBytes(16).toString('hex');
  const hash=await scrypt(password,salt,64);
  return `scrypt:${salt}:${hash.toString('hex')}`;
}
export async function verifyPassword(password,encoded){
  if(typeof password!=='string'||password.length>256)return false;
  const [,salt,hash]=encoded.split(':');
  const actual=await scrypt(password,salt,64);
  return crypto.timingSafeEqual(actual,Buffer.from(hash,'hex'));
}
export function validateConfig(config){
  if(!validPasswordHash(config.passwordHash))throw Error('请先运行 npm run server:setup 设置登录密码。');
  if(!/^[a-f0-9]{64}$/.test(config.masterKey||''))throw Error('服务器密钥未配置，请运行 server:setup。');
  const origin=new URL(config.origin);
  if(origin.origin!==config.origin||!['http:','https:'].includes(origin.protocol))throw Error('KEEPER_ORIGIN 必须是网站的完整访问地址，不含路径。');
  if(origin.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(origin.hostname))throw Error('公网部署必须配置 HTTPS 地址；本机试用可使用 localhost。');
}
export class Auth{
  constructor(config){
    this.config=config;this.sessions=new Map();this.attempts=new Map();
    this.passwordFile=path.join(config.root,'auth-password.json');
    // Changing the configured bootstrap hash and restarting is the offline reset path.
    this.bootstrap=crypto.createHash('sha256').update(config.passwordHash).digest('hex');
    this.hash=config.passwordHash;
  }
  async init(){
    try{
      const saved=JSON.parse(await fs.readFile(this.passwordFile,'utf8'));
      if(typeof saved?.bootstrap!=='string'||!/^[a-f0-9]{64}$/.test(saved.bootstrap)||!validPasswordHash(saved.hash))throw Error('登录密码记录格式损坏，请从服务器恢复。');
      if(saved.bootstrap===this.bootstrap)this.hash=saved.hash;
    }catch(error){if(error.code!=='ENOENT')throw error;}
    return this;
  }
  session(req){
    const token=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('keeper_session='))?.slice(15);
    const s=this.sessions.get(token);
    if(s&&s.expires>Date.now())return s;
    if(s)this.sessions.delete(token);
    return null;
  }
  cookie(token,maxAge=604800){return `keeper_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.config.origin.startsWith('https:')?'; Secure':''}`;}
  require(req){const s=this.session(req);if(!s)throw fail(401,'登录已过期，请重新登录。','AUTH');return s;}
  mutation(req,session){
    if(req.headers.origin!==this.config.origin||req.headers['sec-fetch-site']==='cross-site')throw fail(403,'拒绝来自其他网站的操作。');
    if(session&&req.headers['x-csrf-token']!==session.csrf)throw fail(403,'页面验证已失效，请刷新重试。','CSRF');
  }
  limit(req,purpose){
    // Do not trust arbitrary forwarded IP headers. Behind Caddy this is a shared owner-only rate limit.
    const key=purpose+':'+(req.socket.remoteAddress||'local'),now=Date.now();
    for(const [k,a] of this.attempts)if(a.until<now)this.attempts.delete(k);
    const a=this.attempts.get(key)||{count:0,until:now+15*60000};
    if(a.count>=8||this.attempts.size>1000)throw fail(429,'尝试次数过多，请 15 分钟后重试。');
    a.count++;this.attempts.set(key,a);
    return key;
  }
  newSession(){
    const now=Date.now();
    for(const [k,s] of this.sessions)if(s.expires<now)this.sessions.delete(k);
    if(this.sessions.size>=50)this.sessions.delete(this.sessions.keys().next().value);
    const token=crypto.randomBytes(32).toString('hex'),session={token,csrf:crypto.randomBytes(24).toString('hex'),expires:now+604800000};
    this.sessions.set(token,session);return session;
  }
  async login(req,password){
    const key=this.limit(req,'login'),hash=this.hash;
    if(!await verifyPassword(password,hash)||hash!==this.hash)throw fail(401,'密码不正确。');
    this.attempts.delete(key);
    return this.newSession();
  }
  async changePassword(req,{currentPassword,newPassword,confirmPassword}={}){
    if(!validPassword(newPassword))throw fail(400,'新密码需要 '+MIN_PASSWORD_LENGTH+'–256 个字符。');
    if(newPassword!==confirmPassword)throw fail(400,'两次输入的新密码不一致。');
    if(newPassword===currentPassword)throw fail(400,'请设置一个不同的新密码。');
    const key=this.limit(req,'change');
    if(!await verifyPassword(currentPassword,this.hash))throw fail(400,'当前密码不正确。','BAD_PASSWORD');
    const hash=await passwordHash(newPassword);
    await atomicWrite(this.passwordFile,JSON.stringify({bootstrap:this.bootstrap,hash}),{mode:0o600});
    this.hash=hash;
    this.attempts.delete(key);
    this.sessions.clear();
    return this.newSession();
  }
}
export class KeyVault{
  constructor(root,masterKey){this.root=root;this.master=Buffer.from(masterKey,'hex');}
  async get(id){
    providerInfo(id);let bytes;
    try{bytes=await fs.readFile(path.join(this.root,`${id}.sealed`));}catch(e){if(e.code==='ENOENT')return '';throw e;}
    try{const cipher=crypto.createDecipheriv('aes-256-gcm',this.master,bytes.subarray(0,12));cipher.setAAD(Buffer.from(id));cipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString();}
    catch{throw Error('服务器密钥无法解密，请检查配置或重新保存 API Key。');}
  }
  async set(id,value){
    providerInfo(id);
    if(typeof value!=='string'||!/^[-A-Za-z0-9_.]{16,512}$/.test(value.trim()))throw fail(400,'密钥格式不正确。');
    const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',this.master,iv);cipher.setAAD(Buffer.from(id));
    const encrypted=Buffer.concat([cipher.update(value.trim()),cipher.final()]);
    const file=path.join(this.root,`${id}.sealed`);
    await atomicWrite(file,Buffer.concat([iv,cipher.getAuthTag(),encrypted]));await fs.chmod(file,0o600);
    return {provider:id,configured:true};
  }
}
