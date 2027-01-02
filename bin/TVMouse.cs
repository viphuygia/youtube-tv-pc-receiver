using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Diagnostics;
using System.Linq;
using System.Windows.Automation;

static partial class TVScreen {
  [StructLayout(LayoutKind.Sequential)]
  struct Input {
    public uint type;
    public Payload data;
  }
  [StructLayout(LayoutKind.Explicit)]
  struct Payload {
    [FieldOffset(0)] public MouseData mouse;
    [FieldOffset(0)] public KeyData key;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct KeyData {
    public ushort vk,scan;
    public uint flags,time;
    public UIntPtr extra;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct MouseData {
    public int x,y,data;
    public uint flags,time;
    public UIntPtr extra;
  }
  [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] input,int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  sealed class Ring:Form {
    protected override bool ShowWithoutActivation {get{return true;}}
    protected override CreateParams CreateParams {
      get{var p=base.CreateParams;p.ExStyle|=0x080800A0;return p;}
    }
    protected override void OnPaint(PaintEventArgs e){
      using(var edge=new Pen(Color.Black,6))
      using(var fill=new Pen(Color.Cyan,3)){
        e.Graphics.DrawEllipse(edge,5,5,34,34);
        e.Graphics.DrawEllipse(fill,5,5,34,34);
      }
    }
  }
  static bool ApplyMouse(string line) {
    var parts=line.Split(' ');
    if(parts.Length==3 && parts[0]=="move"){
      int dx,dy;
      if(!int.TryParse(parts[1],out dx)||!int.TryParse(parts[2],out dy)||
          dx< -1600||dx>1600||dy< -1600||dy>1600)return false;
      var pos=Cursor.Position;
      return SetCursorPos(pos.X+dx,pos.Y+dy);
    }
    if(line=="next"){
      var all=Screen.AllScreens.OrderBy(screen=>screen.DeviceName).ToArray();
      var s=all[(Array.FindIndex(all,a=>a.Bounds.Contains(Cursor.Position))+1)%all.Length].Bounds;
      return SetCursorPos(s.X+s.Width/2,s.Y+s.Height/2);
    }
    if(Control.ModifierKeys!=Keys.None || Control.MouseButtons!=MouseButtons.None)return false;
    Input[] events;
    if(line=="up"||line=="down"){
      events=new[]{new Input{data=new Payload{mouse=new MouseData{flags=0x800,data=line=="up"?120:-120}}}};
    }else{
      if(line!="left"&&line!="right"&&line!="double")return false;
      uint down=line=="right"?8u:2u;
      events=new Input[line=="double"?4:2];
      for(int i=0;i<events.Length;i++)events[i].data.mouse.flags=down<<(i%2);
    }
    return SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Input)))==events.Length;
  }
  static readonly string[] KeyNames={"Left","Right","Up","Down","Escape","Tab","Space","Backspace","Enter"};
  static readonly ushort[] KeyCodes={37,39,38,40,27,9,32,8,13};
  static Input[] KeyEvents(string line){
    bool text=line.StartsWith("text ",StringComparison.Ordinal);
    int index=text?-1:Array.IndexOf(KeyNames,line.Substring(4));
    if(!text && index<0)return null;
    string value=text?new System.Text.UTF8Encoding(false,true).GetString(Convert.FromBase64String(line.Substring(5))):" ";
    if(value.Length<1 || value.Length>512 || value.Any(c=>char.IsControl(c)||c==0x2028||c==0x2029))return null;
    var events=new Input[value.Length*2];
    for(int i=0;i<events.Length;i++){
      events[i].type=1;
      events[i].data.key=new KeyData{
        vk=text?(ushort)0:KeyCodes[index],scan=text?value[i/2]:(ushort)0,
        flags=(text?4u:index<4?1u:0u)|(i%2==1?2u:0u)
      };
    }
    return events;
  }
  // Query accessibility on the reader thread, away from the overlay's UI thread.
  static IntPtr KeyboardTarget(bool text){
    try{
      var window=GetForegroundWindow();
      if(window==IntPtr.Zero || !Unlocked())return IntPtr.Zero;
      var focused=AutomationElement.FocusedElement;
      if(focused==null || focused.Current.IsPassword || !focused.Current.IsEnabled)return IntPtr.Zero;
      var kind=focused.Current.ControlType;
      if(text && kind!=ControlType.Edit && kind!=ControlType.Document && kind!=ControlType.ComboBox)return IntPtr.Zero;
      return window;
    }catch{return IntPtr.Zero;}
  }
  static int PointerSession(){
    if(!Unlocked()){Console.WriteLine("locked");return 2;}
    Application.EnableVisualStyles();
    using(var bar=new Notice())
    using(var ring=new Ring())
    using(var timer=new Timer()){
      bar.Text="TV PC • Chuột & bàn phím";
      bar.FormBorderStyle=FormBorderStyle.None;
      bar.StartPosition=FormStartPosition.Manual;
      var area=Screen.PrimaryScreen.WorkingArea;
      bar.Bounds=new Rectangle(area.Right-310,area.Top+8,302,42);
      bar.TopMost=true;
      bar.BackColor=Color.FromArgb(27,36,56);
      bar.ForeColor=Color.White;
      var stop=new Button{Text="Dừng",Bounds=new Rectangle(218,4,80,34),ForeColor=Color.Black,BackColor=Color.White};
      stop.Click+=(o,e)=>bar.Close();
      bar.Controls.Add(new Label{Text="TV PC • Chuột & bàn phím (Esc)",TextAlign=ContentAlignment.MiddleCenter,Bounds=new Rectangle(0,0,218,42)});
      bar.Controls.Add(stop);
      ring.FormBorderStyle=FormBorderStyle.None;
      ring.StartPosition=FormStartPosition.Manual;
      ring.ShowInTaskbar=false;
      ring.BackColor=ring.TransparencyKey=Color.Magenta;
      ring.Size=new Size(44,44);
      ring.TopMost=true;
      Action track=()=>{var p=Cursor.Position;ring.Location=new Point(p.X-22,p.Y-22);};
      var idle=Stopwatch.StartNew();
      timer.Interval=40;
      timer.Tick+=(o,e)=>{
        string reason=idle.ElapsedMilliseconds>60000?"idle":!Unlocked(false)?"locked":GetAsyncKeyState(27)<0?"escape":null;
        if(reason!=null){Console.WriteLine(reason);bar.Close();return;}
        track();
      };
      bar.Shown+=(o,e)=>{
        track();ring.Show();timer.Start();
        var reader=new System.Threading.Thread(()=>{
          try{
            Console.WriteLine("ready");
            while(true){
              var line=Console.ReadLine();
              if(line==null||line=="stop")break;
              bool keyboard=line.StartsWith("key ")||line.StartsWith("text ");
              var target=keyboard?KeyboardTarget(line.StartsWith("text ")):IntPtr.Zero;
              string failure="failed";
              bool ok=(bool)bar.Invoke(new Func<bool>(()=>{
                if(!bar.Visible||idle.ElapsedMilliseconds>60000)return false;
                if(!Unlocked()){failure="locked";return false;}
                if(!line.StartsWith("move ") && line!="next" && (Control.ModifierKeys!=Keys.None || Control.MouseButtons!=MouseButtons.None)){
                  failure="held";return false;
                }
                if(keyboard){
                  var keys=KeyEvents(line);
                  if(keys==null)return false;
                  if(target==IntPtr.Zero || GetForegroundWindow()!=target){failure="focus";return false;}
                  foreach(int key in new[]{16,17,18,91,92,27})
                    if(GetAsyncKeyState(key)<0){failure="held";return false;}
                  if(SendInput((uint)keys.Length,keys,Marshal.SizeOf(typeof(Input)))!=keys.Length)return false;
                }else if(!ApplyMouse(line))return false;
                track();idle.Restart();return true;
              }));
              Console.WriteLine(ok?"ok":failure);
              if(!ok && failure!="focus")break;
            }
          }catch{}
          try{bar.BeginInvoke(new Action(bar.Close));}catch{}
        });
        reader.IsBackground=true;reader.Start();
      };
      Application.Run(bar);
    }
    return 0;
  }
}
