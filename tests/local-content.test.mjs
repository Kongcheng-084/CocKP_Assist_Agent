import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import crypto from 'node:crypto';
import {LocalContent} from '../desktop/local-content.mjs';
test('reuses verified original local files and keeps them after the original is unavailable',async()=>{
 const parent=path.resolve('.runtime/local-content-tests');await fs.mkdir(parent,{recursive:true});const root=await fs.mkdtemp(path.join(parent,'test-')),legacy=path.join(root,'legacy'),cache=path.join(root,'cache');
 const bytes=Buffer.from('%PDF-local-fixture'),id=crypto.createHash('sha256').update(bytes).digest('hex'),original=path.join(legacy,'documents',id,'original.pdf');await fs.mkdir(path.dirname(original),{recursive:true});await fs.writeFile(original,bytes);
 const content=new LocalContent({root:cache,legacy,ui:path.resolve('ui'),origin:'http://localhost:4176',network:()=>assert.fail('Original content must not use bandwidth')});
 assert.deepEqual(Buffer.from(await(await content.immutable('/api/pdf/'+id)).arrayBuffer()),bytes);await fs.rename(legacy,path.join(root,'legacy-disabled'));
 assert.deepEqual(Buffer.from(await(await content.immutable('/api/pdf/'+id)).arrayBuffer()),bytes);
 assert.equal((await content.serve(new Request('http://other.example/'))).status,403);
 assert.ok(root.startsWith(parent+path.sep));await fs.rm(root,{recursive:true,force:true});
});
