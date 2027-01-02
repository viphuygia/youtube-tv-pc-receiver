import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export type PointerDriver={send:(command:string)=>Promise<boolean>;stop:()=>void;readonly reason?:string;readonly closed?:boolean};
export function windowsPointer():PointerDriver{
  const child=spawn(fileURLToPath(new URL('./bin/TVScreen.exe',import.meta.url)),['mouse'],{stdio:['pipe','pipe','ignore']});
  const lines=createInterface({input:child.stdout});
  const reasons:Record<string,string>={
    idle:'Chuột đã dừng sau 60 giây không dùng.',
    escape:'Đã dừng chuột bằng Esc trên PC.',
    locked:'Không truy cập được màn hình Windows. Kiểm tra khóa màn hình hoặc yêu cầu UAC trên PC.',
    held:'Hãy thả phím bổ trợ và nút chuột trên PC rồi bật lại chuột.',
    failed:'Windows không nhận thao tác. Kiểm tra cửa sổ đang chạy với quyền cao hơn.'
  };
  let reason='';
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
  lines.on('line',line=>{
    reason=reasons[line]||'';
    if(line==='focus')reason='Chọn ô nhập văn bản thông thường trên PC rồi thử lại.';
    reply?.(line==='ok'||line==='ready'||line==='focus');
  });
  function send(command:string):Promise<boolean>{
    if(done||reply)return Promise.resolve(false);
    return new Promise(resolve=>{
      const timeout=setTimeout(()=>{reason='Windows phản hồi quá chậm. Bật lại chuột để thử lại.';stop();},command==='start'?5000:1500);
      reply=ok=>{clearTimeout(timeout);reply=undefined;resolve(ok);};
      if(command!=='start')child.stdin.write(command+'\n');
    });
  }
  return {send,stop,get reason(){return reason;},get closed(){return done;}};
}

export function pointerControl(open:()=>PointerDriver){
  type Session={id:string;owner:string;driver:PointerDriver;valid:()=>boolean;last:number;busy:boolean;keyboard:boolean};
  let ended:{owner:string;id:string;reason:string}|undefined;
  let current:Session|undefined;
  let watch:ReturnType<typeof setInterval>|undefined;
  function stop(owner?:string){
    if(!current || (owner && current.owner!==owner))return;
    const old=current;
    current=undefined;
    clearInterval(watch);
    ended={owner:old.owner,id:old.id,reason:old.driver.reason||
      (Date.now()-old.last>=60000?'Chuột đã dừng sau 60 giây không dùng.':'Phiên chuột đã dừng. Bật lại để tiếp tục.')};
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
    if(op==='start' && body.confirm===true && Object.keys(body).length===(body.keyboard===true?3:2)){
      if(current && current.owner!==owner)return error('Thiết bị khác đang điều khiển chuột. Hãy chờ phiên đó kết thúc.');
      stop(owner);
      current={owner,id:randomUUID(),valid,driver:open(),last:Date.now(),busy:false,keyboard:body.keyboard===true};
      watch=setInterval(check,300);
      watch.unref();
      command='start';
    }else{
      if(ended && ended.owner===owner && ended.id===id)return error(ended.reason);
      if(!current||owner!==current.owner||current.id!==id)return error('Phiên chuột đã dừng. Bật lại để tiếp tục.');
      if(op==='stop'){stop(owner);return {ok:true};}
      if(op==='status')return {ok:true};
      if(op==='move' && typeof x==='number' && typeof y==='number' &&
         Number.isInteger(x)&&Number.isInteger(y)&&Math.abs(x)<=1600&&Math.abs(y)<=1600&&Object.keys(body).length===4)
        command='move '+x+' '+y;
      else if(typeof op==='string' && ['left','right','double','up','down','next'].includes(op) && Object.keys(body).length===2)
        command=op;
      else if(current.keyboard && op==='key' && Object.keys(body).length===3 && typeof body.key==='string' &&
        ['Left','Right','Up','Down','Escape','Tab','Space','Backspace','Enter'].includes(body.key))
        command='key '+body.key;
      else if(current.keyboard && op==='text' && Object.keys(body).length===3 && typeof body.text==='string' &&
        body.text.length>0 && body.text.length<=512 && !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(body.text))
        command='text '+Buffer.from(body.text.normalize('NFC'),'utf8').toString('base64');
      else return error('Thao tác không hợp lệ. Chỉ gửi một dòng tối đa 512 ký tự.');
    }
    const session=current;
    if(session.busy)return error('Chuột đang bận.');
    session.busy=true;
    const ok=await session.driver.send(command).catch(()=>false);
    session.busy=false;
    if(!ok||current!==session||!valid()||!session.valid()){
      if(current===session)stop();
      return error(session.driver.reason||'Chuột đã dừng. Kiểm tra Windows đang mở khóa và thử lại.');
    }
    if(session.driver.reason)return {notice:session.driver.reason};
    session.last=Date.now();
    return {ok:true,id:session.id};
  }
  return {run,stop};
}
