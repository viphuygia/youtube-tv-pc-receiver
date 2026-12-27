import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
export async function powershell(script: string, timeout = 18000, vars = {}) {
  const source = "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)\n" +
    "$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='SilentlyContinue'\n" + script;
  const result = await exec(path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],
    { windowsHide: true, timeout, maxBuffer: 1024 * 1024, env: { ...process.env, ...vars } });
  return JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
}

// One shared measurement per interval, even with multiple phones connected.
export function cached<T>(interval: number, sample: () => Promise<T>) {
  let value: Promise<T> | undefined, deadline = 0, loading = false;
  return () => {
    if (value && (loading || Date.now() < deadline)) return value;
    loading = true;
    value = sample().then(v => { deadline = Date.now() + interval; return v; })
      .finally(() => { loading = false; });
    return value;
  };
}

function ticks() {
  let idle = 0, total = 0;
  for (const {times} of os.cpus()) {
    idle += times.idle;
    total += Object.values(times).reduce((a,b) => a+b, 0);
  }
  return { idle, total };
}
async function nvidia() {
  try {
    const {stdout} = await exec(path.join(system, 'nvidia-smi.exe'), [
      '--query-gpu=name,temperature.gpu,utilization.gpu,utilization.decoder,memory.used,memory.total',
      '--format=csv,noheader,nounits'
    ], {windowsHide:true,timeout:4000});
    return stdout.trim().split(/\r?\n/).map(line => {
      const [name,temp,load,decode,used,total] = line.split(/,\s*/);
      return {name,temp:Number(temp),load:Number(load),decode:Number(decode),used:Number(used),total:Number(total)};
    });
  } catch { return []; }
}

export const metrics = cached(10000, async () => {
  const before = ticks();
  const [gpu, win] = await Promise.all([nvidia(), powershell(String.raw`
$disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'"
$net = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface
$engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine
$load = $engines | Group-Object { $_.Name -replace '^pid_\d+_', '' } | ForEach-Object {
  [pscustomobject]@{name=$_.Name;util=($_.Group | Measure-Object UtilizationPercentage -Sum).Sum}
}
$decode = $load | Where-Object name -match 'VideoDecode'
$sensors = foreach ($space in 'root/LibreHardwareMonitor','root/OpenHardwareMonitor') {
  Get-CimInstance -Namespace $space -ClassName Sensor -Filter "SensorType='Temperature'" |
    Where-Object {$_.Name -match 'CPU Package|CPU Core|Core Max|Tctl|Tdie'} |
    Select-Object Name,Value
}
$cpuSensor = $sensors | Sort-Object Value -Descending | Select-Object -First 1
$running = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Group-Object ProcessName | ForEach-Object {
  [pscustomobject]@{name=$_.Name;count=$_.Count;responding=($_.Group.Responding -notcontains $false)}
}
$procs = Get-Process | Group-Object ProcessName | ForEach-Object {
  [pscustomobject]@{name=$_.Name;bytes=($_.Group | Measure-Object WorkingSet64 -Sum).Sum;count=$_.Count}
} | Sort-Object bytes -Descending | Select-Object -First 8
[pscustomobject]@{
  read=$disk.DiskReadBytesPersec; write=$disk.DiskWriteBytesPersec
  rx=($net | Measure-Object BytesReceivedPersec -Sum).Sum; tx=($net | Measure-Object BytesSentPersec -Sum).Sum
  decode=($decode | Measure-Object util -Maximum).Maximum
  engine=($load | Measure-Object util -Maximum).Maximum;windows=@($running)
  temp=$cpuSensor.Value; sensor=$cpuSensor.Name; processes=@($procs)
} | ConvertTo-Json -Depth 4 -Compress
`).catch(() => ({partial:true}))]);
  const after = ticks();
  const elapsed = after.total-before.total;
  return { ...win, gpu, cpu:elapsed>0 ? Math.max(0,Math.min(100,Math.round(100*(1-(after.idle-before.idle)/elapsed)))) : null,
    total:os.totalmem(),free:os.freemem(), uptime:os.uptime(), at:Date.now() };
});

export const inventory = cached(45000, async () => {
  const win = await powershell(String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[void][System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms')
$cpu=Get-CimInstance Win32_Processor | Select-Object -First 1
$os=Get-CimInstance Win32_OperatingSystem
$computer=Get-CimInstance Win32_ComputerSystem
$physical=Get-PhysicalDisk | ForEach-Object {
  $c=$_ | Get-StorageReliabilityCounter
  [pscustomobject]@{name=$_.FriendlyName;size=$_.Size;health=[string]$_.HealthStatus;temp=$c.Temperature;wear=$c.Wear}
}
$partitions=Get-Partition | Where-Object { $_.DriveLetter -match '[A-Z]' }
$volumes=Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
  $letter=$_.DeviceID.Substring(0,1)
  $partition=$partitions | Where-Object DriveLetter -eq $letter | Select-Object -First 1
  [pscustomobject]@{drive=$_.DeviceID;size=$_.Size;free=$_.FreeSpace;capacity=$partition.Size;fs=$_.FileSystem;physical=[bool]$partition}
}
$screens=[System.Windows.Forms.Screen]::AllScreens | ForEach-Object {
  [pscustomobject]@{name=$_.DeviceName;primary=$_.Primary;x=$_.Bounds.X;y=$_.Bounds.Y;width=$_.Bounds.Width;height=$_.Bounds.Height}
}
$gpus=Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution
$battery=Get-CimInstance Win32_Battery | Select-Object -First 1
$apps=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object { $_.DisplayName -and $_.EstimatedSize -gt 0 -and !$_.SystemComponent } |
  Sort-Object EstimatedSize -Descending | Select-Object -First 10 DisplayName,EstimatedSize
[pscustomobject]@{
 model=$computer.Model;manufacturer=$computer.Manufacturer;system=$os.Caption;build=$os.BuildNumber
 cpu=$cpu.Name;cores=$cpu.NumberOfCores;threads=$cpu.NumberOfLogicalProcessors
 battery=$battery.EstimatedChargeRemaining;gpus=@($gpus);physical=@($physical);volumes=@($volumes);screens=@($screens);apps=@($apps)
} | ConvertTo-Json -Depth 5 -Compress
`, 30000);
  return {...win,host:os.hostname(),at:Date.now()};
});

export const events = cached(30000, () => powershell(String.raw`
$result=foreach($log in 'System','Application') {
  Get-WinEvent -FilterHashtable @{LogName=$log;Level=1,2,3;StartTime=(Get-Date).AddDays(-7)} -MaxEvents 20 |
    ForEach-Object {
      $summary=([string]$_.Message -split '[\r\n]')[0] -replace '([a-zA-Z]:\\Users\\)[^\\]+','$1***' -replace '(?i)(password|token|secret|authorization|key)\s*[:=]\s*\S+','$1=***' -replace 'https?://\S+','[URL]'
      [pscustomobject]@{time=$_.TimeCreated.ToUniversalTime().ToString('o');log=$log;level=$_.Level;id=$_.Id;source=$_.ProviderName;text=$summary.Substring(0,[math]::Min($summary.Length,240))}
    }
}
[pscustomobject]@{events=@($result | Sort-Object time -Descending);at=(Get-Date).ToUniversalTime().ToString('o')} | ConvertTo-Json -Depth 4 -Compress
`));
