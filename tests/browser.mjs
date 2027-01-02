import {pressTvKey,tvKey,onTvPage} from '../tv-keys.ts';
import puppeteer from 'puppeteer-core';
import {createWebDisplay,webAddress} from '../web-display.ts';
import http from 'node:http';
import {installPcActions} from '../pc-actions.ts';
import {installAppleIcons,installSetup} from '../iphone-setup.ts';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import https from 'node:https';
import assert from 'node:assert/strict';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tvpc-browser-'));
let browser,server,page,fixture,display;
try{
 const openssl=path.join(process.env.ProgramFiles||'','Git','usr','bin','openssl.exe');
 execFileSync(fs.existsSync(openssl)?openssl:'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=tvpc.test','-addext','subjectAltName=DNS:tvpc.test','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'ignore'});
 const app=express(),runs=[];
 fixture=http.createServer((req,res)=>{
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.end('<body style="height:3000px;margin:0"><input autofocus style="width:100%;height:100px"><a href="/next">Next</a></body>');
 }).listen(0,'127.0.0.1');
 await once(fixture,'listening');
 let visibleOn='màn hình 2';
 display=await puppeteer.launch({
   executablePath:process.env.CHROME_PATH||path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),
   headless:!process.env.TV_WINDOW_TEST,defaultViewport:null,args:['--start-fullscreen','--no-proxy-server',
     '--host-resolver-rules=MAP *.test 127.0.0.1:'+fixture.address().port]
 });
 const [tvHome]=await display.pages();
 await tvHome.setContent('<h1>TV</h1>');
 const tvSession=await tvHome.createCDPSession();
 const target=(await tvSession.send('Target.getTargetInfo')).targetInfo.targetId;
 const webDisplay=createWebDisplay({
   connection:()=>({port:Number(new URL(display.wsEndpoint()).port),target}),
   present:async()=>visibleOn,
   resolve:async host=>[{address:host==='blocked.test'?'127.0.0.1':'1.1.1.1'}]
 });
 app.use(express.json());
 let ready=false,standby=true;
 installSetup(app,{dir:path.join(dir,'setup'),port:8547,html:path.resolve('public/setup-iphone.html'),
   local:req=>req.hostname==='127.0.0.1',ip:()=>'192.168.0.40',url:()=> 'https://192.168.0.40:8548/remote',
   ready:()=>ready,custom:false,start:async()=>{ready=true;}});
 installAppleIcons(app,path.resolve('public/remote-assets'));
 app.use(express.static('public'));
 app.get('/remote',(_,res)=>res.sendFile(path.resolve('public/remote.html')));
 app.post('/api/pc/agent/metrics',(_,res)=>res.json({gpu:[],total:100,free:45,at:Date.now(),cpu:4}));
 app.post('/api/pc/agent/inventory',(_,res)=>res.json({at:Date.now(),screens:[],gpus:[],apps:[],volumes:[],physical:[]}));
 let monitors=[];
 const mouseActions=[];
 const mediaCalls=[];
 const launches=[];
 const receiver=installPcActions(app,{config:path.join(dir,'config.json'),settings:async()=>({}),
   launcherDriver:{list:async()=>({rows:[{id:'imou_en',name:'Imou',running:false,window:false,camera:true,icon:''}],screens:[]}),
     run:async(id,op)=>{launches.push([id,op]);return 'started';}},
   library:body=>{
     mediaCalls.push(body);
     const sample={id:'abcdef12345',title:'Cần Giờ',position:64,duration:300};
     return {tiles:[sample],stars:[],queue:body.op==='queue'?[sample]:[],recent:[],now:null,autoplay:true};
   },
   pointer:()=>({send:async cmd=>{mouseActions.push(cmd);return true;},stop:()=>mouseActions.push('stop')}),
   displays:{list:async()=>monitors,photo:async(key,height)=>{
     runs.push(key);assert.equal(height,720);
     await new Promise(resolve=>setTimeout(resolve,1000));
     return execFileSync('bin/TVScreen.exe',['demo']);
   }},
   openScreenPicker:async()=>{runs.push('share');},
   webDisplay,
   radio:async(action,id)=>{
     if(action==='wifi')return {rows:[{bars:4}],percent:87};
     if(action==='list'||action==='scan')return {state:'On',rows:[{name:'Loa thử <b>',id:'private-12:34',paired:action==='list',canPair:true}]};
     assert.equal(id,'private-12:34');
     return action==='pair'?'Paired':'Unpaired';
   },
   processes:async keys=>{
     if(keys)runs.push('end-'+keys.length);
     return {ended:keys?.length||0,rows:[123,456].map(pid=>({app:'Imou_en',key:'sample'+pid,pid,camera:true}))};
   },
   windows:async key=>{if(key)runs.push('close-sample');return {sent:!!key,rows:key?[]:[{key:'sample',app:'Imou_en',title:'Imou_en.exe - Application Error',dialog:true},{key:null,app:'Other',title:'Other.exe - Application Error',dialog:true}]};},
   status:()=>'PC test',desktopAction:async action=>{runs.push(action);},
   preferences:async changes=>({defaultVolume:changes?.defaultVolume??35,displays:[],taskOptions:[],startup:'off',name:'TV'})});
 app.get('/api/status',(req,res)=>res.json({protected:receiver.protected(),locked:receiver.protected()&&!receiver.allowed(req),isStandby:standby}));
 server=https.createServer({cert:fs.readFileSync(path.join(dir,'cert.pem')),key:fs.readFileSync(path.join(dir,'key.pem'))},app).listen(0,'127.0.0.1');
 await once(server,'listening');
 browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),headless:true,acceptInsecureCerts:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-proxy-server','--host-resolver-rules=MAP tvpc.test 127.0.0.1']});
 page=await browser.newPage();
 page.setDefaultTimeout(20000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e);console.log(e.message);});
 await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
 const client=await page.createCDPSession();
 await client.send('WebAuthn.enable');
 await client.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
 await page.goto('https://tvpc.test:'+server.address().port+'/remote#pc');
 assert.deepEqual(await page.evaluate(async()=>{
   const url=document.querySelector('link[rel=manifest]').href;
   const manifest=await (await fetch(url)).json();
   const icons=[document.querySelector('link[rel=apple-touch-icon]').href,...manifest.icons.map(i=>new URL(i.src,url).href)];
   return Promise.all(icons.map(async src=>{
     const img=new Image();img.src=src;await img.decode();
     return [img.naturalWidth,img.naturalHeight];
   }));
 }),[[180,180],[192,192],[512,512]]);
 const post=(route,body)=>page.evaluate(async(route,body)=>{
   const res=await fetch('/api/pc/'+route,{method:'POST',headers:{'X-TV-PC':'1','Content-Type':'application/json'},body:JSON.stringify(body)});
   return res.status;
 },route,body);
 const wizard=await browser.newPage();
 wizard.setDefaultTimeout(20000);
 wizard.on('pageerror',e=>errors.push(e));
 await wizard.goto('https://127.0.0.1:'+server.address().port+'/setup-iphone');
 await wizard.waitForSelector('#activate:enabled',{visible:true});
 await wizard.click('#activate');
 await wizard.waitForSelector('#pin',{visible:true});
 await wizard.type('#pin','591864');
 await wizard.type('#repeat','591864');
 await wizard.click('#protect');
 await wizard.click('#pinForm button');
 await wizard.waitForSelector('#change',{visible:true});
 assert.ok(await wizard.$eval('#certQR',img=>img.naturalWidth>0));
 await wizard.click('#pair');
 await wizard.waitForFunction(()=>document.querySelector('#digits').textContent.length===6);
 const pairCode=await wizard.$eval('#digits',el=>el.textContent);
 await wizard.close();
 await page.bringToFront();
 assert.equal(await post('pair',{code:pairCode}),200);
 await page.reload();
 await page.waitForSelector('[data-page=preferences]',{visible:true});
 await page.click('[data-page=preferences]');
 await page.waitForSelector('#settingsDigits[maxlength="6"]',{visible:true});
 await page.type('#settingsDigits','591864');

 await page.waitForSelector('#lockSettings',{visible:true});
 console.log('Local setup, QR, pairing code and fixed settings PIN passed');
 assert.equal(await post('agent/maintenance-pin',{pin:'591864',protect:true}),200);
 assert.equal(await post('agent/settings-lock'),200);
 let attempts=0;
 page.on('request',r=>{if(r.url().endsWith('/agent/unlock'))attempts++;});
 await page.reload();
 await page.waitForSelector('#guardPin[maxlength="6"]',{visible:true});
 await page.type('#guardPin','a59186');
 assert.equal(attempts,0);
 await page.type('#guardPin','3');
 await page.waitForFunction(()=>document.querySelector('#guardError').textContent.includes('không đúng'));
 assert.equal(attempts,1);
 assert.equal(await page.$eval('#guardPin',e=>e.value),'');
 await Promise.all([page.waitForNavigation(),page.type('#guardPin','591864')]);
 await page.waitForSelector('#workspace',{visible:true});
 assert.equal(attempts,2);
 console.log('Six-digit auto unlock, invalid PIN retry and single submission passed');
 const click=async s=>{
   await page.waitForSelector(s,{visible:true});
   await page.$eval(s,el=>{if(el.getBoundingClientRect().top<75)el.scrollIntoView({block:'center'});});
   await page.click(s);
 };
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/ui-pc.png'});
 for(const url of ['file:///C:/test','javascript:void(0)','https://example.com@127.0.0.1','http://localhost','http://[::1]','http://0x7f000001','https://user:pass@demo.test','http://demo.test:8547'])
   assert.equal(webAddress(url),undefined);
 await click('#webTab');
 const webReady=()=>page.waitForSelector('#webPanel:not([aria-busy]) #webOpen:enabled',{visible:true});
 await webReady();
 assert.equal(await post('agent/pointer',{op:'start',confirm:true}),200);
 page.once('dialog',d=>d.accept());
 await click('#mouseToggle');
 await page.waitForSelector('#mousePad',{visible:true});
 const area=await page.$eval('#mousePad',e=>e.getBoundingClientRect().toJSON());
 await page.mouse.move(area.left+40,area.top+40);
 await page.mouse.down();
 await page.mouse.move(area.left+70,area.top+60);
 await page.mouse.up();
 await page.touchscreen.tap(area.left+15,area.top+15);
 for(const action of ['right','double','up','down','next'])await click('[data-mouse='+action+']');
 await waitForMouse('next');
 const pcKeys=['Left','Up','Down','Right','Escape','Tab','Space','Backspace','Enter'];
 for(const key of pcKeys){
   await click('[data-pckey='+key+']');
   await waitForMouse('key '+key);
 }
 await click('#keyboardToggle');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'pcText');
 const phrase='Điện thoại của tôi 🌿';
 await page.keyboard.sendCharacter(phrase);
 await click('#sendPCText');
 await page.waitForFunction(()=>document.querySelector('#pcText').value==='');
 await page.focus('#pcText');
 await page.keyboard.sendCharacter('chưa gửi');
 await click('#keyboardToggle');
 await page.waitForSelector('#keyboardForm[hidden]');
 await click('#tvTab');
 await waitForMouse('stop');
 assert.equal(await page.$eval('#pcText',e=>e.value),'');
 assert.deepEqual(mouseActions,['start','stop','start','move 180 120','left','right','double','up','down','next',
   ...pcKeys.map(k=>'key '+k),'text '+Buffer.from(phrase).toString('base64'),'stop']);
 async function waitForMouse(action){
   for(let i=0;i<100&&mouseActions.at(-1)!==action;i++)await new Promise(r=>setTimeout(r,50));
   assert.ok(mouseActions.includes(action),JSON.stringify(mouseActions));
 }
 console.log('PC pointer without a browser page, clicks, scroll, next display and tab exit passed');
 await click('#webTab');await webReady();
 await page.type('#webUrl','http://demo.test/');
 await click('#webSave');
 await click('#webOpen');
 await page.waitForSelector('#webPages [aria-pressed=true]',{visible:true});
 assert.equal(await page.$eval('#webNote',e=>e.textContent),'Đang hiển thị trên màn hình 2.');
 visibleOn='';
 await click('#webShow');await webReady();
 assert.match(await page.$eval('#webNote',e=>e.textContent),/chưa xác nhận/);
 visibleOn='màn hình 1';
 await click('#webShow');await webReady();
 assert.equal(await page.$eval('#webNote',e=>e.textContent),'Đang hiển thị trên màn hình 1.');
 assert.equal((await display.pages()).length,2);
 assert.ok((await webDisplay('other',{op:'list'},()=>true)).error);
 const first=(await display.pages()).find(p=>p.url()==='http://demo.test/');
 const tabSession=await first.createCDPSession();
 assert.equal((await tvSession.send('Browser.getWindowForTarget')).windowId,(await tabSession.send('Browser.getWindowForTarget')).windowId);
 assert.equal(await tvHome.evaluate(()=>document.hidden),true);
 await click('[data-web=back]');await webReady();
 assert.equal(first.url(),'http://demo.test/');
 await click('#webTools summary');
 await first.evaluate(()=>document.activeElement.blur());
 await page.$eval('#webPad',el=>el.scrollIntoView({block:'center'}));
 const pad=await page.$eval('#webPad',el=>el.getBoundingClientRect().toJSON());
 await page.touchscreen.tap(pad.left+pad.width/2,pad.top+8);
 await first.waitForFunction(()=>document.activeElement.tagName==='INPUT',{timeout:4000});
 await webReady();
 await page.mouse.move(pad.left+90,pad.top+130);
 await page.mouse.down();
 await page.mouse.move(pad.left+90,pad.top+50);
 await page.mouse.up();
 await first.waitForFunction(()=>scrollY>0,{timeout:4000});
 await page.type('#webText','Xin chào');
 await click('#webKeys button');
 await webReady();
 assert.equal(await first.$eval('input',e=>e.value),'Xin chào');
 await first.click('a');
 await click('[data-web=back]');await webReady();
 assert.equal(first.url(),'http://demo.test/');
 await click('[data-web=forward]');await webReady();
 assert.equal(first.url(),'http://demo.test/next');
 await click('[data-web=reload]');await webReady();
 await page.type('#webUrl','http://second.test/');
 await click('#webOpen');await webReady();
 assert.equal(await page.$$eval('#webPages .webLine',els=>els.length),2);
 await click('#webPages [aria-pressed=false]');await webReady();
 assert.equal(await page.$eval('#webPages [aria-pressed=true]',e=>e.textContent),'demo.test');
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/web-panel.png',fullPage:true});
 assert.equal(await post('agent/web',{op:'open',url:'http://blocked.test'}),400);
 await click('#webPages .webLine button:last-child');await webReady();
 await click('#webPages .webLine button:last-child');await webReady();
 assert.equal(display.connected,true);
 assert.equal((await display.pages()).length,1);
 assert.equal(await tvHome.evaluate(()=>!document.hidden && document.body.innerText==='TV'),true);
 await click('#webLinks button:first-child');await webReady();
 assert.equal(display.connected,true);
 await click('#webPages .webLine button:last-child');await webReady();
 assert.equal((await display.pages()).length,1);
 assert.equal(await tvHome.evaluate(()=>!document.hidden && document.body.innerText==='TV'),true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await display.close();
 await click('#pcTab');
 console.log('Same TV window and original tab preservation, favorites, text, history, tab switching, closing and restoration passed');
 await click('[data-page=wireless]');
 await page.waitForSelector('#btRows button',{visible:true});
 await page.waitForSelector('#wifiReading strong');
 assert.equal(await page.$eval('#wifiReading strong',el=>el.textContent),'87%');
 assert.equal(await page.evaluate(()=>document.querySelectorAll('.wifiBars .lit').length),5);
 await page.setViewport({width:320,height:640,isMobile:true,hasTouch:true});
 await page.evaluate(()=>{
   const nativeFetch=window.fetch;
   window.fetch=async(url,opts)=>{
     if(url==='/api/pc/agent/wireless' && JSON.parse(opts.body).action==='wifi'){
       window.fetch=nativeFetch;
       return Response.json({rows:[{bars:1},{bars:2},{bars:4}],percent:null});
     }
     return nativeFetch(url,opts);
   };
 });
 await click('#wifiRefresh');
 await page.waitForSelector('.wifiSample[data-tone=weak]');
 assert.deepEqual(await page.evaluate(()=>Array.from(document.querySelectorAll('.wifiSample'),el=>el.querySelectorAll('.lit').length)),[1,2,4]);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/ui-weak.png'});
 await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
 await click('#wifiRefresh');
 await page.waitForFunction(()=>document.querySelector('#wifiReading strong')?.textContent==='87%');
 assert.equal(await page.$eval('#btRows b',el=>el.textContent),'Loa thử <b>');
 await click('#btScan');
 await page.waitForSelector('#btScan[aria-pressed=true]');
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/ui-wireless.png'});
 for(const word of ['ghép đôi','quên']){
   page.once('dialog',dialog=>dialog.accept());
   await click('#btRows button');
   await page.waitForFunction(word=>document.querySelector('#btNote').textContent.startsWith('Đã '+word),{},word);
 }
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 console.log('Wi-Fi, simulated Bluetooth scan, pairing and removal passed');
 await click('#morePC summary');
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/ui-tools.png'});
 await page.keyboard.press('Escape');
 assert.equal(await page.$eval('#morePC',el=>el.open),false);
 await click('#morePC summary');
 await click('[data-page=stats]');
 assert.equal(await page.$eval('#morePC',el=>el.open),false);
 assert.equal(await page.$eval('#morePC summary span',el=>el.textContent),'Tài nguyên');
 await page.waitForSelector('#stats',{visible:true});
 await click('[data-page=actions]');
 assert.equal(await page.$eval('#morePC',el=>el.open),false);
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
 await click('[data-page=openWindows]');
 await page.waitForSelector('#windowRows .errorWindow button');
 await page.evaluate(()=>{
   window.beforeResume=document.querySelector('#windowRows button');
   window.dispatchEvent(new Event('online'));
 });
 await page.waitForFunction(()=>!window.beforeResume.isConnected && document.querySelector('#windowRows button'));
 assert.deepEqual(runs,['files']);
 assert.equal(await page.$$eval('#windowRows button',buttons=>buttons.map(b=>b.textContent).join()),'Đóng lỗi');
 page.once('dialog',dialog=>dialog.dismiss());
 await click('#windowRows button');
 assert.deepEqual(runs,['files']);
 page.once('dialog',dialog=>dialog.accept());
 await click('#windowRows button');
 await page.waitForFunction(()=>document.querySelector('#windowNote').textContent.includes('Đã gửi'));
 assert.deepEqual(runs,['files','close-sample']);
 await page.waitForFunction(()=>document.querySelector('#windowNote').textContent.includes('Hộp lỗi vẫn còn'));
 assert.equal(await page.$$eval('#processRows button',bs=>bs.length),3);
 page.once('dialog',d=>d.dismiss());
 await click('#processRows button');
 assert.equal(runs.at(-1),'close-sample');
 page.once('dialog',d=>{page.once('dialog',next=>next.accept());return d.accept();});
 await click('#processRows button');
 await page.waitForFunction(()=>document.querySelector('#windowNote').textContent.includes('2/2'));
 assert.equal(runs.at(-1),'end-2');
 console.log('Process group, cancel, confirmation and refresh passed');
 standby=false;
 await click('#tvTab');
 await page.evaluate(()=>{
   needsLaunch=false;updateStandbyUi(false);
   window.out=[];
   ws={readyState:1,send:s=>window.out.push(JSON.parse(s).action==="tvKey"?JSON.parse(s).value:JSON.parse(s).action),close(){}};
 });
 await page.evaluate(()=>syncAudio({volume:40,defaultVolume:35}));
 await page.setRequestInterception(true);
 page.on('request',r=>r.url().startsWith('https://i.ytimg.com/')?r.abort():r.continue());
 await click('[data-view=tiles]');
 await page.waitForSelector('#clipRows button');
 assert.equal(await page.$eval('#directionPad',e=>e.hidden),true);
 await click('#clipRows button:last-child');
 await page.waitForFunction(()=>document.querySelector('[data-view=queue]').textContent.includes('1'));
 assert.ok(mediaCalls.some(x=>x.op==='queue'&&x.id==='abcdef12345'));
 await click('[data-view=pad]');
 assert.equal(await page.$eval('#savedLevel',el=>el.textContent),'35%');
 page.once('dialog',dialog=>dialog.accept());
 await click('#saveLevel');
 await page.waitForFunction(()=>document.querySelector('#savedLevel').textContent==='40%');
 await click('[data-remote=dismissPanels]');
 await click('[data-remote=tvHome]');
 await click('#btn-mute');
 await click('#btn-mute');
 assert.deepEqual(await page.evaluate(()=>window.out),['dismissPanels','tvHome','mute','unMute']);
 const keys=['ArrowUp','ArrowRight','ArrowDown','ArrowLeft','Enter','Escape'];
 for(const key of keys)await page.tap('[data-tv-key='+key+']');
 assert.deepEqual(await page.evaluate(()=>window.out.slice(4)),keys);
 const box=await page.$eval('[data-tv-key=ArrowRight]',el=>el.getBoundingClientRect().toJSON());
 await page.touchscreen.touchStart(box.x+box.width/2,box.y+box.height/2);
 await page.waitForFunction(()=>window.out.length>=12);
 await page.touchscreen.touchEnd();
 const count=await page.evaluate(()=>window.out.length);
 await new Promise(resolve=>setTimeout(resolve,300));
 assert.equal(await page.evaluate(()=>window.out.length),count);
 for(const width of [320,390]){
   await page.setViewport({width,height:width===320?640:844,isMobile:true,hasTouch:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/ui-'+width+'.png'});
 }
 await page.evaluate(()=>{
   window.voices=[];
   window.aborts=0;
   window.cues=0;
   Object.defineProperty(navigator,'userAgent',{value:'iPhone',configurable:true});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
     speak(cue){window.cues++;cue.onend();},cancel(){}
   }});
   window.SpeechRecognition=class {
     start(){window.hearing=this;voices.push(this);this.onaudiostart?.();}
     abort(){window.aborts++;this.onerror?.({error:'aborted'});this.onend?.();}
   };
   window.say=(text,final=true,rec=hearing)=>{
     const result=[{transcript:text}];
     result.isFinal=final;
     rec.onresult({results:[result]});
   };
   ws.send=s=>window.search=JSON.parse(s);
 });
 for(const text of ['du lịch Việt Nam','bánh mì','cà phê']){
   await click('#voice:enabled');
   assert.equal(await page.evaluate(()=>hearing.lang),'vi-VN');
   await page.evaluate(()=>say('đang nói',false));
   assert.equal(await page.$eval('#searchText',el=>el.value),'đang nói');
   await page.evaluate(word=>say(word),text);
   assert.equal(await page.evaluate(()=>window.search),undefined);
   assert.ok(await page.$eval('#voice',el=>el.disabled));
   await click('#tvSearch button[type=submit]');
   const query=await page.evaluate(()=>window.search);
   assert.equal(query.action,'tvSearch');
   assert.equal(query.value,text);
   await page.evaluate(()=>{hearing.onend();delete window.search;});
 }
 assert.deepEqual(await page.evaluate(()=>[voices.length,aborts,cues]),[3,0,3]);
 await click('#voice');
 await page.evaluate(()=>{say('late',true,voices[0]);voices[0].onend();});
 assert.equal(await page.$eval('#searchText',el=>el.value),'cà phê');
 await page.evaluate(()=>{hearing.onerror({error:'not-allowed'});hearing.onend();});
 assert.match(await page.$eval('#voiceNote',el=>el.textContent),/bàn phím/);
 await click('#voice');
 await click('#voice');
 assert.equal(await page.evaluate(()=>aborts),1);
 assert.equal(await page.$eval('#voice',el=>el.getAttribute('aria-pressed')),'false');
 await click('#voice');
 await page.evaluate(()=>{say('thiếu end');hearing.onaudioend();});
 await page.waitForSelector('#voice:enabled');
 await click('#voice');
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 assert.equal(await page.evaluate(()=>aborts),2);
 await click('#voice');
 await page.evaluate(()=>{say('lượt mới');hearing.onend();});
 assert.equal(await page.$eval('#searchText',el=>el.value),'lượt mới');
 await click('#voice');
 await page.waitForFunction(()=>document.querySelector('#voiceNote').textContent.includes('chưa phản hồi'));
 await click('#voice:enabled');
 await page.evaluate(()=>{say('phục hồi');hearing.onend();});
 assert.equal(await page.$eval('#searchText',el=>el.value),'phục hồi');
 await page.evaluate(()=>{delete navigator.userAgent;delete window.speechSynthesis;});
 assert.equal(await page.evaluate(()=>/Video mẫu|Mã TV và hướng dẫn|Chiếu video từ liên kết|Chất lượng, phụ đề và đồng bộ/.test(document.body.innerText)),false);
 console.log('Repeated iPhone voice sessions, interim text, stale callbacks, cancellation and missing end recovery passed');
 standby=true;
 await page.evaluate(()=>updateStandbyUi(true));
 assert.equal(await page.$$eval('[data-tv-key]:disabled',els=>els.length),6);
 await click('#pcTab');
 console.log('Window confirmation and TV navigation controls passed');
 const tv=await browser.newPage();
 await tv.setRequestInterception(true);
 tv.on('request',r=>r.respond({status:200,contentType:'text/html',body:'<html><body><div id="movie_player"></div></body></html>'}));
 await tv.goto('https://www.youtube.com/tv#/watch?v=sample');
 await tv.evaluate(()=>{
   window.messages=[];window.__ytTvBridge=s=>messages.push(JSON.parse(s));
   let volume=47,muted=false;
   Object.assign(document.getElementById('movie_player'),{
     getVolume:()=>muted?0:volume,isMuted:()=>muted,setVolume:v=>volume=v,
     mute:()=>muted=true,unMute:()=>muted=false
   });
 });
 assert.ok(onTvPage(tv.url()));
 for(const url of ['https://www.youtube.com/watch','https://www.youtube.com/tvbad','https://example.com/tv'])assert.ok(!onTvPage(url));
 const channel=await tv.createCDPSession();
 await tv.evaluate(()=>{window.keys=[];addEventListener('keydown',e=>window.keys.push([e.key,e.keyCode,e.isTrusted]));});
 for(const key of [...keys,'Tab','__proto__',null,123]){
   const pending=[];
   pressTvKey(key,(method,params)=>pending.push(channel.send(method,params)));
   assert.equal(pending.length,keys.includes(key)?2:0);
   assert.equal(tvKey(key),keys.includes(key));
   await Promise.all(pending);
 }
 assert.deepEqual(await tv.evaluate(()=>window.keys),keys.map((key,i)=>[key,[38,39,40,37,13,27][i],true]));
 console.log('TV key allowlist, tap, hold and Chrome dispatch passed');
 await tv.addScriptTag({path:'public/tv-overlay.js'});
 await tv.evaluate(()=>{
   const a=document.createElement('a');a.href='/watch?v=abcdefghijk';a.textContent='Gợi ý từ TV';
   document.body.append(a);
   document.dispatchEvent(new Event('pause'));
 });
 await tv.waitForFunction(()=>messages.some(m=>m.type==='library'&&m.tiles.some(x=>x.id==='abcdefghijk'&&x.title==='Gợi ý từ TV')));
 await tv.evaluate(()=>{
   window.send=(action,value)=>__ytTvReceive({type:'control',action,value});
   __ytTvReceive({type:'stateSync',automationSettings:{defaultVolume:47,collapseOnZeroVolume:true}});
   const root=document.querySelector('#yt-tv-receiver-overlay-root').shadowRoot;
   [...root.querySelectorAll('.bar-btn')].find(b=>b.textContent.includes('QR Remote')).click();
   const original=window.open;
   let opened;
   window.open=url=>{opened=url;};
   [...root.querySelectorAll('button')].find(b=>b.textContent.includes('Thiết lập HTTPS')).click();
   window.open=original;
   if(opened!=='http://127.0.0.1:8547/setup-iphone')throw Error('Unexpected setup address');
   send('dismissPanels');
   root.querySelector('.pin-shortcut').click();
   if(!root.querySelector('.modal-backdrop.open'))throw Error('PIN not open');
   send('dismissPanels');
   if(root.querySelector('.modal-backdrop.open'))throw Error('PIN still open');
   [...root.querySelectorAll('.bar-btn')].find(b=>b.textContent.includes('Cài đặt')).click();
   if(!root.querySelector('.modal-backdrop.open'))throw Error('settings not open');
   send('dismissPanels');
   if(root.querySelector('.modal-backdrop.open'))throw Error('settings still open');
   const mp=document.querySelector('#movie_player');
   const v=document.createElement('video');
   document.body.append(v);
   window.track='abcdefghijk';
   mp.getVideoData=()=>({video_id:track});
   v.dispatchEvent(new Event('playing'));
   window.resetVolume=(next,expected)=>{
     track=next;
     mp.setVolume(100);
     v.volume=1;
     v.dispatchEvent(new Event('playing'));
     if(mp.getVolume()!==expected || v.volume!==expected/100)throw Error('Unexpected volume '+mp.getVolume()+' / '+v.volume);
   };
   send('setVolume',40);
   resetVolume('bbbbbbbbbbb',40);
   send('setVolume',72);
   resetVolume('bbbbbbbbbbb',72);
   resetVolume('ccccccccccc',47);
   if(messages.some(m=>m.type==='volume_change'&&m.volume===100))throw Error('Full-scale reset reached remote');
   mp.setVolume(100);
 });
 await tv.waitForFunction(()=>document.querySelector('#movie_player').getVolume()===47);
 console.log('Default saved, media and player resets suppressed, lower level retained on next video');
 await tv.evaluate(()=>{
   send('setVolume',57);send('setVolume',0);send('mute');
 });
 await new Promise(r=>setTimeout(r,1900));
 assert.equal(await tv.evaluate(()=>messages.some(m=>m.type==='volume_zero')),false);
 assert.equal(await tv.evaluate(()=>{send('unMute');return document.querySelector('#movie_player').getVolume();}),57);
 await tv.evaluate(()=>send('setVolume',0));
 await tv.waitForFunction(()=>messages.some(m=>m.type==='volume_zero'),{timeout:3500});
 await tv.evaluate(()=>send('tvSearch','du lịch & #1'));
 assert.equal(await tv.evaluate(()=>location.hash),'#/search?q='+encodeURIComponent('du lịch & #1'));
 await tv.evaluate(()=>send('tvHome'));
 await tv.waitForFunction(()=>!location.hash);
 await tv.close();
 console.log('Overlay PIN closed, mute cancelled pending zero, 57% restored, explicit zero triggered, home reached');
 const publisher=await browser.newPage();
 publisher.setDefaultTimeout(20000);
 publisher.on('pageerror',e=>errors.push(e));
 // Synthetic video sources only. Never request a real desktop in this test.
 await publisher.evaluateOnNewDocument(()=>{
   const sources=[];
   Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
     const c=document.createElement('canvas');
     c.width=1920;c.height=1080;
     const ctx=c.getContext('2d');
     ctx.fillStyle=sources.length?'blue':'red';
     const draw=()=>ctx.fillRect(0,0,c.width,c.height);
     const stream=c.captureStream(2);
     draw();setInterval(draw,400);
     sources.push(c);
     return stream;
   }});
 });
 await publisher.goto('https://127.0.0.1:'+server.address().port+'/share');
 for (const n of [1,2]){
   await publisher.waitForSelector('#choose:enabled');
   await publisher.click('#choose');
   await publisher.waitForFunction(n=>Array.from(document.querySelectorAll('#publishing small')).filter(s=>s.textContent.includes('Chờ yêu cầu')).length===n,{},n);
 }
 await page.bringToFront();
 await click('[data-page=snapshots]');
 await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===1280);
 const colour=()=>page.$eval('#shot',img=>{
   const ctx=document.createElement('canvas').getContext('2d');
   ctx.drawImage(img,0,0);return Array.from(ctx.getImageData(1,1,1,1).data);
 });
 assert.ok((await colour())[0]>240);
 await click('#sources button:last-child');
 await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===1280);
 assert.ok((await colour())[2]>240);
 await click('#zoomShot');
 await click('#closeShot');
 await new Promise(r=>setTimeout(r,1000));
 await click('#shotOptions summary');
 await page.select('#shotSize','1080');
 await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===1920);
 await page.select('#shotEvery','5');
 await page.waitForResponse(r=>r.url().endsWith('/agent/snapshot') && r.status()===200,{timeout:10000});
 await click('[data-page=actions]');
 assert.equal(await page.$eval('#shot',el=>el.hasAttribute('src')),false);
 assert.equal(await page.evaluate(async()=> (await fetch('/share')).status),403);
 const source=await page.evaluate(async()=>{
   const res=await fetch('/api/pc/agent/screens',{method:'POST',headers:{'X-TV-PC':'1','Content-Type':'application/json'},body:'{}'});
   return (await res.json()).sources[0].id;
 });
 await publisher.evaluate(()=>{
   const original=window.fetch;
   window.fetch=async(url,opts)=>{
     if(url==='/share/frame')await new Promise(resolve=>window.releaseFrame=resolve);
     return original(url,opts);
   };
 });
 const pending=post('agent/snapshot',{id:source,height:720});
 await publisher.waitForFunction(()=>!!window.releaseFrame,{polling:100});
 assert.equal(await post('agent/settings-lock',{}),200);
 await publisher.evaluate(()=>window.releaseFrame());
 assert.equal(await pending,403);
 assert.equal(await post('agent/unlock',{code:'591864'}),200);
 console.log('Locked session cannot receive in-flight frame, publisher restricted to localhost');
 await publisher.evaluate(()=>document.querySelector('#end').click());
 // Start a fresh picker without the previous test's delayed frame upload.
 await publisher.reload();
 await publisher.waitForSelector('#choose:enabled');
 // A status poll can lock the UI while the test sends the unlock directly via HTTP.
 await page.reload();
 await click('[data-page=snapshots]');
 await page.waitForFunction(()=>document.querySelector('#shotNote').textContent.includes('chưa chia sẻ'));
 assert.equal(await page.$eval('#shotEvery',el=>el.value),'0');
 assert.equal(await page.$eval('#shotView',el=>el.hidden),true);
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/share-empty.png'});
 await click('#requestShare');
 await page.waitForFunction(()=>document.querySelector('#shotNote').textContent.includes('Ảnh sẽ tự hiện'));
 assert.equal(runs.filter(x=>x==='share').length,1);
 assert.equal(await post('agent/open-share',{}),200);
 assert.equal(runs.filter(x=>x==='share').length,1);
 await publisher.evaluate(()=>document.querySelector('#choose').click());
 await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===1280);
 assert.equal(await page.$eval('#requestShare',el=>el.hidden),true);
 assert.equal(await page.$eval('#shotOptions',el=>el.open),false);
 console.log('Share request, duplicate suppression and automatic first frame passed');
 await publisher.close();
 monitors=[1,2].map(number=>({key:'screen'+number,number,width:1920,height:1080,primary:number===1}));
 await click('[data-page=actions]');
 assert.equal(await page.$eval('#addTask',e=>e.hidden),true);
 if(process.platform==='win32'){
   await click('#appCatalog summary');
   await click('#appChoices button');
   await page.waitForFunction(()=>document.querySelector('#tasks').textContent.includes('Máy tính bỏ túi'));
   await page.waitForFunction(()=>document.querySelector('#appGrid').childElementCount>0);
   await click('#appGrid button');
   await page.waitForFunction(()=>document.querySelector('#launchNote').textContent.includes('Đã gửi'));
   assert.deepEqual(launches,[['imou_en','open']]);
 }
 await click('[data-page=snapshots]');
 await page.waitForFunction(()=>document.querySelector('#sources').textContent.includes('Màn hình 2'));
 assert.equal(await page.$eval('#requestShare',e=>e.hidden),true);
 assert.equal(await page.$eval('#shot',e=>e.hasAttribute('src')),false);
 if(process.env.TV_PREVIEW)await page.screenshot({path:'dist-server/screens-remote.png'});
 await click('#sources button:last-child');
 await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===1280);
 assert.equal(runs.filter(x=>x==='share').length,1);
 assert.equal(runs.at(-1),'screen2');
 await click('#sources button:first-child');
 await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===1280 && !document.querySelector('#takeShot').disabled);
 assert.equal(runs.at(-1),'screen1');
 await click('#stopPhotos');
 assert.equal(await page.$eval('#shot',e=>e.hasAttribute('src')),false);
 assert.equal(await page.$eval('#shotEvery',e=>e.value),'0');
 console.log('Remote display choice and stop without opening the PC picker passed');
 console.log('Two synthetic displays, 720p/1080p, zoom, auto refresh, clear and stop passed');
 await click('[data-page=preferences]');
 await page.waitForFunction(()=>document.querySelector('#windowsRights').textContent.includes('·') && !document.querySelector('#openUpdates').disabled);
 await click('#windowsRights');
 assert.equal(await post('agent/desktop',{action:'updates',url:'ignored'}),400);
 page.once('dialog',d=>d.dismiss());
 await click('#openUpdates');
 assert.equal(runs.at(-1),'screen1');
 page.once('dialog',d=>d.accept());
 await click('#openUpdates');
 await page.waitForFunction(()=>document.querySelector('#updateMessage').textContent.includes('Windows Update'));
 assert.equal(runs.at(-1),'updates');
 console.log('Windows rights and simulated Windows Update confirmation passed');
 await click('#devicePanel summary');
 await page.waitForSelector('#saveKey',{visible:true});
 await page.focus('#saveKey');
 await page.keyboard.press('Enter');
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
 if(display?.connected)await display.close();
 fixture?.close();await browser?.close();server?.close();fs.rmSync(dir,{recursive:true,force:true});
}
