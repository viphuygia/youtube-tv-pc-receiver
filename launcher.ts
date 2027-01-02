import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

type Item={id:string;name:string;icon:string;camera:boolean;running:boolean;window:boolean};
type Catalog={rows:Item[];screens:{number:number;primary:boolean;width:number;height:number}[]};
export type AppPrefs=Record<string,{pin?:boolean;recover?:boolean;screen?:number}>;
const exe=fileURLToPath(new URL('./bin/TVScreen.exe',import.meta.url));
async function invoke(...args:string[]){
  const {stdout}=await promisify(execFile)(exe,['catalog',...args],{windowsHide:true,timeout:args[1]==='observe'?38000:8000});
  return stdout.trim();
}
const native={
  list:async():Promise<Catalog>=>JSON.parse(await invoke()),
  run:(id:string,op:string,screen=0)=>invoke(id,op,String(screen))
};
export function launcher(read:()=>AppPrefs,write:(p:AppPrefs)=>void,driver=native){
  const watching=new Set<string>(),failures=new Map<string,number[]>(),notes=new Map<string,string>();
  let busy=false,listing:Promise<Catalog>|undefined;
  const list=()=>listing??=driver.list().finally(()=>listing=undefined);
  const prefs=(id:string)=>read()[id]||{};
  function set(id:string,change:AppPrefs[string]){
    write({...read(),[id]:{...prefs(id),...change}});
  }
  const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms).unref());
  async function arrange(id:string,screen:number,valid:()=>boolean){
    for(let i=0;i<8&&valid();i++){
      await delay(1500);
      if(!valid())return;
      try{await driver.run(id,'move',screen);return;}catch{}
    }
    if(valid())notes.set(id,'Chưa chuyển được màn hình. Kiểm tra cửa sổ ứng dụng.');
  }
  async function watch(id:string){
    if(watching.has(id))return;
    watching.add(id);
    try{
      while(prefs(id).recover){
        const result=await driver.run(id,'observe');
        if(result==='alive')continue;
        if(result!=='crash'||!prefs(id).recover)break;
        const recent=(failures.get(id)||[]).filter(t=>Date.now()-t<600000);
        if(recent.length>=3){
          set(id,{recover:false});notes.set(id,'Đã dừng sau 3 lần khôi phục trong 10 phút.');break;
        }
        await delay(5000);
        if(!prefs(id).recover)break;
        const item=(await list()).rows.find(x=>x.id===id&&x.camera);
        if(!item||!prefs(id).recover)break;
        if(item.running)continue;
        failures.set(id,[...recent,Date.now()]);
        await driver.run(id,'open');
        notes.set(id,'Đã yêu cầu khôi phục lúc '+new Date().toLocaleTimeString('vi-VN'));
        const screen=prefs(id).screen;
        if(screen)void arrange(id,screen,()=>!!prefs(id).recover);
        await delay(4000);
      }
    }catch{notes.set(id,'Không thể theo dõi hoặc mở lại ứng dụng.');}
    finally{watching.delete(id);}
  }
  async function monitor(){
    if(!Object.values(read()).some(p=>p.recover))return;
    try{for(const item of (await list()).rows)
      if(item.camera&&item.running&&prefs(item.id).recover)void watch(item.id);
    }catch{}
  }
  if(process.platform==='win32'&&driver===native){
    setInterval(monitor,15000).unref();
    void monitor();
  }
  async function request(body:Record<string,unknown>,valid:()=>boolean){
    const {op,id,screen,value}=body;
    if(Object.keys(body).some(k=>!['op','id','screen','value','confirm'].includes(k)))throw Error('Dữ liệu không hợp lệ.');
    const catalog=await list();
    if(!valid())throw Error('Phiên đã khóa.');
    if(op==='list')return {...catalog,rows:catalog.rows.map(x=>({...x,...prefs(x.id),note:notes.get(x.id)}))};
    const app=catalog.rows.find(x=>x.id===id);
    if(!app||typeof id!=='string'||typeof op!=='string')throw Error('Không tìm thấy ứng dụng được hỗ trợ.');
    if(busy)throw Error('PC đang xử lý. Vui lòng chờ.');
    busy=true;
    try{
      if(op==='pin'&&typeof value==='boolean')set(id,{pin:value});
      else if(op==='recover'&&app.camera&&typeof value==='boolean'&&body.confirm===true){
        set(id,{recover:value});notes.delete(id);
        if(value&&app.running)void watch(id);
      }else if(op==='move'&&typeof screen==='number'&&catalog.screens.some(s=>s.number===screen)){
        if(app.window)await driver.run(id,'move',screen);
        set(id,{screen});notes.delete(id);
      }else if(['open','focus','min','max','close','restart'].includes(op)){
        if(op==='close'||op==='restart'){
          if(body.confirm!==true||!app.window)throw Error('Xác nhận đóng cửa sổ trước.');
          await driver.run(id,'close');
          if(op==='restart'){
            for(let i=0;i<6;i++){
              await delay(700);
              if(!valid())throw Error('Phiên đã khóa.');
              if(!(await list()).rows.find(x=>x.id===id)?.running)break;
              if(i===5)throw Error('Ứng dụng vẫn chạy. Kiểm tra khay hệ thống hoặc hộp thoại trên PC.');
            }
          }
        }
        if(!valid())throw Error('Phiên đã khóa.');
        if(op!=='close'){
          const result=await driver.run(id,op==='restart'?'open':op);
          const display=prefs(id).screen;
          if(result==='started'&&display)void arrange(id,display,valid);
          if(result==='sent'&&op==='open'&&display&&valid())await driver.run(id,'move',display);
          if(result==='started'&&prefs(id).recover)void monitor();
        }
      }else throw Error('Thao tác không hỗ trợ.');
      return {ok:true};
    }finally{busy=false;}
  }
  return request;
}
