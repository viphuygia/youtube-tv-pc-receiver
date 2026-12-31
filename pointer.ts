import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export type PointerDriver={send:(command:string)=>Promise<boolean>;stop:()=>void;readonly closed?:boolean};
export function windowsPointer():PointerDriver{
  const child=spawn(fileURLToPath(new URL('./bin/TVScreen.exe',import.meta.url)),['mouse'],{stdio:['pipe','pipe','ignore']});
  const lines=createInterface({input:child.stdout});
  let done=false,reply:((ok:boolean)=>void)|undefined;
  function stop(){
    if(done)return;
    done=true;
    reply?.(false);
    child.stdin.end();
    if(child.exitCode===null)child.kill();
  }
  child.once('error',stop);
  child.once('exit',stop);
  child.stdin.on('error',stop);
  lines.on('line',line=>reply?.(line==='ok'||line==='ready'));
  function send(command:string):Promise<boolean>{
    if(done||reply)return Promise.resolve(false);
    return new Promise(resolve=>{
      const timeout=setTimeout(stop,command==='start'?5000:1500);
      reply=ok=>{clearTimeout(timeout);reply=undefined;resolve(ok);};
      if(command!=='start')child.stdin.write(command+'\n');
    });
  }
  return {send,stop,get closed(){return done;}};
}

export function pointerControl(open:()=>PointerDriver){
  type Session={id:string;owner:string;driver:PointerDriver;valid:()=>boolean;last:number;busy:boolean};
  let current:Session|undefined;
  let watch:ReturnType<typeof setInterval>|undefined;
  function stop(owner?:string){
    if(!current || (owner && current.owner!==owner))return;
    const old=current;
    current=undefined;
    clearInterval(watch);
    old.driver.stop();
  }
  function check(){
    if(current && (current.driver.closed || !current.valid() || Date.now()-current.last>=60000))stop();
  }
  async function run(owner:string,body:Record<string,unknown>,valid:()=>boolean){
    check();
    const {op,id,x,y}=body;
    const error=(error:string)=>({error});
    if(!valid())return error('Mở khóa remote bằng PIN trước.');
    let command:string;
    if(op==='start' && body.confirm===true && Object.keys(body).length===2){
      if(current)return error('Chuột đang được điều khiển. Hãy dừng phiên trước.');
      current={owner,id:randomUUID(),valid,driver:open(),last:Date.now(),busy:false};
      watch=setInterval(check,300);
      watch.unref();
      command='start';
    }else{
      if(!current||owner!==current.owner||current.id!==id)return error('Phiên chuột đã dừng. Bật lại để tiếp tục.');
      if(op==='stop'){stop(owner);return {ok:true};}
      if(op==='status')return {ok:true};
      if(op==='move' && typeof x==='number' && typeof y==='number' &&
         Number.isInteger(x)&&Number.isInteger(y)&&Math.abs(x)<=1600&&Math.abs(y)<=1600&&Object.keys(body).length===4)
        command='move '+x+' '+y;
      else if(typeof op==='string' && ['left','right','double','up','down','next'].includes(op) && Object.keys(body).length===2)
        command=op;
      else return error('Thao tác chuột không hợp lệ.');
    }
    const session=current;
    if(session.busy)return error('Chuột đang bận.');
    session.busy=true;
    const ok=await session.driver.send(command).catch(()=>false);
    session.busy=false;
    if(!ok||current!==session||!valid()||!session.valid()){
      if(current===session)stop();
      return error('Chuột đã dừng. Kiểm tra Windows đang mở khóa và thử lại.');
    }
    session.last=Date.now();
    return {ok:true,id:session.id};
  }
  return {run,stop};
}
