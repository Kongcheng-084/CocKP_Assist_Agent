import fs from 'node:fs/promises';
import path from 'node:path';

const mobile = path.resolve('mobile');
const assets = path.join(mobile, '.runtime/build/assets');
await fs.mkdir(path.join(assets,'ui/shared'),{recursive:true});
for (const file of ['index.html','mobile.css','mobile.mjs']) {
  await fs.copyFile(path.join(mobile,'ui',file),path.join(assets,'ui',file));
}
for (const file of ['character-data.js','core.js','map-core.mjs','character-ui.mjs']) {
  await fs.copyFile(path.join('ui',file),path.join(assets,'ui/shared',file));
}
await fs.cp('ui/vendor/pdfjs',path.join(assets,'ui/shared/vendor/pdfjs'),{recursive:true});
await fs.cp(path.join(mobile,'.runtime/data'),path.join(assets,'data'),{recursive:true});
await fs.copyFile('desktop/icon.png',path.join(mobile,'android/res/drawable/icon.png'));
console.log('Prepared offline Android assets.');
