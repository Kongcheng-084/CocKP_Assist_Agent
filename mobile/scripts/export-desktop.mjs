import {app, BrowserWindow, session} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import * as Maps from '../../ui/map-core.mjs';

const mobile = path.resolve('mobile');
const snapshot = path.join(mobile, '.runtime', 'desktop-snapshot');
const data = path.join(mobile, '.runtime', 'data');
const profile = path.join(process.env.APPDATA, 'KeeperPrepClient');
const origin = 'http://localhost:4176';
app.setPath('userData', snapshot);
await fs.mkdir(data, {recursive: true});
await fs.cp(path.join(profile, 'Partitions/keeper-cloud/IndexedDB'), path.join(snapshot, 'Partitions/keeper-cloud/IndexedDB'), {recursive: true});
app.whenReady().then(async () => {
let win;
try {
  const client = session.fromPartition('persist:keeper-cloud');
  await client.protocol.handle('http', () => new Response('<!doctype html><title>Read-only snapshot</title>', {headers: {'Content-Type': 'text/html'}}));
  win = new BrowserWindow({show: false, webPreferences: {session: client, nodeIntegration: false, contextIsolation: true, sandbox: true}});
  await win.loadURL(origin);
  const info = await win.webContents.executeJavaScript(`(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('keeper-local-first-v1');
      r.onupgradeneeded = () => { r.transaction.abort(); reject(Error('Desktop database missing')); };
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    window.snapshotDB = db;
    window.snapshotRecords = prefix => new Promise((resolve,reject) => {
      const r = db.transaction('records').objectStore('records').getAll(IDBKeyRange.bound(prefix, prefix + '\\uffff'));
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const records = await snapshotRecords('project:');
    return records.map(r => ({title:r.state.title, id:r.state._projectId, dirty:!!r.dirty, archived:!!r.state._archived, kind:r.state.kind, facts:r.state.facts.length, descriptions:r.state.descriptions?.length||0, maps:Object.values(r.state.maps||{}).reduce((n,g)=>n+g.items.length,0), updatedAt:r.state.updatedAt}));
  })()`);
  console.log('LOCAL_PROJECTS', JSON.stringify(info));
  const candidates = info.filter(p => !p.archived && p.title.replace(/[的\s《》]/g, '') === '无光灯塔');
  if (candidates.length !== 1) throw Error('Expected exactly one matching local project, found ' + candidates.length);
  const selected = candidates[0];
  const result = await win.webContents.executeJavaScript(`(async () => {
    const project = (await snapshotRecords('project:')).find(r => r.state._projectId === ${JSON.stringify(selected.id)});
    const scope = project.state._pdfScope || project.state._projectId;
    const pages = await snapshotRecords('page:' + scope + ':');
    return {state: project.state, pages: pages.map(p => p.value)};
  })()`);
  const state = result.state;
  await fs.writeFile(path.join(data, 'project.json'), JSON.stringify(state));
  await fs.writeFile(path.join(data, 'pages.json'), JSON.stringify(result.pages));
  const bytesHash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  async function asset(relative, hash, key) {
    let bytes;
    for (const folder of [path.join(profile, 'local-files'), path.join(process.env.APPDATA, 'KeeperPrepDesk')]) {
      try { const found = await fs.readFile(path.join(folder, relative)); if (bytesHash(found) === hash) { bytes = found; break; } } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!bytes) {
      const base64 = await win.webContents.executeJavaScript(`(async () => {
        const r = await new Promise((resolve,reject) => {const q=snapshotDB.transaction('records').objectStore('records').get(${JSON.stringify(key)});q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
        if (!r?.bytes) return null;
        const b = new Uint8Array(r.bytes); let text='';
        for(let i=0;i<b.length;i+=16384)text+=String.fromCharCode(...b.subarray(i,i+16384));
        return btoa(text);
      })()`);
      if (base64) bytes = Buffer.from(base64, 'base64');
    }
    if (!bytes || bytesHash(bytes) !== hash) throw Error('Local asset missing or corrupt: ' + relative);
    const target = path.join(data, relative);
    await fs.mkdir(path.dirname(target), {recursive:true});
    await fs.writeFile(target, bytes);
    return bytes.length;
  }
  let total = 0;
  for (const id of Maps.mapAssets(state)) total += await asset(`projects/${state._projectId}/map-assets/${id}.png`, id, `image:${state._projectId}:${id}`);
  if (state.pdf) total += await asset(`documents/${state.pdf.id}/original.pdf`, state.pdf.id, `document:${state.pdf.id}`);
  const summary = {title:state.title, id:state._projectId, updatedAt:state.updatedAt, unsyncedLocalChanges:selected.dirty, facts:state.facts.length, descriptions:state.descriptions?.length||0, groups:state.aiGroups?.length||0, maps:Object.values(state.maps||{}).reduce((n,g)=>n+g.items.length,0), images:Maps.mapAssets(state).length, pdfPages:state.pdf?.pageCount||0, cachedPages:result.pages.length, assetBytes:total};
  await fs.writeFile(path.join(data,'snapshot-info.json'),JSON.stringify(summary,null,2));
  console.log('EXPORTED',JSON.stringify(summary));
  win.destroy(); app.exit(0);
} catch(error) { console.error(error); win?.destroy(); app.exit(1); }
});
