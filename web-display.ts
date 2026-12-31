import puppeteer, {type Browser,type Page} from 'puppeteer-core';
import {randomUUID} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

type Options={
  connection:()=>{port:number;target:string}|undefined;
  present:()=>Promise<string>;
  resolve?:typeof lookup;
};

export function webAddress(input:unknown){
  if(typeof input!=='string'||input.length>4096||!/^https?:\/\//i.test(input)||/[\s\\]/.test(input))return;
  const url=URL.parse(input);
  if(!url||url.username||url.password||url.port||!url.hostname.includes('.')||
     /(?:^|\.)(localhost|local|internal|lan|home|arpa)\.?$/i.test(url.hostname)||ipaddr.isValid(url.hostname))return;
  return url.href;
}

export function createWebDisplay(options:Options){
  let browser:Browser|undefined, owner='', active='', busy=false;
  const tabs=new Map<string,{page:Page;host:string}>();
  let tv:Page|undefined;
  async function windowInfo(page:Page){
    const session=await page.createCDPSession();
    try{return await session.send('Browser.getWindowForTarget');}
    finally{await session.detach();}
  }
  async function finish(){
    const last=browser,home=tv;
    browser=undefined;tv=undefined;owner='';active='';tabs.clear();
    if(last){
      if(home && !home.isClosed())await home.bringToFront().catch(()=>{});
      await last.disconnect().catch(()=>{});
    }
  }
  async function connect(){
    const link=options.connection();
    if(!link)throw Error('tv');
    const instance=await puppeteer.connect({browserURL:'http://127.0.0.1:'+link.port,defaultViewport:null,protocolTimeout:10000});
    browser=instance;
    instance.once('disconnected',()=>{
      if(browser===instance){browser=undefined;tv=undefined;owner='';active='';tabs.clear();}
    });
    for(const page of await instance.pages()){
      const session=await page.createCDPSession();
      const {targetInfo}=await session.send('Target.getTargetInfo').finally(()=>session.detach());
      if(targetInfo.targetId===link.target && options.connection()?.target===link.target){
        tv=page;
        break;
      }
    }
    if(!tv)throw Error('tv');
    const session=await instance.target().createCDPSession();
    await session.send('Browser.setDownloadBehavior',{behavior:'deny'});
    await session.detach();
    return instance;
  }
  async function prepare(page:Page){
    page.on('dialog',dialog=>void dialog.dismiss().catch(()=>{}));
    page.on('popup',popup=>void popup?.close().catch(()=>{}));
    // The TV's command-line user agent emulates a smart TV. Use the installed
    // desktop browser identity for web tabs only.
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '+(await page.browser().version())+' Safari/537.36');
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on('request',async request=>{
      if(request.isInterceptResolutionHandled())return;
      let allowed=false;
      const address=webAddress(request.url());
      if(address){
        try{
          const records=await (options.resolve??lookup)(new URL(address).hostname,{all:true});
          allowed=records.length>0 && records.every(r=>ipaddr.process(r.address).range()==='unicast');
        }catch{}
      }else if(!request.isNavigationRequest())allowed=/^(data|blob):/.test(request.url());
      if(!request.isInterceptResolutionHandled())
        await (allowed?request.continue():request.abort()).catch(()=>{});
    });
  }
  function state(){
    return {active,tabs:[...tabs].map(([id,t])=>({id,host:webAddress(t.page.url())?new URL(t.page.url()).hostname:t.host}))};
  }
  async function present(){
    const page=tabs.get(active)?.page;
    let screen='';
    try{
      if(page && tv && (await windowInfo(page)).windowId===(await windowInfo(tv)).windowId){
        const label=await options.present();
        await page.bringToFront();
        const {windowId,bounds}=await windowInfo(page);
        if(bounds.windowState!=='fullscreen'){
          const session=await page.createCDPSession();
          try{
            if(bounds.windowState!=='normal')await session.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
            await session.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'fullscreen'}});
          }finally{await session.detach();}
        }
        await page.waitForFunction(()=>document.visibilityState==='visible',{timeout:2500});
        screen=label;
      }
    }catch{}
    return {...state(),screen};
  }
  function forget(id:string){
    if(!tabs.delete(id))return;
    if(active===id)active=[...tabs.keys()].at(-1)??'';
    if(!active)void finish();
    else void tabs.get(active)?.page.bringToFront().catch(()=>{});
  }
  return async (device:string,body:Record<string,unknown>,valid:()=>boolean)=>{
    const {op,id,url,text,x,y,delta}=body;
    const fail=(error:string)=>({error});
    if(owner && owner!==device)return fail('Một remote khác đang dùng trình duyệt.');
    if(busy)return fail('Trình duyệt đang bận. Thử lại sau giây lát.');
    if(op==='list')return state();
    busy=true;
    let creating:Page|undefined;
    try{
      if(op==='open'){
        const address=webAddress(url);
        if(!address)return fail('Dùng liên kết http hoặc https tới một tên miền công khai.');
        if(tabs.size>=6)return fail('Đã mở 6 trang. Hãy đóng bớt một trang.');
        const instance=browser??await connect();
        owner=device;
        if(!tv || tv.isClosed())throw Error('tv');
        await tv.bringToFront();
        const page=creating=await instance.newPage();
        if((await windowInfo(page)).windowId!==(await windowInfo(tv)).windowId)throw Error('window');
        await prepare(page);
        if(!valid())throw Error();
        const response=await page.goto(address,{waitUntil:'domcontentloaded',timeout:15000});
        if(!response||!valid()||!webAddress(page.url()))throw Error();
        const key=randomUUID();
        tabs.set(key,{page,host:new URL(page.url()).hostname});
        active=key;
        page.once('close',()=>forget(key));
        creating=undefined;
        return await present();
      }else{
        const tab=typeof id==='string'?tabs.get(id):undefined;
        if(!tab||typeof id!=='string')return fail('Trang đã đóng. Hãy tải lại danh sách.');
        const {page}=tab;
        if(op==='select'){active=id;return await present();}
        else if(op==='close'){
          if(tabs.size===1 && tv && !tv.isClosed())await tv.bringToFront();
          await page.close();
          forget(id);
          if(active && valid())return await present();
        }else if(id!==active)return fail('Chọn trang trước khi điều khiển.');
        else if(op==='back'||op==='forward'||op==='reload'){
          if(op!=='reload'){
            const session=await page.createCDPSession();
            const history=await session.send('Page.getNavigationHistory').finally(()=>session.detach());
            const target=history.entries[history.currentIndex+(op==='back'?-1:1)];
            if(!webAddress(target?.url))return fail(op==='back'?'Đây là trang đầu tiên.':'Không còn trang tiếp theo.');
            if(!valid())throw Error();
          }
          const method=op==='back'?'goBack':op==='forward'?'goForward':'reload';
          await page[method]({waitUntil:'domcontentloaded',timeout:12000});
          if(!webAddress(page.url()))throw Error();
          tab.host=new URL(page.url()).hostname;
          if(op==='reload' && valid())return await present();
        }else if(op==='type' && typeof text==='string' && text.length>0 && text.length<=500){
          await page.keyboard.sendCharacter(text);
        }else if(op==='enter'||op==='erase'){
          await page.keyboard.press(op==='enter'?'Enter':'Backspace');
        }else if(op==='scroll'&& (delta===500||delta===-500)){
          await page.mouse.wheel({deltaY:delta});
        }else if(op==='tap'&&typeof x==='number'&&typeof y==='number'&&x>=0&&x<=1&&y>=0&&y<=1){
          const size=await page.evaluate(()=>[innerWidth,innerHeight]);
          if(!valid())throw Error();
          await page.mouse.click(x*(size[0]-1),y*(size[1]-1));
        }else return fail('Thao tác không hợp lệ.');
      }
      return state();
    }catch(error){
      if(creating)await creating.close().catch(()=>{});
      if(!tabs.size)await finish();
      else await tabs.get(active)?.page.bringToFront().catch(()=>{});
      if(error instanceof Error && error.message==='tv')return fail('Hãy bật YouTube TV rồi mở lại liên kết.');
      if(error instanceof Error && error.message==='window')return fail('Hãy khởi động lại TV PC để bật chế độ nhiều tab trong cửa sổ TV.');
      return fail('Không tải được trang. Kiểm tra liên kết và mạng trên PC.');
    }finally{busy=false;}
  };
}
