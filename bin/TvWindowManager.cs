using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;

public class TvWindowManager {
  public static int DetectedProcessCount = 0;
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr OpenWindowStation(string lpszWinSta, bool fInherit, uint dwDesiredAccess);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetProcessWindowStation(IntPtr hWinSta);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr OpenDesktop(string lpszDesktop, uint dwFlags, bool fInherit, uint dwDesiredAccess);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetThreadDesktop(IntPtr hDesktop);

  [DllImport("user32.dll")]
  public static extern bool EnumDesktopWindows(IntPtr hDesktop, EnumWindowsProc lpfn, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  [DllImport("user32.dll")]
  public static extern bool BringWindowToTop(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

  [DllImport("kernel32.dll")]
  public static extern uint GetCurrentThreadId();

  public static IntPtr AttachToDefaultDesktop() {
    try {
      IntPtr hWinSta = OpenWindowStation("WinSta0", false, 0x037F);
      if (hWinSta != IntPtr.Zero) SetProcessWindowStation(hWinSta);
      IntPtr hDesk = OpenDesktop("Default", 0, false, 0x01FF);
      if (hDesk == IntPtr.Zero) {
        hDesk = OpenDesktop("Default", 0, false, 0x0040 | 0x0001);
      }
      if (hDesk != IntPtr.Zero) {
        SetThreadDesktop(hDesk);
      }
      return hDesk;
    } catch {
      return IntPtr.Zero;
    }
  }

  // Tự động tìm và chọn đúng Tab "YouTube TV" nếu người dùng đang mở trong trình duyệt có nhiều tab
  public static void FocusExactTab(IntPtr hWnd) {
    try {
      AutomationElement windowElem = AutomationElement.FromHandle(hWnd);
      if (windowElem == null) return;

      Condition tabItemCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem);
      AutomationElementCollection tabs = windowElem.FindAll(TreeScope.Descendants, tabItemCond);
      if (tabs != null && tabs.Count > 0) {
        foreach (AutomationElement tab in tabs) {
          string name = tab.Current.Name ?? "";
          if (name.IndexOf("YouTube TV", StringComparison.OrdinalIgnoreCase) >= 0 ||
              name.IndexOf("Trải Nghiệm TV Leanback", StringComparison.OrdinalIgnoreCase) >= 0) {
            object patternObj;
            if (tab.TryGetCurrentPattern(SelectionItemPattern.Pattern, out patternObj)) {
              ((SelectionItemPattern)patternObj).Select();
              return;
            }
            if (tab.TryGetCurrentPattern(InvokePattern.Pattern, out patternObj)) {
              ((InvokePattern)patternObj).Invoke();
              return;
            }
          }
        }
      }
    } catch {}
  }

  public static List<IntPtr> FindTargetWindows() {
    IntPtr hDesk = AttachToDefaultDesktop();
    List<IntPtr> list = new List<IntPtr>();

    // 1. Quét tìm PID của trình duyệt chạy với profile riêng YouTubeTV_Profile
    HashSet<uint> profilePids = new HashSet<uint>();
    try {
      using (var searcher = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'chrome.exe' OR Name = 'msedge.exe'")) {
        foreach (ManagementObject obj in searcher.Get()) {
          object cmdObj = obj["CommandLine"];
          if (cmdObj != null) {
            string cmdLine = cmdObj.ToString();
            if (cmdLine.IndexOf("YouTubeTV_Profile", StringComparison.OrdinalIgnoreCase) >= 0) {
              profilePids.Add(Convert.ToUInt32(obj["ProcessId"]));
            }
          }
        }
      }
    } catch {}
    DetectedProcessCount = profilePids.Count;

    try {
      EnumWindowsProc checkWindow = (hWnd, lParam) => {
        try {
          StringBuilder sbCls = new StringBuilder(256);
          GetClassName(hWnd, sbCls, 256);
          string cls = sbCls.ToString();

          // CHỈ bắt cửa sổ trình duyệt thực sự (Chrome_WidgetWin_1).
          // Tuyệt đối bỏ qua các cửa sổ ngầm của Chrome như Default IME, MSCTFIME UI, GDI+ Window, Chrome_WidgetWin_0 (nguyên nhân gây đen màn hình).
          if (cls != "Chrome_WidgetWin_1") {
            return true;
          }

          if (!IsWindowVisible(hWnd) && !IsIconic(hWnd)) {
            return true;
          }

          StringBuilder sbTitle = new StringBuilder(512);
          GetWindowText(hWnd, sbTitle, 512);
          string title = sbTitle.ToString();

          if (string.IsNullOrEmpty(title)) return true;

          if (title.Equals("Default IME", StringComparison.OrdinalIgnoreCase) ||
              title.Equals("MSCTFIME UI", StringComparison.OrdinalIgnoreCase) ||
              title.IndexOf("GDI+ Window", StringComparison.OrdinalIgnoreCase) >= 0 ||
              title.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0 || 
              title.IndexOf("Visual Studio", StringComparison.OrdinalIgnoreCase) >= 0 ||
              title.IndexOf("Command Prompt", StringComparison.OrdinalIgnoreCase) >= 0 ||
              title.IndexOf("PowerShell", StringComparison.OrdinalIgnoreCase) >= 0) {
            return true;
          }

          uint winPid;
          GetWindowThreadProcessId(hWnd, out winPid);

          bool matchPid = profilePids.Count > 0 && profilePids.Contains(winPid);
          bool matchTitle = title.IndexOf("YouTube TV trên máy tính Windows", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            title.IndexOf("Trải Nghiệm TV Leanback PC", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            (title.IndexOf("YouTube TV", StringComparison.OrdinalIgnoreCase) >= 0 && 
                             title.IndexOf("Google Chrome", StringComparison.OrdinalIgnoreCase) < 0 && 
                             title.IndexOf("Edge", StringComparison.OrdinalIgnoreCase) < 0);
          bool match = matchPid || matchTitle;

          if (match && !list.Contains(hWnd)) {
            list.Add(hWnd);
          }
        } catch {}
        return true;
      };

      if (hDesk != IntPtr.Zero) {
        EnumDesktopWindows(hDesk, checkWindow, IntPtr.Zero);
      }
      EnumWindows(checkWindow, IntPtr.Zero);
    } catch {}

    // Quét bổ sung qua Process.GetProcesses()
    try {
      foreach (var proc in Process.GetProcesses()) {
        try {
          string pName = proc.ProcessName.ToLower();
          if (pName == "chrome" || pName == "msedge") {
            IntPtr h = proc.MainWindowHandle;
            if (h != IntPtr.Zero && !list.Contains(h)) {
              StringBuilder sbCls = new StringBuilder(256);
              GetClassName(h, sbCls, 256);
              if (sbCls.ToString() != "Chrome_WidgetWin_1") continue;

              uint pId = (uint)proc.Id;
              bool matchPid = profilePids.Count > 0 && profilePids.Contains(pId);
              StringBuilder sb = new StringBuilder(512);
              GetWindowText(h, sb, 512);
              string title = sb.ToString();
              bool matchTitle = title.IndexOf("YouTube TV trên máy tính Windows", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                title.IndexOf("Trải Nghiệm TV Leanback PC", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                (title.IndexOf("YouTube TV", StringComparison.OrdinalIgnoreCase) >= 0 && 
                                 title.IndexOf("Google Chrome", StringComparison.OrdinalIgnoreCase) < 0 && 
                                 title.IndexOf("Edge", StringComparison.OrdinalIgnoreCase) < 0);
              bool match = matchPid || matchTitle;
              if (match) {
                list.Add(h);
              }
            }
          }
        } catch {}
      }
    } catch {}

    return list;
  }

  public static void Minimize(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return;
    SetWindowPos(hWnd, new IntPtr(-2), 0, 0, 0, 0, 0x0003); // HWND_NOTOPMOST, SWP_NOSIZE | SWP_NOMOVE
    ShowWindow(hWnd, 6); // 6 = SW_MINIMIZE
  }

  public static void BringToFront(IntPtr hWnd, int x, int y, int w, int h) {
    if (hWnd == IntPtr.Zero) return;

    // 1. Chỉ gọi SW_RESTORE (9) khi cửa sổ thực sự đang bị thu nhỏ (IsIconic) dưới Taskbar.
    // Tránh gọi SW_RESTORE lên cửa sổ đang mở sẵn vì sẽ phá vỡ chế độ --start-fullscreen và gây đen màn hình.
    if (IsIconic(hWnd)) {
      ShowWindow(hWnd, 9); // SW_RESTORE
    } else {
      ShowWindow(hWnd, 5); // SW_SHOW
    }

    // 2. Chuyển sang đúng tab YouTube TV nếu người dùng mở trong cửa sổ đa tab
    FocusExactTab(hWnd);

    // 3. Đưa cửa sổ lên đỉnh Z-Order (HWND_TOPMOST = -1) với SWP_SHOWWINDOW (0x0040), không dùng SWP_FRAMECHANGED (0x0020)
    SetWindowPos(hWnd, new IntPtr(-1), x, y, w, h, 0x0040);

    // 4. Đồng bộ tiêu điểm bàn phím & chuột bằng AttachThreadInput (không dùng phím Alt giả lập)
    try {
      IntPtr fg = GetForegroundWindow();
      if (fg != IntPtr.Zero && fg != hWnd) {
        uint dummyPid;
        uint fgThread = GetWindowThreadProcessId(fg, out dummyPid);
        uint curThread = GetCurrentThreadId();
        if (fgThread != 0 && fgThread != curThread) {
          AttachThreadInput(curThread, fgThread, true);
          SetForegroundWindow(hWnd);
          BringWindowToTop(hWnd);
          AttachThreadInput(curThread, fgThread, false);
        }
      }
      SetForegroundWindow(hWnd);
      BringWindowToTop(hWnd);
    } catch {}

    // 5. Kích hoạt trực tiếp cửa sổ mà KHÔNG tạo hiệu ứng Alt-Tab (fAltTab = false)
    try {
      SwitchToThisWindow(hWnd, false);
    } catch {}

    // 6. Chuyển từ HWND_TOPMOST (-1) về HWND_NOTOPMOST (-2) sau khi đã chiếm đỉnh Z-Order
    // Giúp cửa sổ vẫn đè lên trên mọi ứng dụng khác nhưng không làm kẹt DirectComposition/DWM (tránh lỗi full đen màn hình)
    try {
      SetWindowPos(hWnd, new IntPtr(-2), x, y, w, h, 0x0040 | 0x0001 | 0x0002);
    } catch {}
  }

  [DllImport("kernel32.dll")]
  static extern bool ProcessIdToSessionId(uint pid,out uint session);
  [DllImport("user32.dll")]
  static extern IntPtr GetDlgItem(IntPtr dialog,int id);
  [DllImport("user32.dll",SetLastError=true)]
  static extern bool PostMessage(IntPtr h, uint message, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")]
  static extern IntPtr GetWindow(IntPtr h, uint relation);
  [DllImport("user32.dll")]
  static extern bool IsWindowEnabled(IntPtr h);

  // Never accept an executable name, a PID or a command line from a remote.
  static readonly HashSet<string> CameraApps=new HashSet<string>(StringComparer.OrdinalIgnoreCase){
    "Imou_en","Imou","ImouLife","ImouClient","EZVIZ","Yoosee","SmartPSS","SmartPSSPlus"
  };
  static readonly HashSet<string> MediaApps=new HashSet<string>(StringComparer.OrdinalIgnoreCase){
    "vlc","mpv","PotPlayerMini64","PotPlayerMini","notepad","mspaint"
  };
  [DllImport("advapi32.dll")]
  static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);
  static bool SameUser(Process p){
    IntPtr token;
    if(!OpenProcessToken(p.Handle,8,out token))return false;
    try{
      using(var owner=new System.Security.Principal.WindowsIdentity(token))
      using(var current=System.Security.Principal.WindowsIdentity.GetCurrent())
        return current.User.Equals(owner.User);
    }finally{CloseHandle(token);}
  }
  static void ApplicationProcesses(HashSet<string> targets){
    var rows=new List<object>();
    int session=Process.GetCurrentProcess().SessionId,ended=0;
    var stopped=new List<Process>();
    foreach(var p in Process.GetProcesses()){
      try{
        string app=p.ProcessName;
        bool camera=CameraApps.Contains(app);
        if((!camera && !MediaApps.Contains(app)) || p.SessionId!=session || !SameUser(p) || p.HasExited)continue;
        string path=p.MainModule.FileName;
        if(!String.Equals(System.IO.Path.GetFileName(path),app+".exe",StringComparison.OrdinalIgnoreCase))continue;
        string identity="app|"+path+"|"+session+"|"+p.Id+"|"+p.StartTime.ToUniversalTime().Ticks;
        string key;
        using(var hash=System.Security.Cryptography.SHA256.Create())
          key=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(identity))).Replace("-","");
        if(targets==null)rows.Add(new {app,key,pid=p.Id,camera});
        else if(targets.Remove(key) && !p.HasExited){
          p.Kill();
          stopped.Add(p);
        }
      }catch{}finally{if(!stopped.Contains(p))p.Dispose();}
    }
    var time=Stopwatch.StartNew();
    foreach(var p in stopped){
      try{if(p.WaitForExit(Math.Max(0,2000-(int)time.ElapsedMilliseconds)))ended++;}
      catch{}finally{p.Dispose();}
    }
    Console.OutputEncoding=new UTF8Encoding(false);
    Console.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new {rows,ended}));
  }

  // Allow only application crash dialogs alongside normal windows. Re-enumerate before posting WM_CLOSE so
  // changed windows, recycled PIDs and receiver windows are skipped.
  static void DesktopWindows(List<IntPtr> receivers, string expected) {
    var rows = new List<object>();
    bool sent = false, denied = false;
    int session = Process.GetCurrentProcess().SessionId;
    var errors = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    var handles = new List<IntPtr>();
    EnumWindows((h, unused)=>{handles.Add(h);return true;},IntPtr.Zero);
    // Inspect dialogs first, even if the main window precedes them in Z order.
    foreach(var h in handles){
      if(!IsWindowVisible(h))continue;
      var name=new StringBuilder(256);
      GetClassName(h,name,name.Capacity);
      if(name.ToString()!="#32770")continue;
      var text=new StringBuilder(1024);
      GetWindowText(h,text,text.Capacity);
      var match=System.Text.RegularExpressions.Regex.Match(text.ToString(),
        @"^([^\\/:*?""<>|]+)\.exe - (Application Error|Lỗi ứng dụng)$",System.Text.RegularExpressions.RegexOptions.IgnoreCase);
      if(!match.Success)continue;
      string app=match.Groups[1].Value;
      errors.Add(app);
      uint pid;
      uint thread=GetWindowThreadProcessId(h,out pid);
      string key=null;
      // Windows can expose the dialog but restrict access to its host process.
      // Bind to the dialog and its OK control on this desktop, without opening the process.
      uint sid,buttonPid;
      // Some single-button Windows message boxes use IDCANCEL for OK.
      int control=GetDlgItem(h,1)!=IntPtr.Zero?1:2;
      IntPtr ok=GetDlgItem(h,control);
      var buttonClass=new StringBuilder(64);
      if(thread!=0 && pid!=0 && ProcessIdToSessionId(pid,out sid) && sid==session &&
         IsWindowEnabled(h) && !receivers.Contains(h) &&
         ((ok==IntPtr.Zero && CameraApps.Contains(app)) || (ok!=IntPtr.Zero &&
         IsWindowVisible(ok) && IsWindowEnabled(ok) &&
         GetWindowThreadProcessId(ok,out buttonPid)==thread && buttonPid==pid &&
         GetClassName(ok,buttonClass,buttonClass.Capacity)>0 && buttonClass.ToString()=="Button"))){
        string identity="error|"+h.ToInt64()+"|"+pid+"|"+thread+"|"+ok.ToInt64()+"|"+sid+"|"+text;
        using(var digest=System.Security.Cryptography.SHA256.Create())
          key=BitConverter.ToString(digest.ComputeHash(Encoding.UTF8.GetBytes(identity))).Replace("-","");
      }
      if(expected==null)rows.Add(new {key,app,title=text.ToString(),dialog=true,minimized=false});
      else if(key!=null && expected==key){
        uint now;
        var current=new StringBuilder(1024);
        GetWindowText(h,current,current.Capacity);
        if(GetWindowThreadProcessId(h,out now)==thread && now==pid && current.ToString()==text.ToString()
           && GetDlgItem(h,control)==ok && IsWindowEnabled(h) && IsWindowVisible(h)){
          sent=PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero);
          denied=!sent && Marshal.GetLastWin32Error()==5;
        }
        break;
      }
    }
    if(!sent && !denied)EnumWindows((h, unused) => {
      try {
        if (!IsWindowVisible(h) || !IsWindowEnabled(h) || receivers.Contains(h) ||
            GetWindow(h, 4) != IntPtr.Zero) return true;
        var caption = new StringBuilder(1024);
        var cls = new StringBuilder(256);
        if (GetWindowText(h,caption,caption.Capacity)==0 || GetClassName(h,cls,cls.Capacity)==0) return true;
        string title=caption.ToString(), kind=cls.ToString();
        if (String.IsNullOrWhiteSpace(title) || title.IndexOf("TV PC",StringComparison.OrdinalIgnoreCase)>=0 ||
            title.IndexOf("YouTube TV",StringComparison.OrdinalIgnoreCase)>=0 ||
            kind=="#32770" || kind=="ConsoleWindowClass" || kind=="Progman" || kind=="WorkerW") return true;
        uint pid;
        GetWindowThreadProcessId(h,out pid);
        using (var p=Process.GetProcessById((int)pid)) {
          if (p.SessionId!=session || p.HasExited) return true;
          string app=p.ProcessName;
          if(errors.Contains(app))return true;
          switch (app.ToLowerInvariant()) {
            case "explorer": if (kind!="CabinetWClass") return true; break;
            case "taskmgr": case "securityhealthsystray": case "sechealthui": case "winlogon":
            case "shellexperiencehost": case "startmenuexperiencehost": case "searchhost":
            case "systemsettings": case "windowsterminal": case "youtubetv": return true;
          }
          string identity=h.ToInt64()+"|"+pid+"|"+p.StartTime.ToUniversalTime().Ticks+"|"+kind+"|"+title;
          string key;
          using(var digest=System.Security.Cryptography.SHA256.Create())
            key=BitConverter.ToString(digest.ComputeHash(Encoding.UTF8.GetBytes(identity))).Replace("-","");
          if(expected==null) rows.Add(new { key, app, title, minimized=IsIconic(h) });
          else if(key==expected) {
            uint now;
            GetWindowThreadProcessId(h,out now);
            sent=now==pid && !p.HasExited && PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero);
            return false;
          }
        }
      } catch {}
      return true;
    }, IntPtr.Zero);
    Console.OutputEncoding=new UTF8Encoding(false);
    Console.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new { rows, sent, denied }));
  }

  public static void Main(string[] args) {
    string cmd = args.Length > 0 ? args[0].ToLower() : "status";
    if(cmd=="app-list"){ApplicationProcesses(null);return;}
    if(cmd=="end-app"){
      if(args.Length<2 || args.Length>33)return;
      var targets=new HashSet<string>();
      for(int i=1;i<args.Length;i++){
        if(!System.Text.RegularExpressions.Regex.IsMatch(args[i],"^[A-F0-9]{64}$"))return;
        targets.Add(args[i]);
      }
      ApplicationProcesses(targets);
      return;
    }
    var hwnds = FindTargetWindows();
    if (cmd=="windows" || (cmd=="close-window" && args.Length==2)) {
      DesktopWindows(hwnds,cmd=="windows"?null:args[1]);
      return;
    }

    if (cmd == "minimize" || cmd == "hide") {
      foreach (var hwndItem in hwnds) {
        Minimize(hwndItem);
      }
      Console.WriteLine("MINIMIZED:" + hwnds.Count);
    } else if (cmd == "restore" || cmd == "show" || cmd == "topmost") {
      int posX = args.Length > 1 ? int.Parse(args[1]) : 0;
      int posY = args.Length > 2 ? int.Parse(args[2]) : 0;
      int width = args.Length > 3 ? int.Parse(args[3]) : 1920;
      int height = args.Length > 4 ? int.Parse(args[4]) : 1080;
      foreach (var hwndItem in hwnds) {
        BringToFront(hwndItem, posX, posY, width, height);
      }
      Console.WriteLine("RESTORED:" + hwnds.Count);
    } else if (cmd == "dump") {
      IntPtr hDesk = AttachToDefaultDesktop();
      EnumWindowsProc dumpProc = (hWnd, lParam) => {
        StringBuilder sbCls = new StringBuilder(256);
        GetClassName(hWnd, sbCls, 256);
        StringBuilder sbTitle = new StringBuilder(512);
        GetWindowText(hWnd, sbTitle, 512);
        string t = sbTitle.ToString();
        if (!string.IsNullOrEmpty(t)) {
          Console.WriteLine(sbCls.ToString() + " | " + t);
        }
        return true;
      };
      if (hDesk != IntPtr.Zero) EnumDesktopWindows(hDesk, dumpProc, IntPtr.Zero);
      EnumWindows(dumpProc, IntPtr.Zero);
    } else {
      Console.WriteLine("FOUND:" + hwnds.Count);
      Console.WriteLine("PROCS:" + DetectedProcessCount);
      foreach (var hwndItem in hwnds) {
        StringBuilder sbTitle = new StringBuilder(256);
        GetWindowText(hwndItem, sbTitle, 256);
        Console.WriteLine("HWND: " + hwndItem + " | " + sbTitle);
      }
    }
  }
}
