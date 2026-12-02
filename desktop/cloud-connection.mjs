import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
export function validateProfile(p){
  if(!/^[a-zA-Z0-9.-]+$/.test(p.host)||!/^[a-zA-Z0-9_-]+$/.test(p.user)||![p.sshPort,p.localPort,p.remotePort].every(n=>Number.isInteger(n)&&n>0&&n<65536)||!/^[a-f0-9-]{36}$/.test(p.instanceId))throw Error('服务器连接配置无效。');
  return p;
}
export class CloudConnection{
  constructor(profile,{knownHosts,keyPath=path.join(os.homedir(),'.ssh','id_ed25519'),fetchImpl=fetch,spawnImpl=spawn,onLog=()=>{},onDisconnect=()=>{}}={}){
    this.profile=validateProfile(profile);this.knownHosts=knownHosts;this.keyPath=keyPath;this.fetchImpl=fetchImpl;this.spawnImpl=spawnImpl;this.onLog=onLog;this.onDisconnect=onDisconnect;
    this.origin=`http://localhost:${profile.localPort}`;this.child=null;this.pending=null;this.stopped=false;
  }
  async probe(){
    let response;
    try{response=await this.fetchImpl(this.origin+'/healthz',{signal:AbortSignal.timeout(2500),redirect:'error'});}catch{return false;}
    const result=await response.json().catch(()=>null);
    if(!response.ok||result?.ok!==true||result?.instanceId!==this.profile.instanceId)throw Object.assign(Error('连接地址被其他程序占用，或服务器身份不符。请关闭本机试用版后重试。'),{code:'SERVER_MISMATCH'});
    return true;
  }
  connect(){
    if(this.stopped)return Promise.reject(Error('客户端已关闭。'));
    if(!this.pending)this.pending=this.ensure().finally(()=>{this.pending=null;});
    return this.pending;
  }
  async ensure(){
    if(await this.probe())return this.origin;
    if(this.stopped)throw Error('客户端已关闭。');
    if(!this.child){
      try{await fs.access(this.keyPath);await fs.access(this.knownHosts);}catch{throw Error('缺少服务器连接凭据。请在这台电脑配置 SSH 密钥后重新连接。');}
      const p=this.profile,args=['-N','-T','-F','none','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=10','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2','-o','StrictHostKeyChecking=yes','-o',`UserKnownHostsFile=${this.knownHosts}`,'-i',this.keyPath,'-L',`127.0.0.1:${p.localPort}:127.0.0.1:${p.remotePort}`,'-p',String(p.sshPort),`${p.user}@${p.host}`];
      const exe=process.platform==='win32'?path.join(process.env.SystemRoot||'C:\\Windows','System32','OpenSSH','ssh.exe'):'ssh';
      const child=this.spawnImpl(exe,args,{windowsHide:true,stdio:['ignore','ignore','pipe']});this.child=child;
      child.stderr?.on('data',chunk=>this.onLog(String(chunk).slice(0,2000)));
      child.on('error',e=>{this.onLog(e.message);if(this.child===child)this.child=null;});
      child.on('exit',()=>{if(this.child===child)this.child=null;if(!this.stopped)this.onDisconnect();});
    }
    for(let i=0;i<24;i++){
      if(this.stopped)throw Error('客户端已关闭。');
      await new Promise(resolve=>setTimeout(resolve,500));
      if(await this.probe())return this.origin;
      if(!this.child)break;
    }
    throw Error('暂时无法连接云端。请检查网络，稍后重试。资料仍保存在服务器。');
  }
  close(){this.stopped=true;const child=this.child;this.child=null;child?.kill();}
}
