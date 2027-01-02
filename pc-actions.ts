import type { Express } from 'express';
import type { IncomingMessage } from 'node:http';
import { randomBytes, randomInt, randomUUID, createHash, timingSafeEqual, scrypt } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { metrics, inventory, events } from './monitor.ts';
import { desktop, windowsRights, desktopWindows, applicationProcesses, type DesktopAction } from './desktop.ts';
import { installScreenShare } from './screen-share.ts';
import { displayPhotos, type DisplayPhotos } from './display-photos.ts';
import { passkeys, type Passkey } from './passkey.ts';
import {wireless,windowsRadio} from './wireless.ts';
import { maintenance } from './maintenance.ts';
import {pointerControl,windowsPointer} from './pointer.ts';
import {launcher,type AppPrefs} from './launcher.ts';

const controls = ['mute','unMute','play','pause','setVolume'] as const;
type Control = typeof controls[number];
type Task = { id: string; file: string; name?:string; control?:Control; volume?:number };
function derivePin(pin: string, salt: string, modern=true) {
  return new Promise<Buffer>((resolve,reject) => {
    scrypt(pin,salt,32,modern ? {N:32768,r:8,p:3,maxmem:64*1024*1024} : {},(err,key)=>err ? reject(err) : resolve(key));
  });
}
type CameraSettings = {
  watch?: { revision:number; app:string; screens:number };
  recording?: { revision:number; drive:string; streams:number; bitrate:number };
};
type Config = { launcher?:AppPrefs; camera?:CameraSettings; maintenancePin?: {salt:string; digest:string; digits?:number; version?:2; protect?:boolean;settings?:boolean};
  pinAttempts?:number[]; devices: { key: string; expires: number; secure?:boolean; credential?:Passkey; label?:string }[]; tasks: Task[] };
type Activity = { name: string; time: number; state: string; output: string };
type Options = {
  launcherDriver?:Parameters<typeof launcher>[2];
  library?:(body:Record<string,unknown>)=>unknown;
  config: string;
  openScreenPicker?:()=>Promise<void>;
  displays?:DisplayPhotos;
  webDisplay?:ReturnType<typeof import('./web-display.ts').createWebDisplay>;
  desktopAction?:(action:DesktopAction)=>Promise<void>;
  windows?:typeof desktopWindows;
  processes?:typeof applicationProcesses;
  pointer?:typeof windowsPointer;
  radio?:typeof windowsRadio;
  tlsReady?:()=>boolean;
  cameraChanged?:()=>void;
  requireTLS?:boolean;
  pick: () => Promise<{ path: string; error?: string }>;
  settings: () => Promise<{ onWake: string; onZeroVolume: string }>;
  automation: (trigger: 'wake' | 'zero_volume') => Promise<{ success: boolean }>;
  status: () => string;
  onChange?: () => void;
  preferences?: (changes: Record<string,unknown>|undefined, authorized:()=>boolean) => Promise<unknown>;
  update?: (target?:string) => Promise<unknown>;
  control?: (action:Control,volume?:number)=>void;
  setStartup?: (mode:'off'|'remote'|'tv') => Promise<string>;
};
const hash = (key: string) => createHash('sha256').update(key).digest('hex');

// A selected file is the entire task. No phone-supplied arguments, paths or shell input.
export async function startTask(file: string, activity: Activity) {
  if (process.platform !== 'win32' || !/^[a-z]:\\/i.test(file) || !fs.statSync(file).isFile()) throw Error();
  const ext = path.extname(file).toLowerCase();
  const batch = ext === '.bat' || ext === '.cmd';
  const system = path.join(process.env.SystemRoot!, 'System32');
  let program = file, args: string[] = [];
  if (batch) {
    program = path.join(system, 'cmd.exe');
    args = ['/d', '/v:off', '/s', '/c', '""%TVPC_TASK%""'];
  } else if (ext === '.ps1') {
    program = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    args = ['-NoProfile', '-NonInteractive', '-File', file];
  } else if (ext !== '.exe') throw Error();
  const gui = ext === '.exe';
  const child = spawn(program, args, {
    cwd: path.dirname(file), detached: gui, windowsHide: !gui,
    windowsVerbatimArguments: batch,
    env: batch ? { ...process.env, TVPC_TASK: file } : process.env,
    stdio: gui ? 'ignore' : ['ignore', 'pipe', 'pipe']
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream?.setEncoding('utf8').on('data', chunk => {
      activity.output = (activity.output + chunk).slice(-4096);
    });
  }
  child.once('close', code => {
    if (!gui) activity.state = code === 0 ? 'Hoàn tất' : 'Lỗi · mã ' + code;
  });
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', () => {
      activity.state = gui ? 'Đã mở' : 'Đang chạy';
      if (gui) child.unref();
      resolve();
    });
  });
}

export function installPcActions(app: Express, options: Options) {
  const manager = maintenance();
  const panel=desktop(options.desktopAction);
  const pointer=pointerControl(options.pointer||windowsPointer);
  const windows=options.windows||desktopWindows;
  const processes=options.processes||applicationProcesses;
  const appChoices=new Map<string,{until:number;items:Map<string,{app:string;keys:string[]}>}>();
  const radio=wireless(options.radio);
  const choices=new Map<string,{until:number;items:Map<string,{key:string;dialog:boolean}>}>();
  let listing=false;
  const keys=passkeys();
  const deviceId=(key:string)=>hash('device:'+key).slice(0,16);
  let deriving=false;
  let scope: 'pair'|'settings' = 'pair';
  const settingsSessions = new Map<string,number>();
  // Reopening the remote must not revive work queued before a lock.
  const sessions = new Map<string,symbol>();
  const canEdit = (owner:string)=>owner==='local' || (settingsSessions.get(owner)||0)>Date.now();
  const taskName = (t:Task)=>t.name || path.basename(t.file);
  let maintenanceCode = '', maintenanceDeadline = 0, guesses = 0;
  let code = '', expires = 0, attempts = 0, busy = false, lastRun = 0;
  // Process stops have a result but no task output stream.
  const history: Array<Activity | Omit<Activity,'output'>> = [];
  let saved: Config = fs.existsSync(options.config)
    ? JSON.parse(fs.readFileSync(options.config, 'utf8')) : { devices: [], tasks: [] };
  let nextPicker=0;
  const launch=launcher(()=>saved.launcher||{},launcher=>persist({...saved,launcher}),options.launcherDriver);
  const sharing=installScreenShare(app,()=>!!saved.maintenancePin?.protect);
  const photos=displayPhotos(options.displays);
  const load = (): Config => ({ ...saved, devices: [...saved.devices], tasks: [...saved.tasks] });
  const fingerprint = (req: IncomingMessage) => {
    const token = req.headers.cookie?.match(/(?:^|;\s*)tvpc_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    return token ? hash(token) : '';
  };
  const paired = (req: IncomingMessage) => {
    const key = fingerprint(req);
    const encrypted = !!(req.socket as import('node:tls').TLSSocket).encrypted;
    if(options.tlsReady?.()&&!encrypted)return false;
    return saved.devices.some(d => d.key === key && d.expires > Date.now() && (!d.secure || encrypted));
  };
  const protectedSession = (req:IncomingMessage) => {
    return paired(req) && saved.devices.some(d=>d.key===fingerprint(req) && d.secure===true);
  };
  function persist(config:Config) {
    fs.writeFileSync(options.config + '.tmp', JSON.stringify(config), { mode: 0o600 });
    fs.renameSync(options.config + '.tmp', options.config);
    saved = config;
  }
  function save(config: Config, keepOwner?:string) {
    persist(config);
    manager.clear();
    choices.clear();
    appChoices.clear();
    sessions.clear();
    photos.stop();
    pointer.stop();
    panel.cancel();
    keys.reset();
    for (const owner of settingsSessions.keys()) {
      if (owner!==keepOwner || !canEdit(owner)) settingsSessions.delete(owner);
      else manager.permit(owner,settingsSessions.get(owner));
    }
    maintenanceCode = '';
    options.onChange?.();
  }

  // All device access uses the same session and origin checks.
  app.use('/api/pc', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const fail = (status: number, error: string) => res.status(status).json({ error });
    const host = req.get('host');
    if (req.method !== 'POST' || !host || req.get('origin') !== req.protocol + '://' + host ||
        req.get('X-TV-PC') !== '1' || !req.is('application/json')) return fail(403, 'Yêu cầu không hợp lệ.');
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') &&
      /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    if (!local && (options.requireTLS || options.tlsReady?.() || process.env.TVPC_TLS_CERT || process.env.TVPC_TLS_KEY) && !req.secure)
      return fail(403, 'Hãy mở remote bằng HTTPS trên iPhone.');
    try {
      const data = load();
      const action = req.path;
      if (!req.body || typeof req.body!=='object' || Array.isArray(req.body)) return fail(400,'Dữ liệu không hợp lệ.');
      if (action === '/pair') {
        if (scope!=='pair') return fail(403,'Dùng PIN ghép đôi trên TV.');
        if (!code || Date.now() >= expires || attempts >= 5) return fail(403, 'Hãy tạo PIN mới trên TV hoặc PC.');
        attempts++;
        if (req.body?.code !== code) {
          if (attempts >= 5) {
            code = '';
            endPin('locked');
            return fail(403,'Đã nhập sai 5 lần. Hãy tạo PIN mới.');
          }
          return fail(403, 'PIN chưa đúng.');
        }
        code = '';
        const token = randomBytes(32).toString('hex');
        data.devices = [...data.devices.filter(d => d.expires > Date.now()).slice(-9),
          { key: hash(token), secure:req.secure,
            label:/iPhone/i.test(req.get('user-agent')||'')?'iPhone':/iPad/i.test(req.get('user-agent')||'')?'iPad':/Android/i.test(req.get('user-agent')||'')?'Android':'Trình duyệt', expires: Date.now() + 30 * 86400000 }];
        save(data);
        endPin('paired');
        res.cookie('tvpc_session', token, {
          httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 30 * 86400000
        });
        return res.json({ ok: true });
      }
      if (action === '/forget') {
        const key = fingerprint(req);
        if (paired(req)) {
          data.devices = data.devices.filter(d => d.key !== key);
          save(data);
        }
        res.clearCookie('tvpc_session', { httpOnly: true, sameSite: 'strict', secure: req.secure });
        return res.json({ ok: true });
      }
      if (!local && !paired(req)) {
        return fail(401, 'Cần ghép đôi với PC.');
      }
      const owner = local ? 'local' : fingerprint(req);
      if (!sessions.has(owner)) sessions.set(owner,Symbol());
      const session=sessions.get(owner);
      const deadline=settingsSessions.get(owner);
      const current=()=>local || (sessions.get(owner)===session && paired(req));
      const readable=()=>current() && (!saved.maintenancePin?.protect || canEdit(owner));
      const writable=()=>current() && (local || ((deadline||0)>Date.now() && canEdit(owner)));
      const expired=()=>fail(403,'Phiên đã hết hạn. Hãy mở lại remote.');
      const locked=!!saved.maintenancePin?.protect && !canEdit(owner);
      if (locked && !protectedSession(req)) return fail(401,'Cần ghép đôi lại qua HTTPS.');
      const device=saved.devices.find(d=>d.key===owner);
      const origin=req.get('origin')!;
      const passkeyReady=!!saved.maintenancePin?.protect && !local && protectedSession(req)
        && /^[a-z0-9-]+(?:[.][a-z0-9-]+)*[.][a-z][a-z0-9-]*$/i.test(req.hostname);
      const registered=passkeyReady && device?.credential?.origin===origin;
      const lastPair=Math.max(0,...saved.devices.map(d=>d.expires-30*86400000));
      const sixDigits=saved.maintenancePin?.digits===6;
      if (locked && action==='/list') return res.json({locked:true,registered,lastPair,sixDigits});
      if (locked && !['/agent/settings-unlock','/agent/settings-lock','/agent/unlock','/agent/passkey-login','/agent/passkey-verify'].includes(action))
        return res.status(403).json({locked:true,error:'Phiên đã khóa. Nhập lại PIN bảo vệ.'});
      if (action.startsWith('/agent/')) {
        const command = action.slice(7);
        if(command==='launcher'){
          const permitted=()=>writable()&&(local||!!saved.maintenancePin?.protect&&protectedSession(req)&&req.secure);
          if(!permitted())return fail(403,'Mở khóa bằng PIN bảo vệ qua HTTPS để quản lý ứng dụng.');
          try{
            const result=await launch(req.body,permitted);
            return permitted()?res.json(result):expired();
          }catch(e){
            if(e instanceof Error && !('code' in e))return fail(409,e.message);
            return fail(409,'Windows không thực hiện được. Kiểm tra cửa sổ, quyền và trạng thái ứng dụng.');
          }
        }
        if(command==='library'){
          if(!readable()||(!local&&!protectedSession(req)))return fail(403,'Cần ghép đôi qua HTTPS.');
          if(!options.library)return fail(503,'Hãy cập nhật TV PC.');
          try{return res.json(options.library(req.body));}
          catch(e){return fail(400,(e as Error).message);}
        }
        if(command==='apps'||command==='add-app'){
          const allowed=()=>writable()&&(local||(!!saved.maintenancePin?.protect&&protectedSession(req)));
          if(!allowed())return fail(403,'Cần HTTPS và PIN bảo vệ để thêm ứng dụng.');
          const system=path.join(process.env.SystemRoot||'C:\\Windows','System32');
          const settings=await options.settings();
          if(!allowed())return expired();
          // Never accept a path or arguments from a phone.
          const seen=new Set(saved.tasks.map(t=>t.file.toLowerCase()));
          const apps=[
            ['wake','',settings.onWake||''],['hide','',settings.onZeroVolume||''],
            ['calculator','Máy tính bỏ túi',path.join(system,'calc.exe')],
            ['notepad','Notepad',path.join(system,'notepad.exe')],
            ['taskmgr','Task Manager',path.join(system,'Taskmgr.exe')],
            ['mixer','Bộ trộn âm lượng',path.join(system,'SndVol.exe')]
          ].flatMap(([id,name,raw])=>{
            const file=raw.replace(/^"([^"]+)"$/,'$1');
            if(!/^[a-z]:\\[^"]+\.exe$/i.test(file)||seen.has(file.toLowerCase())||
              !fs.statSync(file,{throwIfNoEntry:false})?.isFile())return [];
            seen.add(file.toLowerCase());
            return [{id,name:name||path.basename(file),file}];
          });
          if(command==='apps')return res.json({apps:apps.map(({id,name})=>({id,name}))});
          const app=apps.find(a=>a.id===req.body.id);
          if(!app||Object.keys(req.body).length!==1||saved.tasks.length>=100)
            return fail(400,'Chọn một ứng dụng còn khả dụng trong danh sách.');
          const fresh=load();
          fresh.tasks.push({id:randomUUID(),file:app.file,name:app.name});
          save(fresh,owner);
          return res.json({ok:true});
        }
        if (command==='settings-unlock' && !local) {
          if (scope!=='settings' || !code || Date.now()>=expires || attempts>=5)
            return fail(403,'Trên TV chọn Cài đặt → Mã cài đặt để lấy mã mới.');
          if (req.body?.code!==code) {
            if (++attempts>=5) { code=''; endPin('locked'); }
            return fail(403,'Mã cài đặt không đúng.');
          }
          code='';
          endPin('authorized');
          settingsSessions.set(owner,Date.now()+900000);
          manager.permit(owner);
          return res.json({ok:true});
        }
        if (command==='settings-lock' && !local) {
          sessions.delete(owner);
          photos.stop(owner);
          pointer.stop(owner);
          keys.reset(owner);
          panel.cancel(owner);
          settingsSessions.delete(owner);
          manager.lock(owner);
          choices.delete(owner);
          appChoices.delete(owner);
          options.onChange?.();
          return res.json({ok:true,locked:!!saved.maintenancePin?.protect});
        }
        if (['save-preferences','save-camera','startup','maintenance-pin','forget-others'].includes(command) && !canEdit(owner))
          return fail(403,'Nhập mã cài đặt từ TV để lưu thay đổi.');
        if(command==='pointer'){
          const allowed=()=>!local && req.secure && !!saved.maintenancePin?.protect && protectedSession(req) && writable();
          if(!allowed())return fail(403,'Chuột PC cần remote HTTPS đã ghép đôi và mở khóa bằng PIN bảo vệ.');
          const result=await pointer.run(owner,req.body,allowed);
          if('error' in result)return fail(409,result.error);
          return res.json(result);
        }
        if(command==='web'){
          const allowed=()=>!!saved.maintenancePin?.protect && (local||protectedSession(req)) && writable();
          if(!allowed())return fail(403,'Dùng HTTPS và mở khóa bằng PIN bảo vệ để mở trang web.');
          if(!options.webDisplay)return fail(503,'Trình duyệt chưa sẵn sàng.');
          const result=await options.webDisplay(owner,req.body,allowed);
          if(!allowed())return fail(403,'Remote đã khóa.');
          if('error' in result)return fail(400,result.error);
          return res.json(result);
        }
        if(command==='screens'||command==='snapshot'||command==='open-share'){
          const ready=!!saved.maintenancePin?.protect && (local||protectedSession(req)) && writable();
          const allowed=()=>!local && !!saved.maintenancePin?.protect && protectedSession(req) && writable();
          if(command==='screens'){
            const sources=ready?sharing.list():[];
            if(ready && !local && options.displays){
              try{
                const monitors=await photos.list(owner,session!,allowed);
                if(!allowed())return expired();
                return res.json({local,ready,sources:[...sources,...monitors]});
              }catch{
                if(!allowed())return expired();
                if(!sources.length)return fail(503,'Không đọc được màn hình Windows. Kiểm tra bản cài TV PC.');
              }
            }
            return res.json({local,ready,sources});
          }
          if(!ready)return fail(403,'Cần HTTPS và PIN bảo vệ để xem màn hình.');
          if(command==='open-share'){
            if(Object.keys(req.body).length)return fail(400,'Không nhận tham số mở cửa sổ.');
            if(!options.openScreenPicker)return fail(503,'Không thể mở chia sẻ trên PC.');
            if(!sharing.list().length && Date.now()>=nextPicker){
              nextPicker=Date.now()+15000;
              try{await options.openScreenPicker();}
              catch{nextPicker=0;return fail(503,'Không mở được cửa sổ. Kiểm tra Chrome hoặc Edge trên PC.');}
            }
            if(!writable()||!saved.maintenancePin?.protect)return expired();
            return res.json({ok:true});
          }
          const {id,height}=req.body;
          if(typeof id!=='string'||![720,1080].includes(height))return fail(400,'Nguồn hoặc chất lượng không hợp lệ.');
          let frame:Buffer|undefined;
          if(req.body.native===true){
            if(!allowed())return expired();
            if(Object.keys(req.body).length!==3)return fail(400,'Chỉ chọn màn hình từ danh sách.');
            try{frame=await photos.capture(owner,session!,id,height,res,allowed);}
            catch(e){
              if(!allowed())return expired();
              return fail(409,(e as Error).message);
            }
            if(!allowed())return expired();
          }else frame=await sharing.capture(id,height,res);
          if(!writable()||!saved.maintenancePin?.protect)return expired();
          if(!frame)return fail(409,'Nguồn bận hoặc đã dừng. Hãy tải lại danh sách.');
          return res.json({image:'data:image/jpeg;base64,'+frame.toString('base64'),at:Date.now()});
        }
        if(command==='wireless'){
          const allowed=()=>writable()&&(local||protectedSession(req));
          const wifi=req.body.action==='wifi';
          if(!wifi&&!allowed())return fail(403,'Cần HTTPS và quyền cài đặt để quản lý Bluetooth.');
          try{
            const result=await radio(session!,req.body,allowed);
            if(wifi?!readable():!allowed())return expired();
            return res.json(result);
          }catch(e){
            const message=e instanceof Error?e.message:'';
            return fail(400,/^(Lệnh không|Hãy tải lại|Bluetooth đang|Phiên đã)/.test(message)?message:
              wifi?'Windows chưa đọc được tín hiệu Wi-Fi.':'Windows chưa hoàn tất thao tác. Kiểm tra Bluetooth trên PC.');
          }
        }
        if(command==='windows'||command==='close-window'||command==='end-app'){
          if(!writable()||(!local && !protectedSession(req)))return fail(403,'Cần HTTPS và quyền cài đặt để quản lý cửa sổ.');
          if(listing)return fail(409,'Đang đọc cửa sổ PC. Hãy thử lại.');
          listing=true;
          try{
            const permitApps=!!saved.maintenancePin?.protect && !local && protectedSession(req);
            if(command==='end-app'){
              if(!permitApps)return fail(403,'Cần HTTPS và PIN bảo vệ.');
              const ticket=appChoices.get(owner);
              const target=ticket?.items.get(req.body.id);
              if(ticket && ticket.until<=Date.now())return fail(409,'Danh sách tiến trình đã hết hạn. Chọn lại để xác nhận.');
              if(!ticket||!target||req.body.confirm!==true||
                 req.body.count!==target.keys.length||Object.keys(req.body).length!==3)
                return fail(409,'Tải lại danh sách và xác nhận đúng số tiến trình.');
              appChoices.delete(owner);
              choices.delete(owner);
              const {ended}=await processes(target.keys);
              history.unshift({name:target.app,time:Date.now(),state:'Buộc dừng '+ended+'/'+target.keys.length});
              history.splice(20);
              if(!writable())return expired();
              return res.json({ended,total:target.keys.length});
            }
            if(command==='windows'){
              appChoices.delete(owner);
              const [{rows},apps]=await Promise.all([windows(),permitApps?processes().catch(()=>null):null]);
              if(!writable())return expired();
              const groups=new Map<string,NonNullable<typeof apps>['rows']>();
              for(const p of apps?.rows||[]){
                const name=p.app.toLowerCase();
                if(!groups.has(name))groups.set(name,[]);
                groups.get(name)!.push(p);
              }
              const targets=new Map<string,{app:string;keys:string[]}>();
              const processesByApp=Array.from(groups.values(),group=>{
                const {app,camera}=group[0];
                const ticket=(keys:string[])=>{
                  const id=randomUUID();
                  targets.set(id,{app,keys});
                  return id;
                };
                return {app,camera,all:group.length>1 && group.length<=32?ticket(group.map(p=>p.key)):null,
                  entries:group.map(p=>({id:ticket([p.key]),pid:p.pid}))};
              });
              if(permitApps)appChoices.set(owner,{until:Date.now()+60000,items:targets});
              const items=new Map<string,{key:string;dialog:boolean}>();
              const list=rows.slice(0,150).map(({key,app,title,minimized,dialog=false})=>{
                const id=randomUUID();
                if(key)items.set(id,{key,dialog});
                return {id,app,title,minimized,dialog,blocked:!key};
              });
              choices.set(owner,{until:Date.now()+60000,items});
              return res.json({list,processesByApp,processStatus:!permitApps?'locked':apps?'ready':'unavailable'});
            }
            const set=choices.get(owner);
            const choice=set?.items.get(req.body.id);
            if(set && set.until<=Date.now())return fail(409,'Danh sách cửa sổ đã hết hạn. Chọn lại để xác nhận.');
            if(!set||!choice|| (choice.dialog ? req.body.confirmError!==true || Object.keys(req.body).length!==2 : Object.keys(req.body).length!==1))
              return fail(409,'Hãy tải lại danh sách rồi chọn cửa sổ.');
            set.items.delete(req.body.id);
            const {sent,denied}=await windows(choice.key);
            if(denied)return fail(409,'Windows từ chối đóng hộp lỗi. Dùng phiên điều khiển màn hình Windows để xử lý trực tiếp.');
            if(!sent)return fail(409,'Cửa sổ đã thay đổi hoặc Windows từ chối. Hãy tải lại.');
            return res.json({sent:true});
          }catch{return fail(503,command==='end-app'?'Chưa xác nhận được kết quả. Hãy tải lại danh sách.':'Không đọc được cửa sổ. Hãy cập nhật TV PC trên Windows.');}
          finally{listing=false;}
        }
        if(command==='desktop-status') return res.json({...panel.status(),secure:local||protectedSession(req),canEdit:canEdit(owner)});
        if(command==='desktop'){
          if(!writable()) return expired();
          if(!local && !protectedSession(req)) return fail(403,'Dùng HTTPS và ghép đôi lại trước khi điều khiển Windows.');
          if(Object.keys(req.body).some(k=>k!=='action' && !(k==='key' && req.body.action==='restart')))
            return fail(400,'Không nhận tham số bổ sung.');
          if(req.body.action==='restart'){
            const jobs=await manager.request('jobs',{},owner,local);
            if(!writable()) return expired();
            if(jobs.active) return fail(409,'Hãy chờ bảo trì hoàn tất.');
            if(!local && (deadline||0)<Date.now()+35000) return fail(403,'Hãy mở lại quyền cài đặt trước khi khởi động lại.');
          }
          try {
            const result=await panel.request(owner,req.body,writable);
            if(!writable()) return expired();
            return res.json({...result,secure:true,canEdit:true});
          }
          catch(e){return fail(400,(e as Error).message);}
        }
        if((panel.status().remaining || panel.status().running) && ['execute','apply-update'].includes(command))
          return fail(409,'Hủy khởi động lại trước khi bảo trì.');
        if(command==='devices' || command==='disconnect'){
          if(!writable()) return expired();
          if(command==='disconnect'){
            const removed=data.devices.find(d=>deviceId(d.key)===req.body.id && d.key!==owner);
            if(!removed) return fail(404,'Không tìm thấy thiết bị.');
            code='';endPin('revoked');
            data.devices=data.devices.filter(d=>d!==removed);
            save(data,owner);
          }
          return res.json({devices:data.devices.filter(d=>d.expires>Date.now()).map(d=>({
            id:deviceId(d.key),label:d.label||'Trình duyệt',current:d.key===owner,secure:!!d.secure,pairedAt:d.expires-30*86400000
          }))});
        }
        if(command.startsWith('passkey-')){
          if(!passkeyReady || !device) return fail(403,'Cần PIN bảo vệ và tên miền HTTPS đã ghép đôi.');
          const login=command==='passkey-login'||command==='passkey-verify';
          if(login && !registered) return fail(403,'Chưa đăng ký passkey.');
          const recent=()=>writable() && (deadline||0)>Date.now()+780000;
          if(!login && !recent()) return fail(403,'Khóa rồi mở lại bằng PIN hoặc mã TV trong 2 phút.');
          try{
            if(command==='passkey-login'||command==='passkey-create'){
              const opts=await keys.begin(owner,origin,login?device.credential:undefined);
              if(!current() || (!login && !recent())) {keys.reset(owner);return expired();}
              return res.json(opts);
            }
            if(!['passkey-save','passkey-verify','passkey-remove'].includes(command)) return fail(404,'Không hỗ trợ.');
            const credential=command==='passkey-remove'?undefined:
              await keys.finish(owner,origin,req.body,login?device.credential:undefined);
            if(!current() || (!login && !recent()) || !saved.devices.includes(device)) return expired();
            const fresh=load();
            fresh.devices=fresh.devices.map(d=>d===device?{...d,credential}:d);
            persist(fresh);
            keys.reset(owner);
            if(login){settingsSessions.set(owner,Date.now()+900000);manager.permit(owner);}
            return res.json({ok:true});
          }catch{return fail(403,'Không xác minh được passkey. Hãy thử lại hoặc dùng PIN.');}
        }
        if (command==='camera') return res.json({camera:data.camera||{},canEdit:canEdit(owner)});
        if (command==='save-camera') {
          const {section,revision,app,screens,drive,streams,bitrate}=req.body;
          if (section!=='watch' && section!=='recording') return fail(400,'Mục camera không hợp lệ.');
          const camera={...data.camera};
          const current=section==='watch'?camera.watch:camera.recording;
          if (revision!==(current?.revision??0))
            return fail(409,'Đã có thay đổi trên PC. Tải lại trước khi lưu.');
          if (section==='watch') {
            if (typeof app!=='string' || app.length>128 || /[\\/:\x00-\x1f]/.test(app) ||
                !Number.isInteger(screens) || screens<0 || screens>4)
              return fail(400,'Kiểm tra tên ứng dụng và số màn hình.');
            camera.watch={revision:revision+1,app:app.trim(),screens};
          } else {
            if (typeof drive!=='string' || !/^[A-Z]:$/.test(drive) ||
                !Number.isInteger(streams) || streams<1 || streams>256 ||
                !Number.isFinite(bitrate) || bitrate<0.1 || bitrate>500 || !Number.isInteger(bitrate*10))
              return fail(400,'Kiểm tra ổ đĩa, số camera và bitrate.');
            camera.recording={revision:revision+1,drive,streams,bitrate};
          }
          persist({...data,camera});
          options.cameraChanged?.();
          return res.json({camera,canEdit:true});
        }
        if (command==='forget-others') {
          data.devices=data.devices.filter(d=>d.key===owner);
          code=''; endPin('revoked');
          save(data,owner);
          return res.json({ok:true});
        }
        if (command === 'maintenance-pin') {
          if (!local && !protectedSession(req)) return fail(403,'Chỉ đặt PIN qua HTTPS sau khi ghép đôi hoặc trực tiếp trên PC.');
          if (!local && saved.maintenancePin?.protect && (settingsSessions.get(owner)||0)<Date.now()+780000)
            return fail(403,'Hãy khóa rồi mở lại bằng PIN trước khi đổi hoặc tắt bảo vệ.');
          const pin = req.body?.pin;
          const protect=req.body.protect===true;
          const settings=protect||req.body.settings===true;
          // Only an explicit setup can expand a legacy maintenance PIN to full remote access.
          if (settings && pin!==null && !req.secure && !options.tlsReady?.()) return fail(403,'Bật HTTPS trước khi đặt PIN bảo vệ.');
          if (settings && pin!==null && (typeof pin!=='string' || !/^\d{6}$/.test(pin) ||
              /^(\d)\1+$/.test(pin) || ['012345678901','123456789012','987654321098'].some(seq=>seq.includes(pin))))
            return fail(400,'Dùng PIN riêng 6 số, tránh số lặp hoặc dãy liên tiếp.');
          if (deriving) return fail(429,'Đang xử lý PIN. Thử lại sau.');
          if (pin !== null && (typeof pin !== 'string' || !/^\d{6,12}$/.test(pin)))
            return fail(400,'Dùng từ 6 đến 12 chữ số.');
          const salt = randomBytes(16).toString('hex');
          deriving=true;
          let digest: Buffer|null;
          try { digest = pin === null ? null : await derivePin(pin,salt); }
          finally { deriving=false; }
          if (!writable()) return expired();
          const fresh = load();
          if (digest) fresh.maintenancePin = {salt,digest:digest.toString('hex'),protect,settings,version:2,digits:pin.length};
          else delete fresh.maintenancePin;
          sharing.stop();
          fresh.devices=fresh.devices.map(({credential,...d})=>d);
          delete fresh.pinAttempts;
          code=''; endPin('revoked');
          save(fresh,owner);
          return res.json({ok:true});
        }
        if (command === 'authorize' && local) {
          maintenanceCode = randomInt(100000,1000000).toString();
          maintenanceDeadline = Date.now() + 120000;
          guesses = 0;
          return res.json({code: maintenanceCode});
        }
        if (command === 'unlock' && !local) {
          const input = req.body?.code;
          const temporary = maintenanceCode && Date.now() < maintenanceDeadline && guesses++ < 5;
          if (!locked && temporary && input === maintenanceCode) {
            maintenanceCode = '';
          } else {
            const record = data.maintenancePin;
            if (!record || typeof input !== 'string' || !/^\d{6,12}$/.test(input))
              return fail(403,'Mã sai hoặc đã hết hạn.');
            if (!protectedSession(req)) return fail(403,'Mở remote bằng HTTPS rồi ghép đôi lại để dùng PIN.');
            const recent=(saved.pinAttempts||[]).filter(t=>Date.now()-t<900000);
            if (recent.length>=5) return fail(429,'Quá nhiều lần thử. Chờ 15 phút hoặc dùng mã cài đặt trên TV.');
            if (deriving) return fail(429,'Đang kiểm tra PIN. Thử lại sau.');
            deriving=true;
            try {
              persist({...load(),pinAttempts:[...recent,Date.now()]});
              const key=await derivePin(input,record.salt,record.version===2);
              if (!current() || !protectedSession(req) || saved.maintenancePin!==record ||
                  !timingSafeEqual(key,Buffer.from(record.digest,'hex'))) return fail(403,'PIN không đúng.');
              const fresh=load();
              delete fresh.pinAttempts;
              persist(fresh);
              if (record.protect||record.settings) settingsSessions.set(owner,Date.now()+900000);
            } finally { deriving=false; }
          }
          manager.permit(owner);
          return res.json({ok:true});
        }
        try {
          if (options.update && (command==='check-update' || command==='apply-update')) {
            if (command==='check-update') {
              const result=await options.update();
              if (!readable()) return expired();
              return res.json(result);
            }
            const {unlocked,active}=await manager.request('jobs',{},owner,local);
            if (!readable()) return expired();
            if (!unlocked) return fail(403,'Mở quyền bảo trì trước khi cập nhật TV PC.');
            if (active) return fail(409,'Chờ bảo trì phần mềm hoàn tất.');
            const target=req.body?.target;
            if (typeof target!=='string'||!/^[a-f0-9]{7,40}$/.test(target)) return fail(400,'Hãy kiểm tra lại phiên bản.');
            return res.json(await options.update(target));
          }
          if (command==='startup' && options.setStartup) {
            const {unlocked}=await manager.request('jobs',{},owner,local);
            if (!writable()) return expired();
            if (!unlocked) return fail(403,'Cần mã bảo trì để đổi chế độ khởi động.');
            if (!['off','remote','tv'].includes(req.body?.mode)) return fail(400,'Chế độ không hợp lệ.');
            return res.json({mode:await options.setStartup(req.body.mode)});
          }
          if ((command==='preferences' || command==='save-preferences') && options.preferences) {
            const reading=command==='preferences';
            const authorized=reading ? readable : writable;
            const result = await options.preferences(reading ? undefined : req.body, authorized);
            if (!authorized()) return expired();
            return res.json(result);
          }
          const result = command==='metrics' ? await metrics() :
            command==='inventory' ? await inventory() :
            command==='events' ? await events() :
            await manager.request(command,req.body,owner,local);
          if (!readable()) return expired();
          if (command==='jobs') {
            const rights=await windowsRights();
            if(!readable())return expired();
            const editUntil=settingsSessions.get(owner)||0;
            return res.json({...result,rights,registered,passkeyReady,tlsReady:!!options.tlsReady?.()||req.secure,
              protected:!!saved.maintenancePin?.protect,pinAllowed:local||protectedSession(req),
              hasPin:!!saved.maintenancePin,sixDigits,settingsPin:!!(saved.maintenancePin?.settings||saved.maintenancePin?.protect),
              editUntil,editRemaining:Math.max(0,editUntil-Date.now()),
              canEdit:canEdit(owner)});
          }
          return res.json(result);
        } catch (err) {
          const msg = err instanceof Error && !('code' in err) && err.message.length < 120 ? err.message : 'Không đọc được dữ liệu Windows.';
          return fail(400,msg);
        }
      }
      if (!local && !['/list', '/run'].includes(action) && !(canEdit(owner) && ['/add','/remove','/rename','/preset'].includes(action))) return fail(401, 'Cần quyền quản trị trên PC.');
      if (action === '/code') {
        return res.json({ code: issuePin() });
      }
      if (action === '/revoke') {
        code = '';
        endPin('revoked');
        data.devices = [];
        save(data);
      } else if (action==='/preset') {
        const {name,control,volume}=req.body||{};
        if (!options.control || !controls.includes(control) || typeof name!=='string' || !name.trim() ||
            name.length>48 || /[\x00-\x1f]/.test(name) || data.tasks.length>=100)
          return fail(400,'Tên hoặc thao tác không hợp lệ. Tối đa 100 tác vụ.');
        if (control==='setVolume' && (!Number.isInteger(volume)||volume<1||volume>100))
          return fail(400,'Chọn mức âm lượng từ 1 đến 100%.');
        data.tasks.push({name:name.trim(),control,volume:control==='setVolume'?volume:undefined,file:'',id:randomUUID()});
        save(data,owner);
      } else if (action === '/rename') {
        const task=data.tasks.find(t=>t.id===req.body?.id);
        const name=req.body?.name;
        if (!task || typeof name!=='string' || !name.trim() || name.length>48 || /[\x00-\x1f]/.test(name))
          return fail(400,'Tên tác vụ cần từ 1 đến 48 ký tự.');
        data.tasks=data.tasks.map(t=>t===task ? {...t,name:name.trim()} : t);
        save(data,owner);
      } else if (action === '/add') {
        if (Object.keys(req.body||{}).length) return fail(400,'Chỉ chọn tệp trên PC.');
        if (busy) return fail(409, 'Đang chọn tệp trên PC.');
        busy = true;
        try {
          const selected = await options.pick();
          if (!writable()) return expired();
          const file = selected.path;
          if (selected.error) return fail(400, 'Không mở được cửa sổ chọn tệp.');
          if (file) {
            if (!/^[a-z]:\\/i.test(file) || !/\.(exe|bat|cmd|ps1)$/i.test(file) || !fs.statSync(file).isFile())
              return fail(400, 'Chọn tệp EXE, BAT, CMD hoặc PS1 trên ổ đĩa PC.');
            const fresh = load();
            if (!fresh.tasks.some(t => t.file.toLowerCase() === file.toLowerCase())) {
              fresh.tasks.push({ file, id: randomUUID() });
              save(fresh,owner);
            }
          }
        } finally { busy = false; }
      } else if (action === '/remove') {
        const settings=await options.settings();
        const task=data.tasks.find(t=>t.id===req.body?.id);
        if (!task) return fail(404,'Không tìm thấy tác vụ.');
        if ([settings.onWake,settings.onZeroVolume].includes('tvpc-task:'+task.id))
          return fail(409,'Hãy bỏ liên kết trong Cài đặt trước khi gỡ tác vụ.');
        if (!writable()) return expired();
        if (saved.tasks.some(t=>!data.tasks.includes(t))) return fail(409,'Tải lại danh sách tác vụ.');
        const fresh=load();
        fresh.tasks=fresh.tasks.filter(t=>t.id!==task.id);
        save(fresh,owner);
      } else if (action === '/list' || action === '/run') {
        const settings = await options.settings();
        const tasks = [
          { id: 'zero_volume', name: 'Tác vụ khi ẩn TV', enabled: !!settings.onZeroVolume },
          { id: 'wake', name: 'Tác vụ khi bật TV', enabled: !!settings.onWake },
          ...data.tasks.map(t => ({ id: t.id, name: taskName(t), enabled: true }))
        ];
        if (!readable()) return expired();
        if (action === '/list') {
          const status = [os.hostname(), options.status(),
            'RAM trống ' + (os.freemem() / 2**30).toFixed(1) + ' GB',
            'TV PC chạy ' + Math.floor(process.uptime() / 60) + ' phút'].join(' · ');
          return res.json({ local, registered, lastPair, protected:!!saved.maintenancePin?.protect,canEdit:canEdit(owner), tasks, status, history, count: data.devices.filter(d => d.expires > Date.now()).length });
        }
        const task = tasks.find(t => t.id === req.body?.id && t.enabled);
        if (!task) return fail(404, 'Tác vụ chưa được cấu hình.');
        if (Date.now() - lastRun < 2000) return fail(429, 'Chờ 2 giây rồi thử lại.');
        lastRun = Date.now();
        const entry = { name: task.name, time: Date.now(), state: 'Đang mở', output: '' };
        history.unshift(entry);
        history.length = Math.min(history.length, 20);
        try {
          if (task.id === 'wake' || task.id === 'zero_volume') {
            const result = await options.automation(task.id);
            if (!result.success) throw Error();
            entry.state = 'Đã gửi lệnh';
          } else {
            const chosen=data.tasks.find(t=>t.id===task.id)!;
            if (chosen.control && controls.includes(chosen.control) && options.control) {
              options.control(chosen.control,chosen.volume);
              entry.state='Đã gửi lệnh';
            } else await startTask(chosen.file,entry);
          }
          return res.json(entry);
        } catch {
          entry.state = 'Không mở được';
          return fail(400, 'Kiểm tra tệp và quyền chạy trên PC.');
        }
      } else return fail(404, 'Không có thao tác này.');
      return res.json({ ok: true });
    } catch { return fail(500, 'Không đọc hoặc lưu được cấu hình trên PC.'); }
  });
  let notify: ((reason:string)=>void) | undefined;
  let expiration: NodeJS.Timeout | undefined;
  function endPin(reason:string) {
    clearTimeout(expiration);
    const callback = notify;
    notify = undefined;
    callback?.(reason);
  }
  function issuePin(onEnd?: (reason:string)=>void, purpose:'pair'|'settings'='pair') {
    scope=purpose;
    endPin('replaced');
    notify = onEnd;
    const previous = code;
    do { code = randomInt(100000,1000000).toString(); } while (code === previous);
    attempts = 0;
    expires = Date.now()+120000;
    expiration = setTimeout(() => { code=''; endPin('expired'); },120000);
    expiration.unref();
    return code;
  }
  return Object.assign(paired,{ issuePin,
    dismissPin:()=>{code='';endPin('revoked');},
    lastPair:()=>Math.max(0,...saved.devices.map(d=>d.expires-30*86400000)),
    protected:()=>!!saved.maintenancePin?.protect,
    allowed:(req:IncomingMessage)=>paired(req) && (!options.tlsReady?.()||protectedSession(req)) &&
      (!saved.maintenancePin?.protect || (protectedSession(req)&&canEdit(fingerprint(req)))),
    taskOptions:()=>saved.tasks.filter(t=>t.file).map(t=>({id:t.id,name:taskName(t)})),
    taskFile:(id:string)=>saved.tasks.find(t=>t.id===id)?.file
  });
}
