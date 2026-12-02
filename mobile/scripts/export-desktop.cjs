const {spawn} = require('node:child_process');
const path = require('node:path');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(path.resolve('node_modules/electron/dist/electron.exe'), ['mobile/scripts/export-desktop.mjs'], {env, windowsHide:true, stdio:'inherit'});
child.on('error',error => {console.error(error);process.exitCode=1;});
child.on('exit',code => process.exit(code??1));
