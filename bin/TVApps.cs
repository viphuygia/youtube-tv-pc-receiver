using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32;

static partial class TVScreen {
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int mode);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  static readonly string[] CameraNames={"Imou_en","Imou","ImouLife","ImouClient","Yoosee","EZVIZ","SmartPSS","SmartPSSPlus"};
  static readonly string[] PlayerNames={"VLC","mpv","PotPlayerMini","PotPlayerMini64","chrome","msedge","firefox"};
  static bool Supported(string name){return CameraNames.Concat(PlayerNames).Contains(name,StringComparer.OrdinalIgnoreCase);}
  static bool TrustedFile(string file){
    if(!File.Exists(file)||!Supported(Path.GetFileNameWithoutExtension(file))||!file.EndsWith(".exe",StringComparison.OrdinalIgnoreCase))return false;
    for(string p=file;p!=null;p=Path.GetDirectoryName(p))
      if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return false;
    return true;
  }
  static Dictionary<string,string> Catalog(){
    var apps=new Dictionary<string,string>();
    var roots=new[]{Environment.GetEnvironmentVariable("ProgramW6432"),Environment.GetEnvironmentVariable("ProgramFiles"),Environment.GetEnvironmentVariable("ProgramFiles(x86)")};
    var paths=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    foreach(string root in roots.Where(s=>!String.IsNullOrEmpty(s)&&Directory.Exists(s)).Distinct()){
      foreach(string dir in new[]{"Google\\Chrome\\Application","Microsoft\\Edge\\Application","Mozilla Firefox","VideoLAN\\VLC","DAUM\\PotPlayer","mpv"})
        paths.Add(Path.Combine(root,dir));
      foreach(string dir in Directory.GetDirectories(root)){
        var name=Path.GetFileName(dir).ToLowerInvariant();
        if(!new[]{"imou","yoosee","ezviz","smartpss","dahua","cms","potplayer","lechange"}.Any(name.Contains))continue;
        paths.Add(dir);
        try{foreach(string sub in Directory.GetDirectories(dir).Take(50))paths.Add(sub);}catch{}
      }
      foreach(var view in new[]{RegistryView.Registry64,RegistryView.Registry32})
      using(var machine=RegistryKey.OpenBaseKey(RegistryHive.LocalMachine,view))
      using(var all=machine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")){
        if(all==null)continue;
        foreach(var key in all.GetSubKeyNames()){
          try{using(var app=all.OpenSubKey(key)){
            string dir=(app.GetValue("InstallLocation") as string??"").Trim('"');
            if(dir.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase)&&Path.GetFullPath(dir).StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase))paths.Add(Path.GetFullPath(dir));
          }}catch{}
        }
      }
    }
    foreach(string dir in paths){
      try{
        if(!Directory.Exists(dir))continue;
        foreach(string file in Directory.EnumerateFiles(dir,"*.exe").Where(TrustedFile)){
          string id=Path.GetFileNameWithoutExtension(file).ToLowerInvariant();
          if(!apps.ContainsKey(id))apps.Add(id,file);
        }
      }catch{}
    }
    return apps;
  }
  static string AppIcon(string file){
    try{
      using(var icon=Icon.ExtractAssociatedIcon(file))
      using(var bitmap=icon.ToBitmap())
      using(var stream=new MemoryStream()){
        bitmap.Save(stream,System.Drawing.Imaging.ImageFormat.Png);
        return Convert.ToBase64String(stream.ToArray());
      }
    }catch{return "";}
  }
  static Process Running(string file){
    int session=Process.GetCurrentProcess().SessionId;
    var found=new List<Process>();
    foreach(var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(file))){
      try{
        if(p.SessionId==session&&!p.HasExited&&String.Equals(file,p.MainModule.FileName,StringComparison.OrdinalIgnoreCase))found.Add(p);
      }catch{}
    }
    return found.FirstOrDefault(p=>p.MainWindowHandle!=IntPtr.Zero)??found.FirstOrDefault();
  }
  static int AppCommand(string[] args){
    var apps=Catalog();
    if(args.Length==1){
      var rows=new List<object>();
      foreach(var pair in apps){
        var p=Running(pair.Value);
        var name=Path.GetFileNameWithoutExtension(pair.Value);
        rows.Add(new {id=pair.Key,name,camera=CameraNames.Contains(name,StringComparer.OrdinalIgnoreCase),
          icon=AppIcon(pair.Value),running=p!=null,window=p!=null&&p.MainWindowHandle!=IntPtr.Zero});
      }
      Console.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new {rows,screens=Screen.AllScreens.Select((s,i)=>new {number=i+1,primary=s.Primary,width=s.Bounds.Width,height=s.Bounds.Height})}));
      return 0;
    }
    string file;
    if(args.Length!=4||!apps.TryGetValue(args[1],out file))return 2;
    string action=args[2];
    var process=Running(file);
    if(action=="observe"){
      if(process==null){Console.WriteLine("off");return 0;}
      if(!process.WaitForExit(30000)){Console.WriteLine("alive");return 0;}
      // Normal exits and manual termination must stay off.
      uint code=unchecked((uint)process.ExitCode);
      Console.WriteLine(new uint[]{0xC0000005,0xC0000409,0xC0000374,0xC00000FD,0xE0434352,0xC000001D,0xC0000094}.Contains(code)?"crash":"off");
      return 0;
    }
    if(!Unlocked(false))return 3;
    if(action=="open"&&process==null){
      if(!TrustedFile(file))return 2;
      using(var identity=System.Security.Principal.WindowsIdentity.GetCurrent())
        if(new System.Security.Principal.WindowsPrincipal(identity).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator))return 5;
      Process.Start(new ProcessStartInfo(file){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(file)});
      Console.WriteLine("started");return 0;
    }
    if(process==null)return 3;
    var h=process.MainWindowHandle;
    uint pid;
    if(h==IntPtr.Zero||GetWindowThreadProcessId(h,out pid)==0||pid!=process.Id||process.HasExited)return 3;
    if(action=="close"){
      if(!process.CloseMainWindow())return 3;
      Console.WriteLine("closing");return 0;
    }
    if(action=="min")ShowWindowAsync(h,6);
    else if(action=="max")ShowWindowAsync(h,3);
    else if(action=="open"||action=="focus"){ShowWindowAsync(h,9);SetForegroundWindow(h);}
    else if(action=="move"){
      int index;
      var screens=Screen.AllScreens;
      if(!int.TryParse(args[3],out index)||index<1||index>screens.Length)return 2;
      var b=screens[index-1].WorkingArea;
      ShowWindowAsync(h,9);
      System.Threading.Thread.Sleep(180);
      if(process.HasExited||GetWindowThreadProcessId(h,out pid)==0||pid!=process.Id||
        !SetWindowPos(h,IntPtr.Zero,b.Left,b.Top,b.Width,b.Height,0x4040))return 3;
      ShowWindowAsync(h,3);
    }else return 2;
    Console.WriteLine("sent");return 0;
  }
}
