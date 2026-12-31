import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import type {Response} from 'express';

type Display={key:string;number:number;width:number;height:number;primary:boolean};
export type DisplayPhotos={
  list:()=>Promise<Display[]>;
  photo:(key:string,height:number,signal:AbortSignal)=>Promise<Buffer>;
};
const helper=fileURLToPath(new URL('./bin/TVScreen.exe',import.meta.url));
const run=promisify(execFile);
export const windowsPhotos:DisplayPhotos={
  async list(){
    const {stdout}=await run(helper,['list'],{timeout:5000,windowsHide:true});
    return JSON.parse(stdout);
  },
  async photo(key,height,signal){
    // The native window shows a cancellable notice before each shot.
    const {stdout}=await run(helper,['photo',key,String(height)],{encoding:'buffer',maxBuffer:4*1024*1024,timeout:9000,signal});
    return stdout;
  }
};

export function displayPhotos(provider?:DisplayPhotos){
  const tickets=new Map<string,{session:symbol;items:Map<string,string>;expires:number}>();
  let pending:{owner:string;controller:AbortController}|undefined, next=0;
  let listing:Promise<Display[]>|undefined;
  function stop(owner?:string){
    if(!owner)tickets.clear();else tickets.delete(owner);
    if(!owner||pending?.owner===owner)pending?.controller.abort();
  }
  async function list(owner:string,session:symbol,allowed:()=>boolean){
    if(!provider)return [];
    listing??=provider.list().finally(()=>{listing=undefined;});
    const rows=await listing;
    if(!allowed())return [];
    const items=new Map<string,string>();
    const choices=rows.slice(0,16).map(d=>{
      const id=randomUUID();
      items.set(id,d.key);
      return {id,native:true,label:'Màn hình '+d.number+(d.primary?' · Chính':'')+' · '+d.width+' × '+d.height};
    });
    tickets.set(owner,{items,session,expires:Date.now()+900000});
    return choices;
  }
  async function capture(owner:string,session:symbol,id:string,height:number,res:Response,allowed:()=>boolean){
    const ticket=tickets.get(owner);
    const key=ticket?.items.get(id);
    if(!provider||!ticket||!key||ticket.session!==session||ticket.expires<=Date.now())return;
    if(pending||Date.now()<next)throw Error('Đang chụp. Thử lại sau vài giây.');
    if(!allowed())return;
    const controller=new AbortController();
    pending={owner,controller};
    next=Date.now()+900;
    const cancel=()=>controller.abort();
    const guard=setInterval(()=>{if(!allowed())cancel();},200);
    res.once('close',cancel);
    try{
      const frame=await provider.photo(key,height,controller.signal);
      if(controller.signal.aborted||!allowed()||tickets.get(owner)!==ticket)return;
      if(frame.length<4||frame.length>4194304||frame.readUInt16BE(0)!==0xffd8||frame.readUInt16BE(frame.length-2)!==0xffd9)throw Error();
      return frame;
    }catch(e){
      if((e as NodeJS.ErrnoException).code?.toString()==='3'){
        tickets.delete(owner);
        throw Error('Đã dừng trên PC. Tải lại để chọn màn hình.');
      }
      throw Error('Không chụp được. Kiểm tra Windows có đang khóa hoặc màn hình đã đổi.');
    }finally{
      clearInterval(guard);res.off('close',cancel);
      pending=undefined;
    }
  }
  return {stop,list,capture};
}
