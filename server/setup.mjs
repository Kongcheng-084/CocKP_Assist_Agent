import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseEnv} from 'node:util';
import {MIN_PASSWORD_LENGTH,passwordHash} from './security.mjs';

function hiddenPassword(label){
  if(!process.stdin.isTTY)throw Error('请在交互式终端运行设置，密码不会回显。');
  process.stdout.write(label);process.stdin.setEncoding('utf8');process.stdin.setRawMode(true);process.stdin.resume();
  return new Promise((resolve,reject)=>{let value='';const done=(error)=>{process.stdin.off('data',onData);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');error?reject(error):resolve(value);};
    const onData=chunk=>{for(const c of chunk){if(c==='\u0003')return done(Error('已取消。'));if(c==='\r'||c==='\n')return done();if(c==='\u007f'||c==='\b'){value=[...value].slice(0,-1).join('');continue;}if(c>=' '&&value.length<256)value+=c;}};
    process.stdin.on('data',onData);
  });
}
try{
  const args=process.argv.slice(2),domain=args.find(x=>x.startsWith('--domain='))?.slice(9),file=path.resolve('.env');let old={};
  try{old=parseEnv(await fs.readFile(file,'utf8'));if(!args.includes('--reset-password'))throw Error('.env 已存在。修改密码请添加 --reset-password；不要删除现有加密主密钥。');}catch(e){if(e.code!=='ENOENT')throw e;}
  if(domain&&!/^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(domain))throw Error('域名格式无效，只填写域名，不含 https:// 或路径。');
  const password=await hiddenPassword('设置登录密码（至少 '+MIN_PASSWORD_LENGTH+' 个字符，不回显）：');
  if(password!==await hiddenPassword('再次输入密码：'))throw Error('两次密码不一致，未修改配置。');
  const hash=await passwordHash(password),master=old.KEEPER_MASTER_KEY||crypto.randomBytes(32).toString('hex'),host=domain||old.KEEPER_DOMAIN||'';
  if(!/^[a-f0-9]{64}$/.test(master))throw Error('已有加密主密钥格式无效，请检查原配置。');
  const data={...old,KEEPER_DOMAIN:host,KEEPER_ORIGIN:host?'https://'+host:'http://localhost:4176',KEEPER_PASSWORD_HASH:hash,KEEPER_MASTER_KEY:master,KEEPER_DATA_DIR:old.KEEPER_DATA_DIR||'server-data',HOST:old.HOST||'127.0.0.1',PORT:old.PORT||'4176'};
  await fs.writeFile(file,Object.entries(data).map(([k,v])=>`${k}=${v}`).join('\n')+'\n',{mode:0o600});await fs.chmod(file,0o600);
  console.log('配置已写入 .env。请妥善保存此文件；不要上传到 Git 仓库。');
  console.log(host?'运行 docker compose up -d --build 启动网站。':'运行 npm run server 后访问 http://localhost:4176。');
}catch(e){console.error(e.message);process.exitCode=1;}
