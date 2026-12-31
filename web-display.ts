import puppeteer, {type Browser,type Page} from 'puppeteer-core';
import {randomUUID} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

type Display={x:number;y:number;width:number;height:number};
type Options={
  executable:()=>string|undefined;
  display:()=>Promise<Display>;
  restore:()=>Promise<void>;
  launch?:typeof puppeteer.launch;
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
  async function finish(){
    const last=browser;
    browser=undefined;owner='';active='';tabs.clear();
    if(last){
      await last.close().catch(()=>{});
      if(!browser)await options.restore().catch(()=>{});
    }
  }
  async function launch(){
    const executablePath=options.executable();
    if(!executablePath)throw Error();
    const d=await options.display();
    // Puppeteer creates a temporary profile. Use a private pipe, never a debugging port.
    const instance=await (options.launch??puppeteer.launch.bind(puppeteer))({
      executablePath,pipe:true,headless:false,defaultViewport:null,timeout:15000,protocolTimeout:10000,
      ignoreDefaultArgs:['--disable-popup-blocking','--disable-client-side-phishing-detection',
        '--disable-ipc-flooding-protection','--disable-prompt-on-repost','--enable-automation'],
      args:['--kiosk','--disable-notifications','--no-default-browser-check',
        '--window-position='+d.x+','+d.y,'--window-size='+d.width+','+d.height,'about:blank']
    });
    browser=instance;
    instance.once('disconnected',()=>{
      if(browser===instance){browser=undefined;owner='';active='';tabs.clear();}
    });
    const session=await instance.target().createCDPSession();
    await session.send('Browser.setDownloadBehavior',{behavior:'deny'});
    await session.detach();
    return instance;
  }
  async function prepare(page:Page){
    page.on('dialog',dialog=>void dialog.dismiss().catch(()=>{}));
    page.on('popup',popup=>void popup?.close().catch(()=>{}));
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
        const instance=browser??await launch();
        owner=device;
        const page=creating=(!tabs.size && (await instance.pages())[0])||await instance.newPage();
        await prepare(page);
        if(!valid())throw Error();
        const response=await page.goto(address,{waitUntil:'domcontentloaded',timeout:15000});
        if(!response||!valid()||!webAddress(page.url()))throw Error();
        await page.bringToFront();
        const key=randomUUID();
        tabs.set(key,{page,host:new URL(page.url()).hostname});
        active=key;
        page.once('close',()=>forget(key));
        creating=undefined;
      }else{
        const tab=typeof id==='string'?tabs.get(id):undefined;
        if(!tab||typeof id!=='string')return fail('Trang đã đóng. Hãy tải lại danh sách.');
        const {page}=tab;
        if(op==='select'){await page.bringToFront();active=id;}
        else if(op==='close'){
          if(tabs.size===1)await finish();
          else {await page.close();forget(id);}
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
    }catch{
      if(creating)await creating.close().catch(()=>{});
      if(!tabs.size)await finish();
      return fail('Không thể thực hiện. Kiểm tra liên kết, mạng và Chrome hoặc Edge trên PC.');
    }finally{busy=false;}
  };
}
