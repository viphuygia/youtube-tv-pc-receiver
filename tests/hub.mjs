import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createLibrary} from '../library.ts';
import {launcher} from '../launcher.ts';

test('TV recommendations, queue advance, resume, persistence, clear, seek and timer',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tv-library-'));
  const file=path.join(dir,'library.json');
  t.after(()=>{if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);});
  const commands=[];
  const player={ready:()=>true,send:m=>commands.push(m),hide:async()=>{commands.push('hide');}};
  const {request,report}=createLibrary(file,player);
  const a={id:'123456789ab',title:'Cần Giờ',duration:120,position:33};
  const b={id:'abcdefghijk',title:'Tiếp theo',duration:240,position:1};
  report({current:null,tiles:[a,b],home:true});
  report({current:a,tiles:[],playing:true});
  assert.equal(request({op:'list'}).fallback,true);
  report({current:a,tiles:[a,b,b,{id:'bad'}],playing:true});
  assert.equal(request({op:'list'}).tiles.length,1);
  assert.throws(()=>request({op:'play',id:'../../x'}));
  assert.throws(()=>request({op:'seek',id:b.id,value:10}));
  request({op:'seek',id:a.id,value:50});
  assert.deepEqual(commands.pop(),{action:'seekTo',value:50});
  request({op:'favorite',id:a.id});
  request({op:'queue',id:b.id});
  assert.equal(createLibrary(file,player).request({op:'list'}).stars[0].id,a.id);
  const end={current:{...a,position:120},ended:true};
  report(end);report(end);
  assert.deepEqual(commands,[{action:'castVideo',videoId:b.id}]);
  report({current:b,playing:true});
  assert.equal(request({op:'list'}).queue.length,0);
  report({current:a,playing:true});report({current:b,playing:true});
  request({op:'play',id:a.id,value:true});
  report({current:{...a,position:0},playing:true});
  assert.deepEqual(commands.at(-1),{action:'seekTo',value:33});
  request({op:'auto',value:false});request({op:'queue',id:b.id});
  report(end);
  assert.equal(commands.length,3);
  request({op:'clear'});report({current:a,playing:true});
  assert.deepEqual(request({op:'list'}).recent,[]);
  request({op:'timer',value:15});request({op:'timer',value:30});
  t.mock.timers.tick(900000);assert.equal(commands.length,3);
  t.mock.timers.tick(900000);assert.equal(commands.at(-1),'hide');
});

test('launcher checks supported apps, screen, authorization and confirmation before dispatch',async()=>{
  const log=[];
  let settings={};
  const list=async()=>({rows:[{id:'imou_en',camera:true,running:true,window:true}],screens:[{number:2}]});
  const run=async(...args)=>{log.push(args);return 'sent';};
  const call=launcher(()=>settings,value=>settings=value,{list,run});
  const send=body=>call({id:'imou_en',...body},()=>true);
  await assert.rejects(send({op:'open',file:'other.exe'}));
  await assert.rejects(send({op:'open',id:'unknown'}));
  await assert.rejects(send({op:'close'}));
  await assert.rejects(send({op:'move',screen:5}));
  await assert.rejects(call({op:'open',id:'imou_en'},()=>false));
  assert.deepEqual(log,[]);
  await send({op:'pin',value:true});
  await send({op:'move',screen:2});
  await send({op:'close',confirm:true});
  assert.deepEqual(settings.imou_en,{pin:true,screen:2});
  assert.deepEqual(log,[['imou_en','move',2],['imou_en','close']]);
});

test('camera recovery ignores manual exits and stops after three crash restarts',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000});
  let settings={},result='off',opens=0,running=true;
  const list=async()=>({rows:[{id:'imou',camera:true,running}],screens:[]});
  const run=async(id,op)=>{
    if(op==='observe'){running=false;return result;}
    if(op==='open'){running=true;opens++;}
  };
  const call=launcher(()=>settings,value=>settings=value,{list,run});
  const start=()=>call({op:'recover',id:'imou',confirm:true,value:true},()=>true);
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  await start();await flush();t.mock.timers.tick(6000);await flush();
  assert.equal(opens,0);
  running=true;result='crash';
  await start();await flush();
  for(let i=0;i<3;i++){
    t.mock.timers.tick(5001);await flush();t.mock.timers.tick(4001);await flush();
  }
  assert.equal(opens,3);
  assert.equal(settings.imou.recover,false);
});
