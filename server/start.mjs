import path from 'node:path';
import {createKeeperServer} from './app.mjs';
try{process.loadEnvFile('.env');}catch(e){if(e.code!=='ENOENT')throw e;}
process.umask(0o077);
const port=Number(process.env.PORT||4176),host=process.env.HOST||'127.0.0.1';
const config={root:path.resolve(process.env.KEEPER_DATA_DIR||'server-data'),origin:process.env.KEEPER_ORIGIN||`http://localhost:${port}`,passwordHash:process.env.KEEPER_PASSWORD_HASH,masterKey:process.env.KEEPER_MASTER_KEY};
try{
  const app=await createKeeperServer(config);
  app.server.listen(port,host,()=>console.log(`KP 备团台：${config.origin}`));
  app.server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'端口已被占用，请停止旧服务或更换 PORT。':'服务启动失败。');process.exitCode=1;});
  let closing=false;
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;const force=setTimeout(()=>process.exit(1),25000);force.unref();await app.close();clearTimeout(force);});
}catch(e){console.error(e.message);process.exitCode=1;}
