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

test('concurrent monitoring requests share one measurement',async()=>{
 let runs=0;
 const read=cached(1000,async()=>++runs);
 assert.deepEqual(await Promise.all([read(),read(),read()]),[1,1,1]);
 assert.equal(await read(),1);
});
