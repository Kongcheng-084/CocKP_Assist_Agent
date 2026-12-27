const fs=require('node:fs'),path=require('node:path'),asar=require('@electron/asar');
const standalone=process.argv.includes('--standalone');
const version=JSON.parse(fs.readFileSync('package.json')).version,file=path.resolve('release/'+version+(standalone?'-standalone':'')+'/win-unpacked/resources/app.asar'),files=asar.listPackage(file).map(x=>x.replaceAll('\\','/'));
for(const name of ['image-materials.mjs','image-materials-ui.mjs','image-materials.css'])if(!files.includes('/ui/'+name))throw new Error('Release missing '+name);
for(const required of ['/ui/auto-wall.mjs','/desktop/extraction-jobs.mjs','/ui/citation-check.mjs','/ui/extraction-check-ui.mjs','/desktop/map-assets.mjs','/ui/map-core.mjs','/ui/card-layers.mjs','/ui/description-editor.mjs','/ui/map-editor.mjs','/ui/map-background.mjs','/ui/map-export.mjs','/ui/map-editor.css','/ui/wall-arrangement.mjs','/ui/review-plan.mjs','/ui/extraction-recovery.mjs','/ui/character-data.js','/ui/character-ui.mjs','/ui/card-policy.mjs','/ui/extraction-plan.mjs','/ui/surfaces.css','/ui/mosaic.css','/ui/ai-workspace.mjs','/ui/providers.mjs','/ui/desktop-bootstrap.mjs','/lib/keeper-api.mjs'])if(!files.includes(required))throw new Error('Release missing '+required);
if(files.some(x=>/(^|\/)(\.env[^/]*|openai-key\.dat|deepseek-key\.dat|original\.pdf|test-user|\.runtime)(\/|$)/.test(x)))throw new Error('Private file in release');
const p=JSON.parse(asar.extractFile(file,'package.json'));if(p.version!==version)throw new Error('Unexpected release version');
if(standalone){
  if(p.keeperEdition!=='standalone'||p.main!=='desktop/local-main.mjs'||!files.includes('/desktop/local-main.mjs'))throw new Error('Standalone entry missing');
  if(files.some(name=>name.startsWith('/desktop/cloud-')||name==='/ui/lightless-data.js'||name.endsWith('.kpproj')))throw new Error('Extra scenario or cloud connection files in standalone package');
  if(!fs.statSync(path.join(path.dirname(file),'starter.kpproj')).size)throw new Error('Missing starter project');
}else{
  for(const name of ['desktop/main.mjs','desktop/cloud-main.mjs','desktop/cloud-connection.mjs','desktop/cloud-profile.json','desktop/cloud-known_hosts','desktop/cloud-loading.html'])if(!files.includes('/'+name))throw new Error('Cloud client file missing: '+name);
  if(!asar.extractFile(file,'desktop/main.mjs').toString().includes('./cloud-main.mjs'))throw new Error('Cloud entry missing');
}
for(const name of ['desktop/tutorial.mjs','desktop/local-content.mjs','lib/tutorial-page.mjs','ui/tutorial-bootstrap.mjs','ui/tutorial-guide.mjs','ui/tutorial-guide.css'])if(!files.includes('/'+name))throw new Error('Tutorial file missing: '+name);
if(!asar.extractFile(file,'ui/providers.mjs').toString().includes('https://api.deepseek.com/chat/completions'))throw new Error('DeepSeek not included');
if(files.some(x=>/\/(scripts|tests|\.runtime)\//.test(x)))throw new Error('Development test code included');
for(const entry of files.filter(x=>/\.(mjs|cjs|js|css|html)$/.test(x))){if(!asar.extractFile(file,entry.slice(1).replaceAll('/',path.sep)).equals(fs.readFileSync(path.resolve('.'+entry))))throw new Error('Packaged source is stale: '+entry);}
console.log(JSON.stringify({release:version,edition:standalone?'standalone':'cloud',requiredFiles:'passed',privateFiles:'excluded',files:files.length}));
