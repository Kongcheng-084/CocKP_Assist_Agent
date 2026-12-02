const {build,Platform,Arch}=require('electron-builder');
const {version}=require('../package.json');
build({targets:Platform.WINDOWS.createTarget('dir',Arch.x64),config:{directories:{output:'release/'+version}}}).catch(e=>{console.error(e.message);process.exitCode=1;});
