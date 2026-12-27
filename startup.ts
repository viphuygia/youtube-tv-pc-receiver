import fs from 'node:fs';
import path from 'node:path';
import { powershell } from './monitor.ts';

export type StartupMode = 'off' | 'remote' | 'tv';
type Registry = (expected?: string, command?: string) => Promise<string>;

// Match the per-user entry created by installer.iss. Never accept a path from the client.
const registry: Registry = async (expected, command) => {
  const result = await powershell(String.raw`
$ErrorActionPreference='Stop'
$key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Run', $env:TVPC_WRITE -eq 'yes')
$name='YouTubeTVReceiver'
try {
  if ($env:TVPC_WRITE -eq 'yes') {
    if (!$key) { $key=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Microsoft\Windows\CurrentVersion\Run') }
    if ([string]$key.GetValue($name,'') -ne [string]$env:TVPC_PREVIOUS) { throw 'Entry changed' }
    if ($env:TVPC_TARGET) { $key.SetValue($name,$env:TVPC_TARGET,[Microsoft.Win32.RegistryValueKind]::String) }
    else { $key.DeleteValue($name,$false) }
  }
  $value=if ($key) { [string]$key.GetValue($name,'') } else { '' }
  [pscustomobject]@{value=$value} | ConvertTo-Json -Compress
} finally { if ($key) { $key.Close() } }
`, 10000, { TVPC_WRITE: command === undefined ? 'no' : 'yes',
    TVPC_PREVIOUS: expected || '', TVPC_TARGET: command || '' });
  return result.value || '';
};

export function startup(directory: string, access: Registry = registry) {
  const launcher = path.join(directory, 'YouTubeTV.exe');
  const commands = {off:'', remote:'"'+launcher+'" --remote-only', tv:'"'+launcher+'"'};
  const identify = (value:string) => {
    if (value.toLowerCase() === launcher.toLowerCase()) return 'tv';
    return (Object.keys(commands) as StartupMode[]).find(k =>
      commands[k].toLowerCase() === value.toLowerCase()) || 'other';
  };
  async function read() {
    if (process.platform !== 'win32' || !fs.existsSync(launcher)) return 'unavailable';
    try { return identify(await access()); } catch { return 'unavailable'; }
  }
  async function change(mode: StartupMode) {
    if (!Object.hasOwn(commands, mode) || typeof mode !== 'string') throw Error('Chế độ không hợp lệ.');
    if (process.platform !== 'win32' || !fs.existsSync(launcher)) throw Error('Không tìm thấy YouTubeTV.exe trên Windows.');
    const previous = await access();
    if (identify(previous)==='other') throw Error('Một bản TV PC khác đang khởi động cùng Windows. Hãy kiểm tra trên PC.');
    if (identify(previous)===mode) return mode;
    if (commands[mode].length>260) throw Error('Đường dẫn quá dài. Chuyển TV PC vào thư mục ngắn hơn.');
    const saved = await access(previous, commands[mode]);
    if (identify(saved)!==mode) throw Error('Windows chưa lưu chế độ khởi động.');
    return mode;
  }
  return { read, change };
}
