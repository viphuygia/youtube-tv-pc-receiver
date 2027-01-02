import test from 'node:test';
import {pointerControl} from '../pointer.ts';
import {scryptSync} from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { installPcActions } from '../pc-actions.ts';
import { wireless } from '../wireless.ts';
import { startup } from '../startup.ts';

test('startup has fixed launcher modes and protects another installation', {skip:process.platform!=='win32'}, async()=>{
  let value='';
  const s=startup(process.cwd(), async(previous,next)=>{
    if(next!==undefined){assert.equal(previous,value);value=next;}
    return value;
  });
  assert.equal(await s.read(),'off');
  await s.change('remote');
  assert.equal(value,'"'+path.join(process.cwd(),'YouTubeTV.exe')+'" --remote-only');
  await s.change('tv');
  assert.equal(value,'"'+path.join(process.cwd(),'YouTubeTV.exe')+'"');
  await s.change('off');
  assert.equal(value,'');
  await assert.rejects(s.change('custom'));
  value='"D:\\Other\\YouTubeTV.exe"';
  assert.equal(await s.read(),'other');
  await assert.rejects(s.change('off'));
});

test('PC registration, pairing, fixed tasks and revocation', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvpc-'));
  const file = path.join(dir, 'PC test & output.cmd');
  fs.writeFileSync(file, '@echo off\r\necho TVPC_OK\r\n');
  const app = express();
  app.use(express.json());
  const calls = [];
  let cameraChanges=0;
  const receiver = installPcActions(app, {
    cameraChanged:()=>cameraChanges++,
    control:()=>{},
    setStartup:async mode=>mode,
    update:async target=>target ? {applied:target} : {latestCommit:'abc1234'},
    preferences:async()=>({startup:'off'}),
    config: path.join(dir, 'config.json'),
    pick: async () => ({path:file}),
    settings: async () => ({ onWake:'configured', onZeroVolume:'' }),
    automation: async trigger => { calls.push(trigger); return {success:true}; },
    status: () => 'OK'
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); fs.rmSync(dir, {recursive:true,force:true}); });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  // Simulate a LAN Host header via the HTTP client, keeping all traffic on loopback.
  const {request} = await import('node:http');
  const post = (action, payload = {}, local = false, token = '', cross = false) => new Promise((resolve,reject) => {
    const host = local ? new URL(origin).host : 'pc.lan';
    const req = request(origin + '/api/pc/' + action, {
      method:'POST', headers:{Host:host, Origin:cross ? 'http://elsewhere' : 'http://' + host,
        'Content-Type':'application/json', 'X-TV-PC':'1', Cookie:token}
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({statusCode:res.statusCode, cookie:res.headers['set-cookie']?.[0], ...JSON.parse(data)}));
    });
    req.on('error', reject);
    req.end(JSON.stringify(payload));
  });
  assert.equal((await post('code', {}, true, '', true)).statusCode,403);
  assert.equal((await post('list')).statusCode,401);
  assert.equal((await post('add', {}, true)).statusCode,200);
  assert.equal((await post('code')).statusCode,401);
  const ended=[];
  const oldPin=receiver.issuePin(reason=>ended.push(reason));
  const {code:localPin} = await post('code', {}, true);
  assert.notEqual(localPin,oldPin);
  assert.deepEqual(ended,['replaced']);
  assert.equal((await post('pair',{code:oldPin})).statusCode,403);
  const lockedPin=receiver.issuePin(reason=>ended.push(reason));
  for(let i=0;i<5;i++) assert.equal((await post('pair',{code:'000000'})).statusCode,403);
  assert.equal((await post('pair',{code:lockedPin})).statusCode,403);
  assert.deepEqual(ended,['replaced','locked']);
  const code=receiver.issuePin(reason=>ended.push(reason));
  assert.match(code,/^[1-9]\d{5}$/);
  assert.equal((await post('pair',{code:'000000'})).statusCode,403);
  const paired = await post('pair',{code});
  assert.deepEqual(ended,['replaced','locked','paired']);
  assert.equal(paired.token,undefined);
  assert.match(paired.cookie,/HttpOnly.*SameSite=Strict/);
  const token = paired.cookie.split(';')[0];
  assert.equal((await post('pair',{code})).statusCode,403);
  const phone = (action, body) => post(action, body, false, token);
  assert.equal((await post('agent/metrics')).statusCode,401);
  assert.equal((await phone('agent/jobs')).unlocked,false);
  assert.equal((await phone('agent/preferences')).startup,'off');
  assert.equal((await phone('agent/startup',{mode:'remote'})).statusCode,403);
  assert.equal((await phone('agent/execute',{key:'bogus'})).statusCode,400);
  assert.equal((await phone('agent/authorize')).statusCode,400);
  const update = target=>phone('agent/apply-update',{target});
  assert.equal((await post('agent/check-update')).statusCode,401);
  assert.equal((await phone('agent/check-update')).latestCommit,'abc1234');
  assert.equal((await update('abc1234')).statusCode,403);
  const maintenance = await post('agent/authorize',{},true);
  assert.equal((await phone('agent/unlock',{code:'000000'})).statusCode,403);
  assert.equal((await phone('agent/unlock',{code:maintenance.code})).statusCode,200);
  assert.equal((await phone('agent/unlock',{code:maintenance.code})).statusCode,403);
  assert.equal((await phone('agent/jobs')).unlocked,true);
  const edit=code=>phone('agent/settings-unlock',{code});
  const settings=()=>receiver.issuePin(reason=>ended.push(reason),'settings');
  assert.equal((await phone('agent/startup',{mode:'remote'})).statusCode,403);
  assert.equal((await phone('agent/save-preferences',{})).statusCode,403);
  const watch={section:'watch',revision:0,app:'Camera',screens:2};
  const recording={section:'recording',revision:0,streams:3,bitrate:3.5,drive:'D:'};
  const saveCamera=body=>phone('agent/save-camera',body);
  assert.equal((await post('agent/camera')).statusCode,401);
  assert.equal((await saveCamera(watch)).statusCode,403);
  assert.equal((await phone('preset',{name:'A',control:'play'})).statusCode,401);
  assert.equal((await edit(receiver.issuePin())).statusCode,403);
  const expired=settings();
  for(let i=0;i<5;i++) assert.equal((await edit('000000')).statusCode,403);
  assert.equal((await edit(expired)).statusCode,403);
  const otp=settings();
  assert.equal((await post('pair',{code:otp})).statusCode,403);
  assert.equal((await post('agent/settings-unlock',{code:otp})).statusCode,401);
  assert.equal((await edit(otp)).statusCode,200);
  assert.equal((await phone('agent/desktop',{action:'prepare'})).statusCode,403);
  assert.equal((await phone('agent/windows')).statusCode,403);
  assert.equal((await phone('agent/wireless',{action:'scan'})).statusCode,403);
  assert.equal((await phone('agent/close-window',{id:'invalid'})).statusCode,403);
  assert.equal((await phone('agent/screens')).ready,false);
  assert.equal((await phone('agent/open-share')).statusCode,403);
  assert.equal((await phone('agent/web',{op:'list'})).statusCode,403);
  assert.equal((await phone('agent/snapshot',{id:'missing',height:720})).statusCode,403);
  assert.equal((await phone('agent/passkey-create')).statusCode,403);
  assert.equal((await edit(otp)).statusCode,403);
  assert.equal((await phone('agent/jobs')).canEdit,true);
  assert.equal((await phone('agent/save-preferences',{})).statusCode,200);
  assert.equal((await saveCamera({...watch,screens:5})).statusCode,400);
  assert.equal((await saveCamera({...recording,bitrate:0})).statusCode,400);
  assert.equal((await saveCamera({...recording,drive:'D:/folder'})).statusCode,400);
  assert.equal((await saveCamera(watch)).camera.watch.revision,1);
  assert.equal((await post('agent/save-camera',{...watch,screens:3},true)).statusCode,409);
  assert.equal((await saveCamera(recording)).camera.recording.revision,1);
  assert.equal(cameraChanges,2);
  const camera=(await post('agent/camera',{},true)).camera;
  assert.deepEqual(camera.watch,{revision:1,app:'Camera',screens:2});
  assert.deepEqual(camera.recording,{revision:1,drive:'D:',streams:3,bitrate:3.5});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'config.json'),'utf8')).camera,camera);
  assert.equal((await phone('add',{file:'not-approved.exe'})).statusCode,400);
  assert.equal((await phone('add')).statusCode,200);
  assert.equal((await phone('preset',{name:'Test',control:'unknown'})).statusCode,400);
  assert.equal((await phone('preset',{name:'Test',control:'setVolume',volume:0})).statusCode,400);
  assert.equal((await phone('preset',{name:'Test',control:'setVolume',volume:15})).statusCode,200);
  const preset=(await phone('list')).tasks.at(-1);
  assert.equal(preset.name,'Test');
  assert.equal((await phone('rename',{id:preset.id,name:'Quiet'})).statusCode,200);
  assert.equal((await phone('list')).tasks.at(-1).name,'Quiet');
  assert.equal((await phone('remove',{id:preset.id})).statusCode,200);
  assert.equal((await phone('agent/startup',{mode:'custom'})).statusCode,400);
  assert.equal((await phone('agent/startup',{mode:'remote'})).mode,'remote');
  assert.equal((await update('main')).statusCode,400);
  assert.equal((await update('abc1234')).applied,'abc1234');
  assert.equal((await phone('agent/settings-lock')).statusCode,200);
  assert.equal((await phone('agent/jobs')).canEdit,false);
  assert.equal((await phone('agent/jobs')).unlocked,false);
  const fixed = '03849215';
  const changePin = pin=>post('agent/maintenance-pin',{pin},true);
  assert.equal((await phone('agent/maintenance-pin',{pin:fixed})).statusCode,403);
  assert.equal((await changePin('12')).statusCode,400);
  assert.equal((await changePin(fixed)).statusCode,200);
  assert.equal(fs.readFileSync(path.join(dir,'config.json'),'utf8').includes(fixed),false);
  assert.equal((await phone('agent/jobs')).unlocked,false);
  assert.equal((await phone('agent/jobs')).hasPin,true);
  assert.equal((await update('abc1234')).statusCode,403);
  assert.equal((await phone('agent/unlock',{code:fixed})).statusCode,403); // Never accept reusable PINs over LAN HTTP
  assert.equal((await changePin('826371')).statusCode,200);
  for(let i=0;i<5;i++) assert.equal((await phone('agent/unlock',{code:fixed})).statusCode,403);
  assert.equal((await phone('agent/unlock',{code:'826371'})).statusCode,403);
  assert.equal((await changePin(null)).statusCode,200);
  assert.equal((await phone('agent/jobs')).hasPin,false);
  assert.equal((await phone('agent/unlock',{code:'826371'})).statusCode,403);
  for (const a of ['code','revoke','add','remove']) assert.equal((await phone(a)).statusCode,401);
  const {tasks} = await phone('list');
  assert.equal(tasks.length,3);
  assert.equal(tasks[2].file,undefined);
  assert.equal((await phone('run',{id:'unknown'})).statusCode,404);
  assert.equal((await phone('run',{id:'zero_volume'})).statusCode,404);
  assert.equal((await phone('run',{id:'wake'})).statusCode,200);
  assert.deepEqual(calls,['wake']);
  assert.equal((await phone('run',{id:'wake'})).statusCode,429);
  if (process.platform === 'win32') {
    await wait(2050);
    assert.equal((await phone('run',{id:tasks[2].id})).statusCode,200);
    for (let i=0;i<50;i++) {
      const {history} = await phone('list');
      if (history[0].output.includes('TVPC_OK')) break;
      await wait(100);
    }
    assert.match((await phone('list')).history[0].output,/TVPC_OK/);
  }
  await post('remove',{id:tasks[2].id},true);
  assert.equal((await phone('list')).tasks.length,2);
  const second=(await post('pair',{code:receiver.issuePin()})).cookie.split(';')[0];
  assert.equal((await edit(settings())).statusCode,200);
  assert.equal((await post('agent/save-preferences',{},false,second)).statusCode,403);
  assert.equal((await post('agent/forget-others',{},false,second)).statusCode,403);
  const devices=(await phone('agent/devices')).devices;
  assert.equal(devices.length,2);
  assert.ok(!devices.some(d=>'key' in d || 'credential' in d));
  assert.equal((await post('agent/devices',{},false,second)).statusCode,403);
  assert.equal((await phone('agent/disconnect',{id:devices.find(d=>d.current).id})).statusCode,404);
  assert.equal((await phone('agent/disconnect',{id:devices.find(d=>!d.current).id})).statusCode,200);
  assert.equal((await post('list',{},false,second)).statusCode,401);
  assert.equal((await phone('agent/forget-others')).statusCode,200);
  assert.equal((await post('list',{},false,second)).statusCode,401);
  assert.equal((await phone('list')).canEdit,true);
  await post('revoke',{},true);
  assert.equal((await phone('list')).statusCode,401);
});

test('HTTPS protection PIN, secure pairing, persistent lockout, recovery and revocation', async t=>{
  const {execFileSync}=await import('node:child_process');
  const https=await import('node:https');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tvpc-tls-'));
  const config=path.join(dir,'remote.json');
  const bin=path.join(process.env.ProgramFiles||'','Git','usr','bin','openssl.exe');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const openssl=fs.existsSync(bin)?bin:'openssl';
  try {execFileSync(openssl,['version']);} catch {t.skip('OpenSSL required for the temporary test certificate');return;}
  execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=IP:127.0.0.1,DNS:pc.lan','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'ignore'});
  const cert=fs.readFileSync(path.join(dir,'cert.pem'));
  const key=fs.readFileSync(path.join(dir,'key.pem'));
  let cookie='', receiver, server, pending;
  const effects=[];
  const pointerActions=[];
  const pause=async()=>{if(pending){pending.started.resolve();await pending.resume.promise;}};
  async function interrupt(route,body,interruptRequest) {
    pending={started:Promise.withResolvers(),resume:Promise.withResolvers()};
    const request=post(route,body);
    try {
      await Promise.race([pending.started.promise,request.then(()=>assert.fail('request completed before pause'))]);
      await interruptRequest();
    } finally { pending.resume.resolve(); pending=undefined; }
    assert.equal((await request).status,403);
    assert.deepEqual(effects,[]);
  }
  async function start() {
    const app=express();
    app.use(express.json());
    receiver=installPcActions(app,{config,status:()=>'',desktopAction:async action=>{effects.push(action);},
      pointer:()=>({send:async cmd=>{pointerActions.push(cmd);return true;},stop:()=>pointerActions.push('stop')}),
      displays:{list:async()=>[{key:'hidden-screen',number:1,width:1920,height:1080,primary:true}],
        photo:async()=>{await pause();return Buffer.from([255,216,255,217]);}},
      radio:async(action,id)=>{
        if(action==='scan')return {state:'On',rows:[{name:'Speaker',paired:false,canPair:true,id:'secret-ID-12:34'}]};
        if(action==='pair'&&id==='secret-ID-12:34')return 'Paired';
        throw Error('invalid');
      },
      processes:async keys=>({ended:keys?.length||0,rows:[1,2].map(pid=>({app:'Imou_en',key:'private'+pid,pid,camera:true}))}),
      windows:async key=>({sent:key==='hidden-id',rows:[{key:'hidden-id',title:'Window A',app:'Sample'},{key:'hidden-id',dialog:true,app:'Imou_en',title:'Imou_en.exe - Application Error'}]}),
      settings:async()=>{await pause();return {onWake:'configured'};},
      pick:async()=>{await pause();return {path:''};},
      automation:async()=>{effects.push('wake');return {success:true};},
      preferences:async(changes,authorized)=>{
        await pause();
        if(authorized() && changes) effects.push('saved');
        return {name:'TV'};
      }
    });
    server=https.createServer({cert,key},app).listen(0,'127.0.0.1');
    await once(server,'listening');
  }
  await start();
  t.after(()=>server.close());
  const post=(action,body={})=>new Promise((resolve,reject)=>{
    const request=https.request({host:'127.0.0.1',port:server.address().port,ca:cert,method:'POST',
      path:'/api/pc/'+action,headers:{Host:'pc.lan',Origin:'https://pc.lan','Content-Type':'application/json','X-TV-PC':'1',Cookie:cookie}},res=>{
      let raw='';
      res.on('data',chunk=>raw+=chunk);
      res.on('end',()=>resolve({status:res.statusCode,...JSON.parse(raw),cookie:res.headers['set-cookie']?.[0]}));
    });
    request.on('error',reject);request.end(JSON.stringify(body));
  });
  const paired=await post('pair',{code:receiver.issuePin()});
  assert.match(paired.cookie,/Secure/);
  cookie=paired.cookie.split(';')[0];
  const unlock=code=>post('agent/unlock',{code});
  const recover=()=>post('agent/settings-unlock',{code:receiver.issuePin(undefined,'settings')});
  const save=pin=>post('agent/maintenance-pin',{pin,protect:true});
  const pin='930615';
  const desktop=(action,extra={})=>post('agent/desktop',{action,...extra});
  assert.equal((await desktop('prepare')).status,403);
  const radio=(action,key)=>post('agent/wireless',{action,key});
  assert.equal((await radio('scan')).status,403);
  assert.equal((await post('agent/windows')).status,403);
  assert.equal((await save(pin)).status,403);
  assert.equal((await recover()).status,200);
  const nearby=await radio('scan');
  assert.equal(nearby.rows[0].name,'Speaker');
  assert.ok(!JSON.stringify(nearby).includes('secret-ID'));
  const device=nearby.rows[0].key;
  assert.equal((await radio('forget',device)).status,400);
  assert.equal((await radio('pair','secret-ID-12:34')).status,400);
  assert.equal((await radio('other')).status,400);
  assert.equal((await radio('pair',device)).outcome,'Paired');
  assert.equal((await radio('pair',device)).status,400);
  assert.equal((await save('93061528')).status,400);
  assert.equal((await post('agent/maintenance-pin',{pin:'123456',settings:true})).status,400);
  assert.equal((await post('agent/maintenance-pin',{pin,settings:true,protect:false})).status,200);
  await new Promise(resolve=>server.close(resolve));
  const original=fs.readFileSync(config,'utf8');
  const legacy=JSON.parse(original);
  delete legacy.maintenancePin.digits;
  legacy.maintenancePin.protect=true;
  legacy.maintenancePin.digest=scryptSync('93061528',legacy.maintenancePin.salt,32,
    {N:32768,r:8,p:3,maxmem:64*1024*1024}).toString('hex');
  fs.writeFileSync(config,JSON.stringify(legacy));
  await start();
  assert.equal((await post('list')).sixDigits,false);
  assert.equal((await unlock('930615')).status,403);
  assert.equal((await unlock('93061528')).status,200);
  await new Promise(resolve=>server.close(resolve));
  fs.writeFileSync(config,original);
  await start();
  assert.equal((await post('list')).canEdit,false);
  assert.equal((await post('agent/jobs')).settingsPin,true);
  assert.equal((await post('agent/jobs')).sixDigits,true);
  assert.equal((await post('agent/jobs')).protected,false);
  assert.equal((await unlock(pin)).status,200);
  assert.equal((await post('list')).canEdit,true);
  await post('agent/settings-lock');
  assert.equal((await post('list')).canEdit,false);
  assert.equal((await recover()).status,200);
  assert.equal((await save(pin)).status,200);
  assert.ok(!fs.readFileSync(config,'utf8').includes(pin));
  assert.equal((await desktop('files',{path:'other'})).status,400);
  assert.equal((await desktop('unknown')).status,400);
  assert.equal((await desktop('restart')).status,400);
  assert.equal((await post('agent/passkey-save',{id:'invalid'})).status,403);
  const {key:ticket}=await desktop('prepare');
  assert.ok(ticket);
  assert.ok((await desktop('restart',{key:ticket})).remaining>0);
  assert.equal((await desktop('cancel')).remaining,0);
  assert.equal((await desktop('restart',{key:ticket})).status,400);
  await desktop('restart',{key:(await desktop('prepare')).key});
  await post('agent/settings-lock');
  assert.equal((await post('list')).locked,true);
  const beginMouse=()=>post('agent/pointer',{op:'start',confirm:true});
  assert.equal((await beginMouse()).status,403);
  for (const route of ['run','agent/launcher','agent/library','agent/events','agent/jobs','agent/save-preferences','agent/metrics','agent/startup','agent/camera','agent/save-camera','agent/screens','agent/open-share','agent/snapshot'])
    assert.equal((await post(route)).status,403);
  assert.equal((await unlock(pin)).status,200);
  assert.equal((await post('agent/jobs')).canEdit,true);
  const mouse=await beginMouse();
  assert.ok(mouse.id);
  assert.equal((await post('agent/pointer',{op:'move',id:mouse.id,x:5,y:6})).status,200);
  assert.equal((await post('agent/pointer',{op:'move',id:mouse.id,x:9000,y:6})).status,409);
  await post('agent/settings-lock');
  assert.deepEqual(pointerActions,['start','move 5 6','stop']);
  assert.equal((await unlock(pin)).status,200);
  assert.equal((await post('agent/pointer',{op:'left',id:mouse.id})).status,409);
  assert.equal((await post('agent/desktop-status')).remaining,0);
  const getWindow=async()=>(await post('agent/windows')).list[0];
  const processGroup=async()=>(await post('agent/windows')).processesByApp[0];
  const end=(id,count,extra={})=>post('agent/end-app',{id,count,confirm:true,...extra});
  const group=await processGroup();
  assert.equal(group.entries.length,2);
  assert.ok(!JSON.stringify(group).includes('private'));
  assert.equal((await end('private1',1)).status,409);
  assert.equal((await end(group.all,1)).status,409);
  assert.equal((await end(group.all,2,{pid:1})).status,409);
  assert.equal((await end(group.all,2,{confirm:false})).status,409);
  assert.equal((await end(group.all,2)).ended,2);
  assert.equal((await end(group.all,2)).status,409);
  assert.equal((await end((await processGroup()).entries[0].id,1)).ended,1);
  const closeWindow=id=>post('agent/close-window',{id});
  const popup=(await post('agent/windows')).list[1];
  assert.equal(popup.dialog,true);
  assert.equal((await closeWindow(popup.id)).status,409);
  assert.equal((await post('agent/close-window',{id:popup.id,confirmError:true})).status,200);
  const item=await getWindow();
  assert.equal(item.key,undefined);
  assert.equal((await closeWindow('hidden-id')).status,409);
  assert.equal((await closeWindow(item.id)).status,200);
  assert.equal((await closeWindow(item.id)).status,409);
  const snapshot=await post('agent/windows');
  const old=snapshot.list[0],stale=snapshot.processesByApp[0].all;
  await post('agent/settings-lock');
  assert.equal((await end(stale,2)).status,403);
  assert.equal((await closeWindow(old.id)).status,403);
  await recover();
  assert.equal((await closeWindow(old.id)).status,409);
  assert.equal((await end(stale,2)).status,409);
  assert.equal((await post('agent/screens')).ready,true);
  assert.equal((await post('agent/open-share',{url:'other'})).status,400);
  assert.equal((await post('agent/settings-lock',{})).status,200);
  assert.equal((await post('agent/web',{op:'list'})).status,403);
  await recover();
  assert.equal((await post('agent/snapshot',{height:4000,id:'missing'})).status,400);
  assert.equal((await post('agent/snapshot',{height:720,id:'missing'})).status,409);
  async function relock(){
    assert.equal((await post('agent/settings-lock')).status,200);
    assert.equal((await recover()).status,200);
  }
  await interrupt('agent/save-preferences',{defaultVolume:42},relock);
  const screen=(await post('agent/screens')).sources[0];
  assert.ok(screen.native);
  assert.equal(screen.key,undefined);
  const shot={native:true,id:screen.id,height:720};
  assert.equal((await post('agent/snapshot',{...shot,id:'hidden-screen'})).status,409);
  assert.equal((await post('agent/snapshot',{...shot,path:'extra'})).status,400);
  await interrupt('agent/snapshot',shot,relock);
  assert.equal((await post('agent/snapshot',shot)).status,409);
  assert.equal((await post('agent/add-app',{id:'other',file:'other.exe'})).status,400);
  const apps=(await post('agent/apps')).apps;
  assert.ok(apps.every(a=>!a.file));
  if(apps.length){
    assert.equal((await post('agent/add-app',{id:apps[0].id})).status,200);
    assert.equal((await post('agent/add-app',{id:apps[0].id})).status,400);
  }
  await interrupt('run',{id:'wake'},relock);
  await interrupt('add',{},relock);
  await interrupt('list',{},relock);
  assert.equal((await post('agent/preferences')).name,'TV');
  const now=Date.now;
  try {
    Date.now=()=>now()+121000;
    assert.equal((await save(null)).status,403);
    assert.equal((await post('agent/jobs')).canEdit,true);
    Date.now=()=>now()+901000;
    assert.equal((await post('list')).locked,true);
    assert.equal((await post('run')).status,403);
  } finally { Date.now=now; }
  assert.equal((await unlock(pin)).status,200);
  await post('agent/settings-lock');
  for(let i=0;i<5;i++) assert.equal((await unlock('99991234')).status,403);
  await new Promise(resolve=>server.close(resolve));
  await start();
  assert.equal((await unlock(pin)).status,429);
  assert.equal((await recover()).status,200);
  assert.equal((await save('201743')).status,200);
  await post('agent/settings-lock');
  assert.equal((await unlock(pin)).status,403);
  assert.equal((await unlock('201743')).status,200);
  await interrupt('agent/save-preferences',{name:'Updated'},()=>post('forget'));
  assert.equal((await unlock('201743')).status,401);
});

test('Bluetooth tickets expire, bind to the current session and never accept raw IDs',async t=>{
  t.mock.timers.enable({apis:['Date'],now:10000});
  const changes=[];
  const radio=wireless(async(action,id)=>{
    if(action==='list')return {state:'On',rows:[{id:'test-11:22',name:'Speaker',paired:true}]};
    changes.push([action,id]);
    return 'Unpaired';
  });
  const session=Symbol(),other=Symbol();
  const list=async()=>(await radio(session,{action:'list'},()=>true)).rows[0].key;
  const forget=(key,owner=session)=>radio(owner,{action:'forget',key},()=>true);
  const first=await list();
  await assert.rejects(forget(first,other));
  await assert.rejects(forget('test-11:22'));
  t.mock.timers.tick(120001);
  await assert.rejects(forget(first));
  const second=await list();
  await assert.rejects(radio(session,{action:'forget',key:second},()=>false));
  assert.deepEqual(changes,[]);
  await forget(second);
  await assert.rejects(forget(second));
  assert.deepEqual(changes,[['forget','test-11:22']]);
});

test('keyboard requires consent, current owner, single line and allowlisted keys',async()=>{
  const events=[];
  const control=pointerControl(()=>({send:async cmd=>{events.push(cmd);return true;},stop:()=>{}}));
  const send=(body,owner='phone')=>control.run(owner,body,()=>true);
  const old=await send({op:'start',confirm:true});
  assert.ok((await send({op:'key',id:old.id,key:'Tab'})).error);
  const {id}=await send({op:'start',confirm:true,keyboard:true});
  for(const text of ['', 'a\nb','\t','\0','x'.repeat(513),'\ud800'])
    assert.ok((await send({op:'text',id,text})).error);
  for(const key of ['Control','Win','Alt','Enter\nstop','F4'])
    assert.ok((await send({op:'key',id,key})).error);
  assert.ok((await send({op:'key',id,key:'Enter'},'other')).error);
  assert.ok((await send({op:'text',id,text:'Việt'.normalize('NFD')})).ok);
  control.stop();
  assert.ok((await send({op:'key',id,key:'Enter'})).error);
  assert.deepEqual(events,['start','start','text '+Buffer.from('Việt').toString('base64')]);
});

test('only the same phone can replace a stale mouse session',async()=>{
  const events=[];
  const control=pointerControl(()=>({send:async cmd=>{events.push(cmd);return true;},stop:()=>events.push('stop')}));
  const start=owner=>control.run(owner,{op:'start',confirm:true},()=>true);
  const old=await start('phone');
  assert.ok((await start('other')).error);
  const next=await start('phone');
  assert.notEqual(old.id,next.id);
  assert.ok((await control.run('phone',{op:'stop',id:old.id},()=>true)).error);
  assert.ok((await control.run('phone',{op:'left',id:next.id},()=>true)).ok);
  control.stop();
  assert.deepEqual(events,['start','stop','start','left','stop']);
});

test('PC pointer expires after 60 seconds and rejects another device', async()=>{
  const events=[];
  const control=pointerControl(()=>({send:async cmd=>{events.push(cmd);return true;},stop:()=>events.push('stop')}));
  const valid=()=>true;
  const {id}=await control.run('phone',{op:'start',confirm:true},valid);
  const now=Date.now;
  try{
    assert.ok((await control.run('other',{id,op:'left'},valid)).error);
    Date.now=()=>now()+61000;
    assert.ok((await control.run('phone',{id,op:'left'},valid)).error);
    assert.deepEqual(events,['start','stop']);
  }finally{Date.now=now;control.stop();}
});
