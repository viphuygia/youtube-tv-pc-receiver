import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

if (process.platform !== 'win32') throw Error('Build on Windows');
fs.mkdirSync('dist-server',{recursive:true});
const stage=fs.mkdtempSync('dist-server/stage-');
const root=path.join(stage,'TV-PC');
fs.mkdirSync(root);
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
fs.writeFileSync(path.join(root,'release.json'),JSON.stringify({version}));
const copy=(from,to=from)=>fs.cpSync(from,path.join(root,to),{recursive:true});
for (const file of ['dist','public','bin/TvWindowManager.exe','LICENSE','REMOTE.md','CAMERA.md']) copy(file);
copy(process.execPath,'node.exe');
copy('bin/TVScreen.exe');
copy('YouTubeTV.exe');
copy('SETUP-IPHONE.bat');
copy('setup-iphone.cjs');
await build({entryPoints:['server.ts'],outfile:path.join(root,'server.mjs'),bundle:true,platform:'node',format:'esm',packages:'external'});
// Copy the installed production dependency graph, preserving nested resolutions.
const included=new Set();
function include(name,from='.') {
  let dir=from, source;
  while (true) {
    source=path.join(dir,'node_modules',name);
    if (fs.existsSync(path.join(source,'package.json'))) break;
    if (dir==='.') throw Error('Missing runtime dependency: '+name);
    dir=path.dirname(dir);
  }
  if (included.has(source)) return;
  included.add(source);
  fs.cpSync(source,path.join(root,source),{recursive:true,filter:f=>path.basename(f)!=='node_modules'});
  const manifest=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8'));
  for (const dep of Object.keys(manifest.dependencies || {})) {
    if (!manifest.optionalDependencies?.[dep] && !dep.startsWith('@types/')) include(dep,source);
  }
}
for (const name of ['puppeteer-core','ipaddr.js','@peculiar/x509','reflect-metadata','@simplewebauthn/server','express','ws','qrcode','yt-cast-receiver','@patrickkfkan/peer-dial']) include(name);
fs.writeFileSync(path.join(root,'TV-PC.cmd'),[
  '@echo off','cd /d "%~dp0"','title TV PC Agent','echo http://localhost:8547/remote#pair',
  'echo Press Ctrl+C to stop TV PC.','"node.exe" server.mjs','pause',''
].join('\r\n'));
const archive=path.resolve('dist-server','TV-PC-Windows-'+process.arch+'-v'+version+'.zip');
execFileSync('tar.exe',['-a','-cf',archive,'-C',stage,'TV-PC']);
console.log(archive,Math.round(fs.statSync(archive).size/1048576)+' MiB');
if (process.argv.includes('--installer')) {
  for (const file of ['resources/app.ico','stop.bat','tat-tv.bat']) copy(file);
  const compiler=[process.env.ISCC_PATH,...[process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,'Programs'),
    process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(p=>path.join(p,'Inno Setup 6','ISCC.exe'))]
    .find(p=>p && fs.existsSync(p));
  if (!compiler) throw Error('Inno Setup 6 required');
  execFileSync(compiler,['/Qp','/DPackageDir='+path.resolve(root),'installer.iss'],{stdio:'inherit'});
}
