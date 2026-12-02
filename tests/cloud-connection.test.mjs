import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {CloudConnection,validateProfile} from '../desktop/cloud-connection.mjs';
const profile={host:'keeper.example.com',user:'root',sshPort:22,localPort:4176,remotePort:4176,instanceId:'63a271d8-6465-4b9e-a038-1f5576050990'};
const good=()=>Response.json({ok:true,instanceId:profile.instanceId});
test('existing correct tunnel is reused and never killed on exit',async()=>{
  const c=new CloudConnection(profile,{fetchImpl:async()=>good(),spawnImpl:()=>assert.fail('Must reuse connection')});
  assert.equal(await c.connect(),'http://localhost:4176');assert.equal(c.child,null);c.close();
});
test('wrong local server is rejected before any credentials are sent',async()=>{
  const c=new CloudConnection(profile,{fetchImpl:async()=>Response.json({ok:true,instanceId:'wrong'}),spawnImpl:()=>assert.fail('Must not replace occupied port')});
  await assert.rejects(c.connect(),{code:'SERVER_MISMATCH'});c.close();
});
test('single SSH child, strict host checking, reconnect and owned cleanup',async()=>{
  let available=false,spawns=0,kills=0,last;
  const c=new CloudConnection(profile,{knownHosts:import.meta.filename,keyPath:import.meta.filename,fetchImpl:async()=>{if(available)return good();throw Error('offline');},spawnImpl:(exe,args,options)=>{
    spawns++;assert.ok(args.includes('StrictHostKeyChecking=yes'));assert.ok(args.includes('IdentitiesOnly=yes'));assert.ok(args.includes('127.0.0.1:4176:127.0.0.1:4176'));assert.equal(options.windowsHide,true);
    const child=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{kills++;child.emit('exit',0);};last=child;available=true;return child;
  }});
  const pending=c.connect();assert.equal(c.connect(),pending);await pending;assert.equal(spawns,1);
  available=false;last.emit('exit',1);await c.connect();assert.equal(spawns,2);c.close();assert.equal(kills,1);
  await assert.rejects(c.connect(),/已关闭/);
});
test('profile rejects command-like hosts and invalid ports',()=>{
  assert.throws(()=>validateProfile({...profile,host:'host; echo bad'}));assert.throws(()=>validateProfile({...profile,localPort:0}));
});
