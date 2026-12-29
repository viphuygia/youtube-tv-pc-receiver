import {cached,powershell} from './monitor.ts';
import {randomUUID} from 'node:crypto';

// The script is constant. Only the server supplies device IDs from recent Windows results.
const script=String.raw`
$ErrorActionPreference='Stop'
$fx=[Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()
$md="$env:windir\System32\WinMetadata"
$refs=@("$fx\System.Runtime.dll","$fx\System.Runtime.InteropServices.WindowsRuntime.dll","$fx\System.Collections.dll","$md\Windows.Foundation.winmd","$md\Windows.Devices.winmd","$md\Windows.Networking.winmd","System.Core.dll")
$source=@'
using System;
using System.Collections.Generic;
using System.Threading;
using Windows.Devices.Bluetooth;
using Windows.Devices.Enumeration;
using Windows.Devices.Radios;
using Windows.Networking.Connectivity;

public static class Wireless {
  static T Wait<T>(Windows.Foundation.IAsyncOperation<T> op){
    while(op.Status==Windows.Foundation.AsyncStatus.Started)Thread.Sleep(40);
    return op.GetResults();
  }
  static string[] props={"System.Devices.Aep.IsConnected"};
  static DeviceInformationKind kind=DeviceInformationKind.AssociationEndpoint;
  public static object Wifi(){
    var rows=new List<object>();
    foreach(var p in NetworkInformation.GetConnectionProfiles()){
      if(!p.IsWlanConnectionProfile || p.GetNetworkConnectivityLevel()==NetworkConnectivityLevel.None)continue;


      rows.Add(new {bars=p.GetSignalBars()});
    }
    return rows;
  }
  static object Row(DeviceInformation d){
    object value;
    bool connected=d.Properties.TryGetValue(props[0],out value) && true.Equals(value);
    return new {id=d.Id,name=d.Name,paired=d.Pairing.IsPaired,connected,canPair=d.Pairing.CanPair};
  }
  public static object List(bool scan){
    var adapter=Wait(BluetoothAdapter.GetDefaultAsync());
    if(adapter==null)return new {state="Missing"};
    var radio=Wait(adapter.GetRadioAsync());
    string state=radio==null?"Unknown":radio.State.ToString();
    var items=new Dictionary<string,DeviceInformation>();
    var queries=new List<string>();
    if(adapter.IsClassicSupported)queries.Add(BluetoothDevice.GetDeviceSelectorFromPairingState(!scan));
    if(adapter.IsLowEnergySupported)queries.Add(BluetoothLEDevice.GetDeviceSelectorFromPairingState(!scan));
    if(!scan){
      foreach(string query in queries)
        foreach(var d in Wait(DeviceInformation.FindAllAsync(query,props,kind)))items[d.Id]=d;
    }else if(state!="Off" && state!="Disabled"){
      var watchers=new List<DeviceWatcher>();
      try{
        foreach(string query in queries){
          var w=DeviceInformation.CreateWatcher(query,props,kind);
          w.Added+=(sender,d)=>{lock(items)items[d.Id]=d;};
          w.Removed+=(sender,u)=>{lock(items)items.Remove(u.Id);};
          w.Updated+=(sender,u)=>{lock(items){DeviceInformation d;if(items.TryGetValue(u.Id,out d))d.Update(u);}};
          w.Start();
          watchers.Add(w);
        }
        Thread.Sleep(10500);
      }finally{
        foreach(var w in watchers)if(w.Status==DeviceWatcherStatus.Started || w.Status==DeviceWatcherStatus.EnumerationCompleted)w.Stop();
      }
    }
    var rows=new List<object>();
    lock(items)foreach(var d in items.Values)if(d.Pairing.IsPaired!=scan)rows.Add(Row(d));
    return new {state,rows};
  }
  public static string Change(string id,bool pair){
    var d=Wait(DeviceInformation.CreateFromIdAsync(id,props,kind));
    if(d==null)return "NotFound";
    if(pair)return Wait(d.Pairing.PairAsync()).Status.ToString();
    return Wait(d.Pairing.UnpairAsync()).Status.ToString();
  }
}
'@
$params=New-Object System.CodeDom.Compiler.CompilerParameters
$params.GenerateInMemory=$true
$params.ReferencedAssemblies.AddRange([string[]]$refs)
$cs=New-Object Microsoft.CSharp.CSharpCodeProvider
$result=$cs.CompileAssemblyFromSource($params,$source)
if($result.Errors.HasErrors){throw ($result.Errors | Out-String)}
$type=$result.CompiledAssembly.GetType('Wireless')
switch($env:TVPC_RADIO){
  'wifi' {
    $rows=@($type::Wifi())
    $percent=$null
    if($rows.Count -eq 1){
      $lines=@(& "$env:windir\System32\netsh.exe" wlan show interfaces | Select-String ':\s*(\d{1,3})\s*%\s*$')
      if($lines.Count -eq 1){$percent=[int]$lines[0].Matches[0].Groups[1].Value}
    }
    @{rows=$rows;percent=$percent}|ConvertTo-Json -Compress -Depth 5
  }
  'list' { $type::List($false)|ConvertTo-Json -Compress -Depth 5 }
  'scan' { $type::List($true)|ConvertTo-Json -Compress -Depth 5 }
  'pair' { $type::Change($env:TVPC_ENDPOINT,$true)|ConvertTo-Json }
  'forget' { $type::Change($env:TVPC_ENDPOINT,$false)|ConvertTo-Json }
}
`;
export function windowsRadio(action:Action,id=''){
  if(action==='settings')return powershell("Start-Process 'ms-settings:bluetooth'; 'true'");
  return powershell(script,action==='pair'?95000:35000,{TVPC_RADIO:action,TVPC_ENDPOINT:id});
}
type Action='list'|'scan'|'pair'|'forget'|'settings'|'wifi';
type Choice={id:string;action:'pair'|'forget'};
export function wireless(run=windowsRadio){
  const sets=new Map<symbol,{until:number;keys:Map<string,Choice>}>();
  let busy=false;
  const signal=cached(8000,async()=>{
    const data=await run('wifi');
    return {rows:data.rows.map((row:any)=>({bars:row.bars})),percent:data.percent};
  });
  return async(session:symbol,body:any,authorized:()=>boolean)=>{
    const {action,key}=body;
    if(!['list','scan','pair','forget','wifi','settings'].includes(action)||
      Object.keys(body).some(k=>k!=='action' && k!=='key'))throw Error('Lệnh không hợp lệ.');
    if(action==='wifi')return signal();
    if(!authorized())throw Error('Cần HTTPS và quyền cài đặt.');
    if(busy)throw Error('Bluetooth đang bận. Thử lại sau.');
    busy=true;
    try{
      if(action==='settings'){await run('settings');return {status:'Opened'};}
      if(action==='pair'||action==='forget'){
        const set=sets.get(session);
        const choice=set?.keys.get(key);
        if(!set||set.until<=Date.now()||!choice||choice.action!==action)throw Error('Hãy tải lại danh sách thiết bị.');
        sets.delete(session);
        return {outcome:await run(action,choice.id)};
      }
      const data=await run(action);
      if(!authorized())throw Error('Phiên đã hết hạn.');
      for(const [owner,set] of sets)if(set.until<=Date.now())sets.delete(owner);
      const keys=new Map<string,Choice>();
      const rows=[];
      for(const d of (data.rows||[]).slice(0,128)){
        if(!d.id||d.paired!==(action==='list'))continue;
        const key=randomUUID();
        if(d.paired||d.canPair)keys.set(key,{id:d.id,action:d.paired?'forget':'pair'});
        rows.push({name:String(d.name||'Thiết bị Bluetooth').slice(0,100),suffix:d.id.slice(-5),
          key:keys.has(key)?key:null,connected:!!d.connected});
      }
      sets.set(session,{until:Date.now()+120000,keys});
      return {state:data.state,rows};
    }finally{busy=false;}
  };
}
