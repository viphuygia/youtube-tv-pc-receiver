import puppeteer from 'puppeteer-core';
import {installPcActions} from '../pc-actions.ts';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import https from 'node:https';
import assert from 'node:assert/strict';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tvpc-browser-'));
let browser,server,page;
try{
 const openssl=path.join(process.env.ProgramFiles||'','Git','usr','bin','openssl.exe');
 execFileSync(fs.existsSync(openssl)?openssl:'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=tvpc.test','-addext','subjectAltName=DNS:tvpc.test','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'ignore'});
 const app=express(),runs=[];
 app.use(express.json());
 app.use(express.static('public'));
 app.get('/remote',(_,res)=>res.sendFile(path.resolve('public/remote.html')));
 app.post('/api/pc/agent/metrics',(_,res)=>res.json({gpu:[],total:100,free:45,at:Date.now(),cpu:4}));
 const receiver=installPcActions(app,{config:path.join(dir,'config.json'),settings:async()=>({}),
   status:()=>'PC test',desktopAction:async action=>{runs.push(action);},
   preferences:async()=>({defaultVolume:35,displays:[],taskOptions:[],startup:'off',name:'TV'})});
 app.get('/api/status',(req,res)=>res.json({protected:receiver.protected(),locked:receiver.protected()&&!receiver.allowed(req),isStandby:true}));
 server=https.createServer({cert:fs.readFileSync(path.join(dir,'cert.pem')),key:fs.readFileSync(path.join(dir,'key.pem'))},app).listen(0,'127.0.0.1');
 await once(server,'listening');
 browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),headless:true,acceptInsecureCerts:true,args:['--no-proxy-server','--host-resolver-rules=MAP tvpc.test 127.0.0.1']});
 page=await browser.newPage();
 page.setDefaultTimeout(7500);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e);console.log(e.message);});
 await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
 const client=await page.createCDPSession();
 await client.send('WebAuthn.enable');
 await client.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
 await page.goto('https://tvpc.test:'+server.address().port+'/remote#pc');
 const post=(route,body)=>page.evaluate(async(route,body)=>{
   const res=await fetch('/api/pc/'+route,{method:'POST',headers:{'X-TV-PC':'1','Content-Type':'application/json'},body:JSON.stringify(body)});
   return res.status;
 },route,body);
 assert.equal(await post('pair',{code:receiver.issuePin()}),200);
 assert.equal(await post('agent/settings-unlock',{code:receiver.issuePin(undefined,'settings')}),200);
 assert.equal(await post('agent/maintenance-pin',{pin:'59186432',protect:true}),200);
 await page.reload();
 const click=async s=>{await page.waitForSelector(s,{visible:true});await page.click(s);};
 await click('#restart:enabled');
 await click('#backPower');
 assert.equal(await page.$eval('#powerPending',el=>el.hidden),true);
 await click('#restart:enabled');
 await click('#startPower');
 await click('#cancelPower');
 await page.waitForSelector('#powerPending[hidden]');
 await click('#files:enabled');
 await page.waitForFunction(()=>document.querySelector('#desktopNote').textContent.includes('Explorer'));
 assert.deepEqual(runs,['files']);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 console.log('390px dashboard: confirmed, cancelled, opened simulated Explorer');
 await click('[data-page=preferences]');
 await click('#devicePanel summary');
 await click('#saveKey');
 await page.waitForSelector('#removeKey',{visible:true});
 await click('#lockNow');
 await click('#useKey');
 await page.waitForSelector('#workspace',{visible:true});
 assert.deepEqual(errors,[]);
 assert.equal(await post('agent/devices',{}),200);
 console.log('Passkey: registered, locked, verified with virtual platform authenticator');
 await click('[data-page=preferences]');
 await click('#devicePanel summary');
 await click('#backgroundLock');
 await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));
 });
 await page.waitForSelector('#guard',{visible:true});
 await page.waitForFunction(async()=>{
   const r=await fetch('/api/pc/list',{method:'POST',headers:{'X-TV-PC':'1','Content-Type':'application/json'},body:'{}'});
   return (await r.json()).locked;
 });
 assert.equal(await post('agent/desktop',{action:'prepare'}),403);
 assert.deepEqual(errors,[]);
 console.log('Auto-lock: backgrounded, server locked, desktop blocked');
} catch(e){
 if(page)console.log(await page.evaluate(()=>document.body.innerText.slice(0,1000)).catch(()=>''));throw e;
} finally{
 await browser?.close();server?.close();fs.rmSync(dir,{recursive:true,force:true});
}
