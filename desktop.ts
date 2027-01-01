import { spawn,execFile } from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

let rights:Promise<string>|undefined;
export function windowsRights(){
  if(process.platform!=='win32')return Promise.resolve('unknown');
  const helper=fileURLToPath(new URL('./bin/TVScreen.exe',import.meta.url));
  return rights??=promisify(execFile)(helper,['rights'],{windowsHide:true,timeout:4000})
    .then(({stdout})=>['standard','admin'].includes(stdout.trim())?stdout.trim():'unknown')
    .catch(()=>{rights=undefined;return 'unknown';});
}

export type DesktopAction='updates'|'restart'|'files'|'processes';
type AppProcess={pid:number;key:string;app:string;camera:boolean};
export async function applicationProcesses(keys?:string[]):Promise<{rows:AppProcess[];ended:number}>{
  if(keys && (!keys.length||keys.length>32||keys.some(k=>!/^[A-F0-9]{64}$/.test(k))))throw Error();
  const helper=fileURLToPath(new URL('./bin/TvWindowManager.exe',import.meta.url));
  const {stdout}=await promisify(execFile)(helper,keys?['end-app',...keys]:['app-list'],{windowsHide:true,timeout:8000});
  return JSON.parse(stdout);
}
type WindowRow={key:string|null;dialog?:boolean;app:string;title:string;minimized:boolean};
export async function desktopWindows(key?:string):Promise<{rows:WindowRow[];sent:boolean;denied?:boolean}>{
  if(key!==undefined && !/^[A-F0-9]{64}$/.test(key))throw Error();
  const helper=fileURLToPath(new URL('./bin/TvWindowManager.exe',import.meta.url));
  const {stdout}=await promisify(execFile)(helper,key?['close-window',key]:['windows'],{windowsHide:true,timeout:8000});
  return JSON.parse(stdout);
}
const labels={updates:'Mở Windows Update',restart:'Khởi động lại PC',files:'Mở File Explorer',processes:'Mở Task Manager'};
export function launchDesktop(action:DesktopAction) {
  return new Promise<void>((resolve,reject)=>{
    if (process.platform!=='win32') return reject(Error());
    const windows=process.env.SystemRoot!;
    const program=action==='files'||action==='updates'?path.join(windows,'explorer.exe'):
      path.join(windows,'System32',action==='restart'?'shutdown.exe':'Taskmgr.exe');
    // Countdown belongs to this process. Never force Windows to close unsaved work.
    const child=spawn(program,action==='updates'?['ms-settings:windowsupdate']:action==='restart'?['/r','/t','0']:[],{stdio:'ignore',windowsHide:action==='restart'});
    child.once('error',reject);
    if(action==='restart') child.once('exit',code=>code===0?resolve():reject(Error()));
    else child.once('spawn',()=>{child.unref();resolve();});
  });
}

export function desktop(run=launchDesktop) {
  let pending:{owner:string;due:number;timer:NodeJS.Timeout;valid:()=>boolean}|undefined;
  let running=false, last=-Infinity;
  let note='';
  const confirmations=new Map<string,{key:string;expires:number}>();
  function status(){
    return {uptime:Math.floor(os.uptime()),remaining:pending?Math.max(1,pending.due-Date.now()):0,note,running};
  }
  function cancel(owner?:string){
    if(owner) confirmations.delete(owner); else confirmations.clear();
    if(pending && (!owner || pending.owner===owner)){
      clearTimeout(pending.timer);
      pending=undefined;
      note='Đã hủy khởi động lại.';
    }
  }
  async function execute(action:DesktopAction){
    running=true;
    last=Date.now();
    note='Đang gửi yêu cầu…';
    try { await run(action);note=labels[action]+' · Đã gửi tới Windows'; }
    catch {note=labels[action]+' · Windows không nhận lệnh. Kiểm tra quyền trên PC.';}
    finally {running=false;}
  }
  async function request(owner:string,body:Record<string,unknown>,valid:()=>boolean){
    const {action,key}=body;
    if(action==='cancel'){cancel();return status();}
    if(pending || running || Date.now()-last<2500) throw Error('Đang xử lý. Vui lòng chờ.');
    if(action==='prepare'){
      const key=randomUUID();
      confirmations.set(owner,{key,expires:Date.now()+60000});
      return {key};
    }
    if(action==='restart'){
      const ticket=confirmations.get(owner);
      confirmations.delete(owner);
      if(!ticket || ticket.key!==key || ticket.expires<=Date.now()) throw Error('Hãy xác nhận lại trên điện thoại.');
      confirmations.clear();
      const due=Date.now()+30000;
      const timer=setTimeout(()=>{
        if(!pending || pending.timer!==timer) return;
        if(!pending.valid() || Math.abs(Date.now()-due)>5000) return cancel();
        pending=undefined;
        void execute('restart');
      },30000);
      timer.unref();
      pending={owner,due,timer,valid};
      note='Chờ khởi động lại';
    } else if(action==='files'||action==='processes'||action==='updates') await execute(action);
    else throw Error('Thao tác không hỗ trợ.');
    return status();
  }
  return {status,cancel,request};
}
