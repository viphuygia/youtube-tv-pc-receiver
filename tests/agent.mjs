import test from 'node:test';
import assert from 'node:assert/strict';
import { maintenance, packageArgs, parseTable } from '../maintenance.ts';
import { cached } from '../monitor.ts';

test('WinGet table and exact single-package arguments',()=>{
 const [row]=parseTable('Name    Id            Version Available\n-----------------------------------\nVLC     VideoLAN.VLC  3.0.20  3.0.24');
 assert.deepEqual(row,{name:'VLC',id:'VideoLAN.VLC',version:'3.0.20',available:'3.0.24'});
 for (const op of ['upgrade','uninstall','install']) {
   assert.deepEqual(packageArgs({...row,op}), [op,'--id',row.id,'--exact','--version',op==='upgrade'?row.available:row.version,'--source','winget','--disable-interactivity']);
 }
 assert.throws(()=>packageArgs({...row,id:'--all',op:'upgrade'}));
 assert.throws(()=>packageArgs({...row,version:'--force',op:'install'}));
});

test('one-use package approval bound to the selected package, device and maintenance window', async()=>{
 const ran=[];
 const m=maintenance(async item=>{ ran.push(item);return 'ok'; });
 for(const op of ['upgrade','install','uninstall','patch']){
   const item={name:'Demo',id:'Example.Demo',version:'1',available:'2',op};
   const key=m.offer('alice',item);
   const body={key,confirm:item.id};
   await assert.rejects(m.request('execute',body,'alice',false));
   m.permit('alice');m.permit('bob');
   await assert.rejects(m.request('execute',body,'bob',false));
   await assert.rejects(m.request('execute',{key,confirm:'Other.App'},'alice',false));
   await m.request('execute',{...body,op:'other'},'alice',false);
   await assert.rejects(m.request('execute',body,'alice',false));
   assert.deepEqual(ran.at(-1),item);
   m.clear();
 }
 assert.equal(ran.length,4);
});

test('locking drops pending approvals only for the locked device',async()=>{
 const m=maintenance(async()=> 'ok');
 const item={name:'Demo',id:'Example.Demo',version:'1',op:'install'};
 const ticket=owner=>({key:m.offer(owner,item),confirm:item.id});
 const alice=ticket('alice'), bob=ticket('bob');
 m.permit('alice'); m.permit('bob');
 m.lock('alice'); m.permit('alice');
 await assert.rejects(m.request('execute',alice,'alice',false));
 await m.request('execute',bob,'bob',false);
 m.permit('alice',Date.now()-1);
 assert.equal((await m.request('jobs',{},'alice',false)).unlocked,false);
});

test('concurrent monitoring requests share one measurement',async()=>{
 let runs=0;
 const read=cached(1000,async()=>++runs);
 assert.deepEqual(await Promise.all([read(),read(),read()]),[1,1,1]);
 assert.equal(await read(),1);
});

test('restart waits 30 seconds, respects cancellation, expiry and owner, never invokes Windows',async t=>{
 const {desktop}=await import('../desktop.ts');
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000});
 const runs=[];
 const panel=desktop(async action=>{runs.push(action);});
 let valid=true;
 const send=(action,key,owner='alice')=>panel.request(owner,{action,key},()=>valid);
 const prepare=async()=> (await send('prepare')).key;
 const key=await prepare();
 await assert.rejects(send('restart',key,'bob'));
 t.mock.timers.tick(61000);
 await assert.rejects(send('restart',key));
 await send('restart',await prepare());
 await assert.rejects(send('files'));
 t.mock.timers.tick(29999);
 assert.deepEqual(runs,[]);
 await send('cancel');
 t.mock.timers.tick(1000);
 assert.deepEqual(runs,[]);
 await send('restart',await prepare());
 valid=false;
 t.mock.timers.tick(30000);
 assert.deepEqual(runs,[]);
 valid=true;
 await send('restart',await prepare());
 t.mock.timers.tick(30000);
 assert.deepEqual(runs,['restart']);
 await Promise.resolve();
 t.mock.timers.tick(3000);
 await send('processes');
 assert.deepEqual(runs,['restart','processes']);
});
