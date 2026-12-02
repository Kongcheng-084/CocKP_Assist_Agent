const {build,Platform,Arch}=require('electron-builder');
const fs=require('node:fs');
const path=require('node:path');
const {version}=require('../package.json');

if(!process.argv[2])throw Error('用法：node scripts/build-standalone.cjs <项目备份.kpproj>');
const seed=path.resolve(process.argv[2]);
if(!seed.endsWith('.kpproj')||!fs.statSync(seed).isFile())throw Error('请选择一个项目备份文件。');

build({
  targets:Platform.WINDOWS.createTarget('dir',Arch.x64),
  config:{
    appId:'local.keeperprep.standalone',
    productName:'KP备团台独立版',
    directories:{output:'release/'+version+'-standalone'},
    extraMetadata:{main:'desktop/local-main.mjs',keeperEdition:'standalone'},
    extraResources:[{from:seed,to:'starter.kpproj'}],
    files:[
      'desktop/{local-main.mjs,preload.cjs,store.mjs,extraction-jobs.mjs,map-assets.mjs,icon.png}',
      '!desktop/cloud-*',
      '!desktop/local-content.mjs',
      '!desktop/main.mjs',
      'lib/**',
      'ui/**',
      '!ui/lightless-data.js',
      '!ui/web-*',
      '!ui/local-first*',
      '!ui/local-db.mjs',
      'package.json'
    ]
  }
}).catch(error=>{console.error(error.message);process.exitCode=1;});
