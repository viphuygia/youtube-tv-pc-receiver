using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Diagnostics;
using System.Linq;

static partial class TVScreen {
  [StructLayout(LayoutKind.Sequential)]
  struct Input {
    public uint type;
    public MouseData mouse;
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
      events=new[]{new Input{mouse=new MouseData{flags=0x800,data=line=="up"?120:-120}}};
    }else{
      if(line!="left"&&line!="right"&&line!="double")return false;
      uint down=line=="right"?8u:2u;
      events=new Input[line=="double"?4:2];
      for(int i=0;i<events.Length;i++)events[i].mouse.flags=down<<(i%2);
    }
    return SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Input)))==events.Length;
  }
  static int PointerSession(){
    if(!Unlocked()){Console.WriteLine("locked");return 2;}
    Application.EnableVisualStyles();
    using(var bar=new Notice())
    using(var ring=new Ring())
    using(var timer=new Timer()){
      bar.Text="TV PC • Chuột từ xa";
      bar.FormBorderStyle=FormBorderStyle.None;
      bar.StartPosition=FormStartPosition.Manual;
      var area=Screen.PrimaryScreen.WorkingArea;
      bar.Bounds=new Rectangle(area.Right-310,area.Top+8,302,42);
      bar.TopMost=true;
      bar.BackColor=Color.FromArgb(27,36,56);
      bar.ForeColor=Color.White;
      var stop=new Button{Text="Dừng",Bounds=new Rectangle(218,4,80,34),ForeColor=Color.Black,BackColor=Color.White};
      stop.Click+=(o,e)=>bar.Close();
      bar.Controls.Add(new Label{Text="TV PC • Chuột từ xa   (Esc)",TextAlign=ContentAlignment.MiddleCenter,Bounds=new Rectangle(0,0,218,42)});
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
              string failure="failed";
              bool ok=(bool)bar.Invoke(new Func<bool>(()=>{
                if(!bar.Visible||idle.ElapsedMilliseconds>60000)return false;
                if(!Unlocked()){failure="locked";return false;}
                if(!line.StartsWith("move ") && line!="next" && (Control.ModifierKeys!=Keys.None || Control.MouseButtons!=MouseButtons.None)){
                  failure="held";return false;
                }
                if(!ApplyMouse(line))return false;
                track();idle.Restart();return true;
              }));
              Console.WriteLine(ok?"ok":failure);
              if(!ok)break;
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
