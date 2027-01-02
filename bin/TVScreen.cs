using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Linq;
using System.Web.Script.Serialization;

// Interactive, one-frame request. Never switch desktops or write images to disk.
static partial class TVScreen {
  sealed class Notice:Form {
    protected override bool ShowWithoutActivation { get {return true;} }
  }
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h,int index,System.Text.StringBuilder name,int size,out int needed);
  static bool Unlocked(bool requireForeground=true){
    if(!Environment.UserInteractive || (requireForeground && GetForegroundWindow()==IntPtr.Zero))return false;
    var desktop=OpenInputDesktop(0,false,1);
    if(desktop==IntPtr.Zero)return false;
    try{
      var name=new System.Text.StringBuilder(128);
      int needed;
      return GetUserObjectInformation(desktop,2,name,256,out needed) && name.ToString()=="Default";
    }finally{CloseDesktop(desktop);}
  }
  static string Key(Screen s){
    Rectangle b=s.Bounds;
    return s.DeviceName+":"+b.X+":"+b.Y+":"+b.Width+":"+b.Height;
  }
  static byte[] Frame(Rectangle b,int height,bool demo){
    if(b.Width<1||b.Height<1||(long)b.Width*b.Height>40000000)throw new InvalidOperationException();
    double ratio=Math.Min(1,Math.Min((double)height/b.Height, height*16.0/9/b.Width));
    using(var bitmap=new Bitmap(b.Width,b.Height,PixelFormat.Format24bppRgb))
    using(var scaled=new Bitmap(Math.Max(1,(int)Math.Round(b.Width*ratio)),Math.Max(1,(int)Math.Round(b.Height*ratio))))
    using(var output=new MemoryStream()){
      using(var g=Graphics.FromImage(bitmap)){
        if(demo)g.Clear(Color.SteelBlue);
        else g.CopyFromScreen(b.Location,Point.Empty,b.Size);
      }
      using(var g=Graphics.FromImage(scaled)){
        g.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
        g.DrawImage(bitmap,new Rectangle(Point.Empty,scaled.Size));
      }
      scaled.Save(output,ImageFormat.Jpeg);
      return output.ToArray();
    }
  }
  [STAThread] static int Main(string[] args){
    try{
      try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{SetProcessDPIAware();}
      if(args.Length==1 && args[0]=="rights"){
        using(var identity=System.Security.Principal.WindowsIdentity.GetCurrent()){
          var principal=new System.Security.Principal.WindowsPrincipal(identity);
          Console.WriteLine(principal.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator)?"admin":"standard");
        }
        return 0;
      }
      if(args.Length==1 && args[0]=="mouse")return PointerSession();
      if(args.Length>0 && args[0]=="catalog")return AppCommand(args);
      if(args.Length==1 && args[0]=="list"){
        var rows=Screen.AllScreens.Select((s,i)=>new {key=Key(s),number=i+1,width=s.Bounds.Width,height=s.Bounds.Height,primary=s.Primary});
        Console.Write(new JavaScriptSerializer().Serialize(rows));
        return 0;
      }
      if(args.Length==1 && args[0]=="demo"){
        var sample=Frame(new Rectangle(0,0,1920,1080),720,true);
        Console.OpenStandardOutput().Write(sample,0,sample.Length);
        return 0;
      }
      if(args.Length!=3 || args[0]!="photo" || (args[2]!="720" && args[2]!="1080") || !Unlocked())return 2;
      var target=Screen.AllScreens.FirstOrDefault(s=>Key(s)==args[1]);
      if(target==null)return 2;
      Rectangle bounds=target.Bounds;
      Application.EnableVisualStyles();
      using(var banner=new Notice())
      using(var timer=new Timer()){
        banner.FormBorderStyle=FormBorderStyle.None;
        banner.StartPosition=FormStartPosition.Manual;
        banner.Bounds=new Rectangle(bounds.X+12,bounds.Y+12,385,50);
        banner.TopMost=true;
        banner.Text="TV PC Remote";
        banner.BackColor=Color.FromArgb(125,14,42);
        banner.ForeColor=Color.White;
        banner.Font=new Font("Segoe UI",10,FontStyle.Bold);
        var label=new Label{Text="TV PC • Remote sắp chụp màn hình",Bounds=new Rectangle(10,0,280,50),TextAlign=ContentAlignment.MiddleLeft};
        var cancel=new Button{Text="Dừng",Bounds=new Rectangle(290,6,87,38),BackColor=Color.White,ForeColor=Color.Black};
        banner.Controls.Add(label);banner.Controls.Add(cancel);
        cancel.Click+=(o,e)=>banner.Close();
        byte[] result=null;
        timer.Interval=2000;
        timer.Tick+=(o,e)=>{
          timer.Stop();
          try{
            if(banner.Visible && Unlocked() && Screen.AllScreens.Any(s=>Key(s)==args[1])){
              label.Text="TV PC • Đang chụp cho Remote";
              label.Refresh();
              result=Frame(bounds,int.Parse(args[2]),false);
            }
          }catch{result=null;}
          banner.Close();
        };
        banner.Shown+=(o,e)=>timer.Start();
        Application.Run(banner);
        if(result==null || !Unlocked())return 3;
        Console.OpenStandardOutput().Write(result,0,result.Length);
        return 0;
      }
    }catch{return 2;}
  }
}
