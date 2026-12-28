import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { powershell, cached } from './monitor.ts';

const exec = promisify(execFile);
const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'winget.exe');
type Op = 'install'|'upgrade'|'uninstall'|'patch';
type Item = { name:string; id:string; version:string; available:string };
type Choice = Item & { op:Op };
export function parseTable(output:string): Item[] {
  const lines = output.replace(/\x1B\[[0-9;?]*[a-zA-Z]/g,'').split(/\r?\n/);
  const start = lines.findIndex(s => /^Name\s+Id\s+Version\b/.test(s));
  if (start < 0) return [];
  const header = lines[start];
  const idAt = header.indexOf('Id'), ver = header.indexOf('Version');
  const end = ['Available','Match','Source'].map(s=>header.indexOf(s)).find(n=>n>ver);
  const items: Item[] = [];
  for (const line of lines.slice(start+2)) {
    const id = line.slice(idAt,ver).trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_+-]*(?:\.[A-Za-z0-9_+-]+)+$/.test(id)) continue;
    const version = line.slice(ver,end).trim(), name = line.slice(0,idAt).trim();
    const available = header.includes('Available') ? line.slice(header.indexOf('Available')).trim() : '';
    if (name && version) items.push({ name,id,version,available });
  }
  return items;
}
async function packages(query?:string) {
  try {
    const args = query ? ['search','--query',query,'--count','25'] : ['list'];
    const {stdout} = await exec(winget,[...args,'--source','winget','--output-locale','en-US','--disable-interactivity'],
      {windowsHide:true,timeout:60000,maxBuffer:2**20});
    const items = parseTable(stdout);
    if (!items.length && !query) throw Error();
    return items;
  } catch (e:any) {
    if (query && /No package found/i.test(e.stdout || '')) return [];
    throw Error('Không đọc được WinGet. Kiểm tra App Installer và nguồn winget trên PC.');
  }
}
let installed = cached(90000, () => packages());
const scanScript = String.raw`
$ErrorActionPreference='Stop'
$session=New-Object -ComObject Microsoft.Update.Session
$searcher=$session.CreateUpdateSearcher()
$results=$searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
`;
const scan = () => powershell(scanScript + String.raw`
$items=foreach($update in $results.Updates){
 [pscustomobject]@{id=$update.Identity.UpdateID;name=$update.Title;version=[string]$update.Identity.RevisionNumber;available='';eligible=($update.EulaAccepted -and !$update.InstallationBehavior.CanRequestUserInput);size=$update.MaxDownloadSize}
}
[pscustomobject]@{items=@($items);reboot=(New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired} | ConvertTo-Json -Depth 4 -Compress
`,180000);
let patchList = cached(300000,scan);
export function packageArgs(item:Choice) {
  if (!['install','upgrade','uninstall'].includes(item.op) || !/^[\w][\w+-]*(\.[\w+-]+)+$/.test(item.id))
    throw Error('Gói không hợp lệ.');
  const version = item.op === 'upgrade' ? item.available : item.version;
  if (!/^[a-z0-9][a-z0-9._+~-]*$/i.test(version)) throw Error('Phiên bản này cần xử lý trực tiếp trên PC.');
  return [item.op,'--id',item.id,'--exact','--version',version,'--source','winget','--disable-interactivity'];
}
async function apply(item:Choice) {
  if (item.op !== 'patch') {
    const args = packageArgs(item);
    await exec(winget,args,{windowsHide:true,timeout:1800000,maxBuffer:4*1024*1024});
    installed = cached(90000, () => packages());
    return 'WinGet đã hoàn tất. Tải lại danh sách để kiểm tra.';
  }
  const result = await powershell(scanScript + String.raw`
$u=$results.Updates | Where-Object { $_.Identity.UpdateID -eq $env:TVPC_UPDATE -and $_.Identity.RevisionNumber -eq [int]$env:TVPC_REV }
if(!$u -or !$u.EulaAccepted -or $u.InstallationBehavior.CanRequestUserInput){throw 'Check Windows Update'}
$collection=New-Object -ComObject Microsoft.Update.UpdateColl
[void]$collection.Add($u)
$down=$session.CreateUpdateDownloader()
$down.Updates=$collection
if(!$u.IsDownloaded){[void]$down.Download()}
if(!$u.IsDownloaded){throw 'Download failed'}
$installer=$session.CreateUpdateInstaller()
$installer.Updates=$collection
if($installer.RebootRequiredBeforeInstallation){throw 'Restart pending'}
$result=$installer.Install()
[pscustomobject]@{code=[int]$result.ResultCode;reboot=$result.RebootRequired} | ConvertTo-Json -Compress
`,3600000,{TVPC_UPDATE:item.id,TVPC_REV:item.version});
  patchList=cached(300000,scan);
  if(result.code!==2) throw Error();
  return result.reboot ? 'Đã cài. Hãy khởi động lại khi thuận tiện.' : 'Đã cài bản vá.';
}

type Job = {name:string;op:Op;time:number;state:string};
export function maintenance(run = apply) {
  const choices = new Map<string,{owner:string;until:number;item:Choice}>();
  const permits = new Map<string,number>();
  const jobs:Job[]=[];
  let active=false, searching=false;
  function offer(owner:string,item:Choice) {
    const key=randomUUID();
    choices.set(key,{owner,until:Date.now()+600000,item});
    return key;
  }
  function clear() {choices.clear(); permits.clear();}
  async function request(action:string,body:any,owner:string,local:boolean) {
    for(const [k,v] of choices) if(v.until<Date.now()) choices.delete(k);
    if(choices.size>3000) choices.clear();
    const unlocked = local || (permits.get(owner)||0)>Date.now();
    if(action==='jobs') return {jobs,active,unlocked};
    if(action==='execute') {
      const ticket=choices.get(body?.key);
      if(!ticket || ticket.owner!==owner || !unlocked) throw Error('Hãy mở quyền bảo trì và tải lại danh sách.');
      if(active) throw Error('Đang xử lý một tác vụ khác.');
      if(body?.confirm!==ticket.item.id) throw Error('Cần xác nhận đúng mã gói.');
      choices.delete(body.key);
      const item=ticket.item;
      const job:Job={name:item.name,op:item.op,time:Date.now(),state:'Đang xử lý'};
      jobs.unshift(job); if(jobs.length>20) jobs.pop();
      active=true;
      run(item).then(msg=>{job.state=msg;}).catch((e:any)=>{
        job.state='Chưa xác nhận thành công. Kiểm tra quyền, thỏa thuận và trạng thái trên PC' +
          (typeof e.code==='number' ? ' ('+e.code+')' : '') + '.';
      }).finally(()=>{active=false;});
      return {accepted:true};
    }
    if(action==='patches') {
      const result = await patchList().catch(()=>{throw Error('Không quét được bản vá. Kiểm tra Windows Update trên PC.');});
      return {reboot:result.reboot,items:result.items.map((it:any)=>({...it,
        patch:it.eligible && !result.reboot ? offer(owner,{...it,op:'patch'}) : null}))};
    }
    if(action!=='packages' && action!=='search') throw Error('Thao tác không hỗ trợ.');
    const query = typeof body?.query==='string' ? body.query.trim() : '';
    if(action==='search' && !/^[\p{L}\p{N}][\p{L}\p{N} ._+-]{1,59}$/u.test(query))
      throw Error('Nhập tên ứng dụng từ 2 đến 60 ký tự.');
    if(searching) throw Error('Đang truy vấn WinGet, thử lại sau.');
    let items:Item[];
    try {
      searching=true;
      items=action==='search' ? await packages(query) : await installed();
    } finally {searching=false;}
    return {items:items.map(it=>({...it,
      install:action==='search' ? offer(owner,{...it,op:'install'}) : null,
      upgrade:it.available ? offer(owner,{...it,op:'upgrade'}) : null,
      uninstall:action==='packages' ? offer(owner,{...it,op:'uninstall'}) : null
    }))};
  }
  function lock(owner:string) {
    permits.delete(owner);
    for (const [key,ticket] of choices) if (ticket.owner===owner) choices.delete(key);
  }
  return {request,clear,offer,lock,permit:(owner:string,until=Date.now()+900000)=>permits.set(owner,until)};
}
