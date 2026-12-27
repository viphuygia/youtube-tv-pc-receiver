import type { Express } from 'express';
import type { IncomingMessage } from 'node:http';
import { randomBytes, randomInt, randomUUID, createHash, timingSafeEqual, scrypt } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { metrics, inventory, events } from './monitor.ts';
import { maintenance } from './maintenance.ts';

const controls = ['mute','unMute','play','pause','setVolume'] as const;
type Control = typeof controls[number];
type Task = { id: string; file: string; name?:string; control?:Control; volume?:number };
function derivePin(pin: string, salt: string) {
  return new Promise<Buffer>((resolve,reject) => {
    scrypt(pin,salt,32,(err,key)=>err ? reject(err) : resolve(key));
  });
}
type Config = { maintenancePin?: {salt:string; digest:string}; devices: { key: string; expires: number }[]; tasks: Task[] };
type Activity = { name: string; time: number; state: string; output: string };
type Options = {
  config: string;
  pick: () => Promise<{ path: string; error?: string }>;
  settings: () => Promise<{ onWake: string; onZeroVolume: string }>;
  automation: (trigger: 'wake' | 'zero_volume') => Promise<{ success: boolean }>;
  status: () => string;
  onChange?: () => void;
  preferences?: (changes?: Record<string,unknown>) => Promise<unknown>;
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
  let pinAttempts: number[] = [];
  let scope: 'pair'|'settings' = 'pair';
  const settingsSessions = new Map<string,number>();
  const canEdit = (owner:string)=>owner==='local' || (settingsSessions.get(owner)||0)>Date.now();
  const taskName = (t:Task)=>t.name || path.basename(t.file);
  let maintenanceCode = '', maintenanceDeadline = 0, guesses = 0;
  let code = '', expires = 0, attempts = 0, busy = false, lastRun = 0;
  const history: Activity[] = [];
  let saved: Config = fs.existsSync(options.config)
    ? JSON.parse(fs.readFileSync(options.config, 'utf8')) : { devices: [], tasks: [] };
  const load = (): Config => ({ ...saved, devices: [...saved.devices], tasks: [...saved.tasks] });
  const fingerprint = (req: IncomingMessage) => {
    const token = req.headers.cookie?.match(/(?:^|;\s*)tvpc_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    return token ? hash(token) : '';
  };
  const paired = (req: IncomingMessage) => {
    const key = fingerprint(req);
    return saved.devices.some(d => d.key === key && d.expires > Date.now());
  };
  function save(config: Config, keepOwner?:string) {
    fs.writeFileSync(options.config + '.tmp', JSON.stringify(config), { mode: 0o600 });
    fs.renameSync(options.config + '.tmp', options.config);
    saved = config;
    manager.clear();
    for (const owner of settingsSessions.keys()) {
      if (owner!==keepOwner || !canEdit(owner)) settingsSessions.delete(owner);
      else manager.permit(owner);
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
    if (!local && (process.env.TVPC_TLS_CERT || process.env.TVPC_TLS_KEY) && !req.secure)
      return fail(403, 'Hãy mở remote bằng HTTPS trên iPhone.');
    try {
      const data = load();
      const action = req.path;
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
          { key: hash(token), expires: Date.now() + 30 * 86400000 }];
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
      if (action.startsWith('/agent/')) {
        const command = action.slice(7);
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
          settingsSessions.delete(owner);
          manager.lock(owner);
          return res.json({ok:true});
        }
        if (['save-preferences','startup','maintenance-pin','forget-others'].includes(command) && !canEdit(owner))
          return fail(403,'Nhập mã cài đặt từ TV để lưu thay đổi.');
        if (command==='forget-others') {
          data.devices=data.devices.filter(d=>d.key===owner);
          code=''; endPin('revoked');
          save(data,owner);
          return res.json({ok:true});
        }
        if (command === 'maintenance-pin') {
          if (!local && !paired(req)) return fail(403,'Cần ghép đôi.');
          const pin = req.body?.pin;
          if (pin !== null && (typeof pin !== 'string' || !/^\d{6,12}$/.test(pin)))
            return fail(400,'Dùng từ 6 đến 12 chữ số.');
          const salt = randomBytes(16).toString('hex');
          const digest = pin === null ? null : await derivePin(pin,salt);
          if (!canEdit(owner) || (!local && !paired(req))) return fail(403,'Phiên đã hết hạn.');
          const fresh = load();
          if (digest) fresh.maintenancePin = {salt,digest:digest.toString('hex')};
          else delete fresh.maintenancePin;
          save(fresh,owner);
          pinAttempts = [];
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
          if (temporary && input === maintenanceCode) {
            maintenanceCode = '';
          } else {
            const record = data.maintenancePin;
            if (!record || typeof input !== 'string' || !/^\d{6,12}$/.test(input))
              return fail(403,'Mã sai hoặc đã hết hạn.');
            pinAttempts = pinAttempts.filter(t=>Date.now()-t < 900000);
            if (pinAttempts.length >= 5) return fail(429,'Thử lại sau 15 phút hoặc tạo mã một lần trên PC.');
            pinAttempts.push(Date.now());
            const key = await derivePin(input,record.salt);
            if (!paired(req) || saved.maintenancePin !== record ||
                !timingSafeEqual(key,Buffer.from(record.digest,'hex'))) return fail(403,'PIN không đúng.');
            pinAttempts = [];
          }
          manager.permit(owner);
          return res.json({ok:true});
        }
        try {
          if (options.update && (command==='check-update' || command==='apply-update')) {
            if (command==='check-update') return res.json(await options.update());
            const {unlocked,active}=await manager.request('jobs',{},owner,local);
            if (!paired(req) && !local) return fail(401,'Cần ghép đôi lại.');
            if (!unlocked) return fail(403,'Mở quyền bảo trì trước khi cập nhật TV PC.');
            if (active) return fail(409,'Chờ bảo trì phần mềm hoàn tất.');
            const target=req.body?.target;
            if (typeof target!=='string'||!/^[a-f0-9]{7,40}$/.test(target)) return fail(400,'Hãy kiểm tra lại phiên bản.');
            return res.json(await options.update(target));
          }
          if (command==='startup' && options.setStartup) {
            const {unlocked}=await manager.request('jobs',{},owner,local);
            if (!unlocked) return fail(403,'Cần mã bảo trì để đổi chế độ khởi động.');
            if (!['off','remote','tv'].includes(req.body?.mode)) return fail(400,'Chế độ không hợp lệ.');
            return res.json({mode:await options.setStartup(req.body.mode)});
          }
          if ((command==='preferences' || command==='save-preferences') && options.preferences) {
            const result = await options.preferences(command==='preferences' ? undefined : req.body);
            return res.json(result);
          }
          const result = command==='metrics' ? await metrics() :
            command==='inventory' ? await inventory() :
            command==='events' ? await events() :
            await manager.request(command,req.body,owner,local);
          if (!local && !paired(req)) return fail(401,'Cần ghép đôi lại.');
          if (command==='jobs') return res.json({...result,hasPin:!!saved.maintenancePin,editUntil:settingsSessions.get(owner)||0,editRemaining:Math.max(0,(settingsSessions.get(owner)||0)-Date.now()),canEdit:canEdit(owner)});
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
          if (!canEdit(owner) || (!local && !paired(req))) return fail(403,'Phiên đã hết hạn.');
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
        if (!canEdit(owner) || saved.tasks.some(t=>!data.tasks.includes(t))) return fail(409,'Tải lại danh sách tác vụ.');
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
        if (!local && !paired(req)) return fail(401, 'Cần ghép đôi lại.');
        if (action === '/list') {
          const status = [os.hostname(), options.status(),
            'RAM trống ' + (os.freemem() / 2**30).toFixed(1) + ' GB',
            'TV PC chạy ' + Math.floor(process.uptime() / 60) + ' phút'].join(' · ');
          return res.json({ local, canEdit:canEdit(owner), tasks, status, history, count: data.devices.filter(d => d.expires > Date.now()).length });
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
    taskOptions:()=>saved.tasks.filter(t=>t.file).map(t=>({id:t.id,name:taskName(t)})),
    taskFile:(id:string)=>saved.tasks.find(t=>t.id===id)?.file
  });
}
