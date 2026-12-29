import {setup} from '../setup-iphone.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {once} from 'node:events';
import {X509Certificate} from 'node:crypto';
import express from 'express';
import {installSetup} from '../iphone-setup.ts';
import {installPcActions} from '../pc-actions.ts';

test('local iPhone setup enables trusted TLS, preserves existing files and blocks HTTP control',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tvpc-setup-'));
  let secure,ready=false;
  const app=express();
  app.use(express.json());
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();secure?.close();fs.rmSync(dir,{recursive:true,force:true});});
  const port=server.address().port;
  const host='http://127.0.0.1:'+port;
  const ip='192.168.7.23';
  installPcActions(app,{config:path.join(dir,'app.json'),tlsReady:()=>ready});
  installSetup(app,{dir,port,html:path.resolve('public/setup-iphone.html'),ip:()=>ip,
    local:req=>req.hostname==='127.0.0.1',url:()=> 'https://'+ip+':8548/remote',
    ready:()=>ready,custom:false,start:async()=>{
      secure=https.createServer({cert:fs.readFileSync(path.join(dir,'cert.pem')),key:fs.readFileSync(path.join(dir,'key.pem'))},app);
      secure.listen(0,'127.0.0.1');
      await once(secure,'listening');
      ready=true;
    }});
  await setup(port,()=>assert.fail('must not launch a duplicate'));
  const post=(url,origin=host)=>fetch(host+url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-TV-PC':'1'},body:'{}'});
  assert.equal((await post('/setup-iphone/enable','https://elsewhere.test')).status,403);
  assert.equal((await post('/setup-iphone/status').then(r=>r.json())).ready,false);
  const d=await post('/setup-iphone/enable').then(r=>r.json());
  assert.equal(d.ready,true);
  assert.match(d.rootQR,/^data:image\/png/);
  assert.equal((await fetch(host+'/iphone/invalid/TV-PC.cer')).status,404);
  const root=new X509Certificate(fs.readFileSync(path.join(dir,'iphone.cer')));
  assert.equal(root.fingerprint256,d.fingerprint);
  assert.equal(root.ca,true);
  assert.equal((await post('/setup-iphone/enable').then(r=>r.json())).fingerprint,d.fingerprint);
  assert.equal(fs.readdirSync(dir).filter(p=>p.includes('key')).length,1);
  const status=await new Promise((resolve,reject)=>{
    https.get({host:'127.0.0.1',headers:{Host:ip},port:secure.address().port,ca:root.toString(),path:'/setup-iphone',
      checkServerIdentity:(_,cert)=>checkServerIdentity(ip,cert)},r=>{r.resume();resolve(r.statusCode);}).on('error',reject);
  });
  assert.equal(status,403);
  const http=await import('node:http');
  const blocked=await new Promise((resolve,reject)=>{
    const req=http.request(host+'/api/pc/pair',{method:'POST',headers:{Host:ip,Origin:'http://'+ip,
      'Content-Type':'application/json','X-TV-PC':'1'}},r=>{r.resume();resolve(r.statusCode);});
    req.on('error',reject);req.end('{}');
  });
  assert.equal(blocked,403);
});

test('setup rejects a different site and does not launch a second server',async t=>{
  const app=express();
  app.get('/setup-iphone',(_,res)=>res.send('<html>other app</html>'));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  await assert.rejects(setup(server.address().port,()=>assert.fail('duplicate')),/ung dung khac/);
});
