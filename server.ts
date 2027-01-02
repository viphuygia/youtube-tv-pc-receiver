import express from 'express';
import {onTvPage,pressTvKey,tvKey} from './tv-keys.ts';
import { installAppleIcons, installSetup } from './iphone-setup.ts';
import { installPcActions, startTask } from './pc-actions.ts';
import {createWebDisplay} from './web-display.ts';
import {windowsPhotos} from './display-photos.ts';
import { startup } from './startup.ts';
import http from 'http';
import https from 'node:https';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import fs from 'fs';
import { exec, spawn } from 'child_process';
import { fileURLToPath } from 'url';
import os from 'os';
import { randomUUID } from 'crypto';
import { createRequire } from 'module';
import QRCode from 'qrcode';
import YouTubeCastReceiver, { Player, Constants } from 'yt-cast-receiver';

const requireFromHere = createRequire(import.meta.url);
let cachedDialModule: any = null;
async function loadPeerDial(): Promise<any> {
  if (cachedDialModule) return cachedDialModule;
  try {
    const mod: any = await import('@patrickkfkan/peer-dial');
    cachedDialModule = mod?.default || mod;
    return cachedDialModule;
  } catch {
    try {
      const ytcrPkgPath = requireFromHere.resolve('yt-cast-receiver/package.json');
      const ytcrRequire = createRequire(ytcrPkgPath);
      const mod = ytcrRequire('@patrickkfkan/peer-dial');
      cachedDialModule = mod?.default || mod;
      return cachedDialModule;
    } catch {
      return null;
    }
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const windowsStartup = startup(__dirname);
app.disable('x-powered-by');
const isLoopback = (req: http.IncomingMessage) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') &&
  /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '');
function validClient(req: http.IncomingMessage, secure: boolean) {
  const { host, origin } = req.headers;
  if (!host || (origin && origin !== (secure ? 'https://' : 'http://') + host)) return false;
  if (isLoopback(req)) return true;
  const address = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
  if (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)) return false;
  const name = host.split(':')[0].toLowerCase();
  return name === req.socket.localAddress?.replace(/^::ffff:/, '') ||
    name === os.hostname().toLowerCase() || (secure && name === tlsHost);
}
const tlsDir=path.join(process.env.LOCALAPPDATA || os.homedir(),'TV-PC','https');
const certFile=path.join(tlsDir,'cert.pem'), keyFile=path.join(tlsDir,'key.pem');
const useLocalCert=!process.env.TVPC_TLS_CERT && !process.env.TVPC_TLS_KEY &&
  (fs.existsSync(certFile)||fs.existsSync(keyFile));
const tlsHost = process.env.TVPC_TLS_HOST?.toLowerCase();
const remoteSockets = new Map<WebSocket, http.IncomingMessage>();
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin' });
  if (req.path.startsWith('/api/') && !isLoopback(req) && (tlsCert||tlsKey) && !req.secure)
    return res.status(403).json({error:'Hãy quét lại QR Remote trên TV để mở HTTPS.'});
  if (!validClient(req, req.secure) || (req.get('sec-fetch-site') === 'cross-site' && req.path.startsWith('/api/')))
    return res.sendStatus(403);
  next();
});

// Handle body formats
app.use(express.json({limit:'32kb'}));
app.use(express.urlencoded({ extended: true }));
import {createLibrary} from './library.ts';
const library=createLibrary(path.join(__dirname,'.tv-library.json'),{
  ready:()=>!isStandby && tvPageActive && cdpWs?.readyState===WebSocket.OPEN,
  send:command=>sendToTvOverlay({type:'control',...command}),
  hide:async()=>{if(!isStandby)await enterStandbyMode('Hẹn giờ');}
});
const paired = installPcActions(app, {
  library:library.request,
  tlsReady:()=>secureRemote,
  cameraChanged:()=>broadcastControl({action:'cameraChanged'}),
  requireTLS:!!process.env.TVPC_TLS_CERT || !!process.env.TVPC_TLS_KEY || useLocalCert,
  preferences: remotePreferences,
  openScreenPicker,
  displays:process.platform==='win32'?windowsPhotos:undefined,
  webDisplay:createWebDisplay({
    connection:()=>cdpWs?.readyState===WebSocket.OPEN && tvPageActive
      ? {port:CDP_PORT,target:cdpTargetId} : undefined,
    present:async()=>{
      cancelAutoStandby();
      if(isStandby)await exitStandbyMode('Mở trang web',false);
      return 'cửa sổ YouTube TV';
    }
  }),
  update: remoteUpdate,
  control:(action,value)=>{
    if (!LEGACY_LOUNGE_ENABLED && cdpWs?.readyState!==WebSocket.OPEN) throw Error('TV chưa kết nối.');
    if (action==='setVolume' && validVolume(value)) {
      currentVolumeLevel=value;
      isVolumeMuted=false;
    } else if (action==='mute' || action==='unMute') isVolumeMuted=action==='mute';
    sendToTvOverlay({type:'control',action,value});
    broadcastControl({action,value,volume:currentVolumeLevel,isMuted:isVolumeMuted});
  },
  setStartup: async mode=>{
    const result=await windowsStartup.change(mode);
    broadcastControl({action:'preferencesChanged'});
    return result;
  },
  onChange: () => {
    for (const [ws, req] of remoteSockets) if (!paired.allowed(req)) ws.close(1008, 'Locked');
  },
  config: path.join(__dirname, '.remote-apps.json'),
  pick: pickAutomationFile,
  settings: getAutomationSettingsObj,
  automation: runCustomAutomation,
  status: () => [isStandby ? 'TV đang ẩn' : cdpWs?.readyState === WebSocket.OPEN ? 'TV đang hiện' : 'Máy chủ đang chạy',
    cdpWs?.readyState === WebSocket.OPEN ? 'YouTube đã kết nối' : 'Chưa kết nối YouTube'].join(' · ')
});

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (isLoopback(req)) return next();
  if ((tlsCert || tlsKey) && !req.secure) return res.sendStatus(403);
  if (!paired(req)) return res.status(401).json({ error: 'Cần ghép đôi với TV PC.' });
  if (!paired.allowed(req)) return res.status(403).json({locked:true});
  if (!['/status', '/cast', '/standby', '/hide', '/wake', '/toggle', '/resync'].includes(req.path))
    return res.sendStatus(403);
  if (req.method !== 'POST' && req.path !== '/status') return res.sendStatus(405);
  next();
});

const server = http.createServer(app);
function socketServer(listener: http.Server | https.Server, secure: boolean) {
  return new WebSocketServer({
    server: listener, path: '/ws', maxPayload: 65536,
    verifyClient: ({ req }: { req: http.IncomingMessage }) => validClient(req, secure) &&
      (isLoopback(req) || (Boolean(req.headers.origin) && (secure || !(tlsCert || tlsKey)) && paired.allowed(req)))
  });
}
const wss = socketServer(server, false);
setInterval(()=>{
  for (const [client,request] of remoteSockets)
    if (!paired.allowed(request)) client.close(1008,'Locked');
},1000).unref();

const PORT = Number(process.env.PORT) || 8547;
const tlsPort = Number(process.env.TVPC_HTTPS_PORT) || 8548;
let tlsCert = useLocalCert ? certFile : process.env.TVPC_TLS_CERT;
let tlsKey = useLocalCert ? keyFile : process.env.TVPC_TLS_KEY;
let secureRemote = false;
let startingTLS:Promise<void>|undefined;
function startTLS(){
  if(secureRemote)return Promise.resolve();
  if(startingTLS)return startingTLS;
  startingTLS=new Promise<void>((resolve,reject)=>{
    const secured=https.createServer({minVersion:'TLSv1.2',cert:fs.readFileSync(tlsCert||certFile),
      key:fs.readFileSync(tlsKey||keyFile)},app);
    socketServer(secured,true).on('connection',(client,req)=>wss.emit('connection',client,req));
    secured.on('error',err=>{console.error('[Remote HTTPS]',err.message);reject(err);});
    secured.listen(tlsPort,'0.0.0.0',()=>{
      tlsCert ||= certFile;tlsKey ||= keyFile;
      secureRemote=true;
      for(const [client,req] of remoteSockets)if(!paired.allowed(req))client.close(1008,'HTTPS required');
      pushCdpStateSync().catch(()=>{});
      resolve();
    });
  }).finally(()=>{startingTLS=undefined;});
  return startingTLS;
}
installSetup(app,{dir:tlsDir,html:path.join(__dirname,'public','setup-iphone.html'),port:PORT,
  local:isLoopback,ip:getLocalIpAddress,url:remoteUrl,ready:()=>secureRemote,
  custom:!!(process.env.TVPC_TLS_CERT||process.env.TVPC_TLS_KEY||tlsHost),start:startTLS});
function remoteUrl(ip: string) {
  return secureRemote
    ? `https://${process.env.TVPC_TLS_HOST || ip}:${tlsPort}/remote`
    : `http://${ip}:${PORT}/remote`;
}

// Find local Wi-Fi / LAN IP address
function getLocalIpAddress(): string {
  const interfaces = os.networkInterfaces();
  
  // 1. First priority: look for Wi-Fi interface
  for (const name of Object.keys(interfaces)) {
    if (/wi-?fi|wireless|wlan/i.test(name)) {
      for (const iface of interfaces[name] || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          return iface.address;
        }
      }
    }
  }

  // 2. Second priority: look for 192.168.x.x
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && iface.address.startsWith('192.168.')) {
        return iface.address;
      }
    }
  }

  // 3. Fallback to any valid non-internal IPv4
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254')) {
        return iface.address;
      }
    }
  }

  return '127.0.0.1';
}

const TV_USER_AGENT = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.211 Safari/537.36 WebAppManager';
const CDP_PORT = Number(process.env.CDP_PORT) || 9229;
const TV_URL = 'https://www.youtube.com/tv';
const LEGACY_LOUNGE_ENABLED = process.env.ENABLE_LEGACY_LOUNGE === '1';

const pcHostname = os.hostname() || 'Windows-PC';
const DEVICE_NAME = `Youtube TV (${pcHostname})`;
let customDeviceName = '';

function getEffectiveDeviceName(): string {
  return customDeviceName && customDeviceName.trim() ? customDeviceName.trim() : DEVICE_NAME;
}

// Trong chế độ Official YouTube TV, cửa sổ hiển thị sẵn youtube.com/tv; isStandby=true khi thu nhỏ/ẩn TV
let isStandby = LEGACY_LOUNGE_ENABLED;

// Store current casted video and connected clients
let currentVideo = {
  videoId: '', // Rỗng khi ở chế độ chờ
  title: isStandby ? 'Chế độ chờ (Standby)' : 'YouTube TV',
  isPlaying: false,
  startSeconds: 0,
  timestamp: Date.now(),
  source: isStandby ? 'Chế độ chờ (Standby)' : 'YouTube TV Chính Chủ'
};

let realPairingCode = '';
const connectedClients = new Set<WebSocket>();

// Biến theo dõi âm lượng, vị trí, thời lượng thực tế, độ phân giải & phụ đề của video đang phát
let currentVolumeLevel = 30; // Mặc định 30% khi khởi động
let isVolumeMuted = false;
let currentPositionSeconds = 0;
let currentVideoDuration = 0; // Thời lượng thực của video (giây) đồng bộ từ YouTube IFrame Player
let currentDurationVideoId = ''; // ID video tương ứng với currentVideoDuration để tránh gán nhầm thời lượng của video khác
let currentSeekableStartTime = 0;
let currentSeekableEndTime = 0;
let positionLastUpdated = Date.now();
let isVideoPlaying = false;
let lastSeekTimestamp = 0; // Chống nhảy ngược về live-head / 0s khi đang tua
let lastVideoLoadTimestamp = 0; // Mốc thời gian bắt đầu nạp video mới để chống sự kiện ended ảo lúc chuyển bài
let lastExternalNotifyTime = 0;
let lastDurationNotifyTime = 0;
let lastNotifiedDuration = 0;
let lastLoungeSyncPosition = 0;
let lastLoungeSyncTime = Date.now();
let lastLoungeSyncPlaying = false;
let postLoadResyncTimers: NodeJS.Timeout[] = [];
let preferredQuality = 'hd1080'; // Độ phân giải ưu tiên mặc định (hd2160, hd1440, hd1080, hd720, large, medium, auto)
let subtitlesEnabled = false; // Mặc định tắt phụ đề
let subtitlesLang = 'vi';

// Resolver chờ thời lượng thực từ trình phát khi bắt đầu video mới
let pendingDurationResolver: ((dur: number) => void) | null = null;

function clearPostLoadResyncTimers() {
  for (const t of postLoadResyncTimers) {
    clearTimeout(t);
  }
  postLoadResyncTimers = [];
}

async function forceLoungeTimelineResync(reason: string) {
  if (isStandby || !currentVideo.videoId || currentVideoDuration <= 0) return;
  const targetStatus = isVideoPlaying
    ? Constants.PLAYER_STATUSES.PLAYING
    : Constants.PLAYER_STATUSES.PAUSED;
  if (
    ytPlayer.status === Constants.PLAYER_STATUSES.PLAYING ||
    ytPlayer.status === Constants.PLAYER_STATUSES.PAUSED ||
    ytPlayer.status === Constants.PLAYER_STATUSES.LOADING
  ) {
    lastExternalNotifyTime = Date.now();
    lastLoungeSyncPosition = currentPositionSeconds;
    lastLoungeSyncTime = Date.now();
    lastLoungeSyncPlaying = isVideoPlaying;
    console.log(`[Timeline Resync] Đồng bộ chuẩn thời gian lên iPhone (${reason}): pos=${Math.floor(currentPositionSeconds)}s / dur=${currentVideoDuration}s`);
    await (ytPlayer as any).notifyExternalStateChange(targetStatus, true).catch(() => {});
  }
}

function schedulePostLoadResyncs(videoId: string) {
  clearPostLoadResyncTimers();
  const delays = [1200, 2600, 4800];
  for (const ms of delays) {
    const timer = setTimeout(() => {
      if (!isStandby && currentVideo.videoId === videoId) {
        broadcastControl({ action: 'requestSync' });
        setTimeout(() => {
          if (!isStandby && currentVideo.videoId === videoId && currentVideoDuration > 0) {
            forceLoungeTimelineResync(`Post-load ${ms}ms`).catch(() => {});
          }
        }, 180);
      }
    }, ms);
    postLoadResyncTimers.push(timer);
  }
}

async function broadcastStandbyState(standby: boolean) {
  isStandby = standby;
  if (standby) {
    isVideoPlaying = false;
    currentVideo.isPlaying = false;
  }
  const message = JSON.stringify({
    type: 'standby_state',
    isStandby: standby,
    video: currentVideo
  });
  connectedClients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

const tvWindowManagerPath = path.join(__dirname, 'bin', 'TvWindowManager.exe');

async function runTvWindowManager(action: 'minimize' | 'restore', display?: DisplayInfo): Promise<boolean> {
  if (process.platform !== 'win32' || !fs.existsSync(tvWindowManagerPath)) return false;

  return new Promise((resolve) => {
    const args: string[] = [action];
    if (action === 'restore' && display) {
      args.push(String(display.x), String(display.y), String(display.width), String(display.height));
    }
    const proc = spawn(tvWindowManagerPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    proc.stdout?.on('data', d => { out += d.toString(); });
    proc.on('close', (code) => {
      const success = code === 0 && !out.includes(':0');
      if (success) {
        console.log(`[TvWindowManager Native] ${action} thành công (${out.trim()})`);
      }
      resolve(success);
    });
    proc.on('error', () => {
      resolve(false);
    });
  });
}

// Thu nhỏ và ẩn cửa sổ Kiosk YouTube TV xuống Taskbar để không chiếm màn hình PC
async function minimizeKioskWindow() {
  if (process.platform !== 'win32') return;

  const ok = await runTvWindowManager('minimize');
  if (ok) return;

  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class Win32TvMinimizer {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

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

  public static List<IntPtr> FindWindows(int[] pids) {
    List<IntPtr> list = new List<IntPtr>();
    IntPtr hWinSta = OpenWindowStation("WinSta0", false, 0x037F);
    if (hWinSta != IntPtr.Zero) SetProcessWindowStation(hWinSta);
    IntPtr hDesk = OpenDesktop("Default", 0, false, 0x01FF);
    if (hDesk != IntPtr.Zero) SetThreadDesktop(hDesk);

    HashSet<int> pidSet = new HashSet<int>(pids);

    if (hDesk != IntPtr.Zero) {
      EnumDesktopWindows(hDesk, (hWnd, lParam) => {
        uint pid;
        GetWindowThreadProcessId(hWnd, out pid);
        StringBuilder sbCls = new StringBuilder(256);
        GetClassName(hWnd, sbCls, 256);
        string cls = sbCls.ToString();
        StringBuilder sbTitle = new StringBuilder(256);
        GetWindowText(hWnd, sbTitle, 256);
        string title = sbTitle.ToString();

        bool matchPid = pidSet.Contains((int)pid);
        bool matchTitle = title.Contains("YouTube TV") || title.Contains("YouTube-TV");
        bool matchCls = (cls == "Chrome_WidgetWin_1");

        if ((matchPid && matchCls) || (matchTitle && matchCls)) {
          if (!list.Contains(hWnd)) list.Add(hWnd);
        }
        return true;
      }, IntPtr.Zero);
    }

    EnumWindows((hWnd, lParam) => {
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      StringBuilder sbCls = new StringBuilder(256);
      GetClassName(hWnd, sbCls, 256);
      string cls = sbCls.ToString();
      StringBuilder sbTitle = new StringBuilder(256);
      GetWindowText(hWnd, sbTitle, 256);
      string title = sbTitle.ToString();

      bool matchPid = pidSet.Contains((int)pid);
      bool matchTitle = title.Contains("YouTube TV") || title.Contains("YouTube-TV");
      bool matchCls = (cls == "Chrome_WidgetWin_1");

      if ((matchPid && matchCls) || (matchTitle && matchCls)) {
        if (!list.Contains(hWnd)) list.Add(hWnd);
      }
      return true;
    }, IntPtr.Zero);

    return list;
  }

  public static void Minimize(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return;
    // Bỏ cờ Topmost trước khi thu nhỏ để không che các ứng dụng khác
    SetWindowPos(hWnd, new IntPtr(-2), 0, 0, 0, 0, 0x0003); // HWND_NOTOPMOST, SWP_NOSIZE | SWP_NOMOVE
    ShowWindow(hWnd, 6); // 6 = SW_MINIMIZE
  }
}
"@

$allPids = @(Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'chrome.exe' -or $_.Name -eq 'msedge.exe') -and $_.CommandLine -like '*YouTubeTV_Profile*' } | Select-Object -ExpandProperty ProcessId)
if ($allPids.Count -gt 0) {
  $targetHwnds = [Win32TvMinimizer]::FindWindows([int[]]$allPids)
  foreach ($h in $targetHwnds) {
    [Win32TvMinimizer]::Minimize($h)
  }
  if ($targetHwnds.Count -eq 0) {
    foreach ($pidVal in $allPids) {
      $pr = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
      if ($pr -and $pr.MainWindowHandle -ne 0) {
        [Win32TvMinimizer]::Minimize($pr.MainWindowHandle)
      }
    }
  }
}
`;
  await runPowerShellEncoded(ps);
}

// Khôi phục cửa sổ TV về toàn màn hình trên Display đã lưu và đưa lên trên cùng che mọi app
async function restoreKioskWindow() {
  const target = await getTargetDisplay();
  const running = await isKioskRunning();
  if (!running) {
    console.log('[Kiosk Manager] Cửa sổ TV Kiosk chưa mở hoặc đã bị đóng -> Tự động khởi chạy trên màn hình đích...');
    launchKioskBrowser(target);
    setTimeout(async () => {
      await moveKioskWindowToDisplay(target);
    }, 1500);
  } else {
    await moveKioskWindowToDisplay(target);
  }
}

let autoStandbyTimer: NodeJS.Timeout | null = null;

function scheduleAutoStandby(reason: string, delayMs: number = 4000) {
  cancelAutoStandby();
  autoStandbyTimer = setTimeout(() => {
    if (!isVideoPlaying && !isStandby) {
      console.log(`[Auto Standby] Tự động kích hoạt Chế độ ẩn TV: ${reason}`);
      enterStandbyMode(`Tự động: ${reason}`);
    }
  }, delayMs);
}

function cancelAutoStandby() {
  if (autoStandbyTimer) {
    clearTimeout(autoStandbyTimer);
    autoStandbyTimer = null;
  }
}

// ==========================================
// CHROME DEVTOOLS PROTOCOL (CDP) BRIDGE TO OFFICIAL YOUTUBE TV
// ==========================================
let cdpWs: WebSocket | null = null;
let cdpMsgId = 1;
let cdpTargetId = '';
let tvPageActive=false;
let cdpConnecting = false;
let cdpPollerTimer: NodeJS.Timeout | null = null;
let cdpNewDocScriptId = '';
let fullscreenRequest = 0;
let cdpRegisterScriptMsgId = 0;

function loadTvOverlayScript(): string {
  const candidates = [
    path.resolve(__dirname, 'public', 'tv-overlay.js'),
    path.resolve(process.cwd(), 'public', 'tv-overlay.js')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, 'utf8');
      }
    } catch {}
  }
  return '';
}

function buildBootstrapOverlayScript(): string {
  const overlayScript = loadTvOverlayScript();
  if (!overlayScript) return '';
  return `window.__YT_TV_CONFIG = ${JSON.stringify({ deviceName: getEffectiveDeviceName(), defaultVolume:defaultVolume() })};\n${overlayScript}`;
}

function cdpSend(method: string, params: Record<string, any> = {}): number {
  const id = cdpMsgId++;
  if (cdpWs && cdpWs.readyState === WebSocket.OPEN) {
    try {
      cdpWs.send(JSON.stringify({ id, method, params }));
    } catch {}
  }
  return id;
}

function registerCdpNewDocumentScript(scriptSource: string) {
  if (!scriptSource) return;
  if (cdpNewDocScriptId) {
    cdpSend('Page.removeScriptToEvaluateOnNewDocument', { identifier: cdpNewDocScriptId });
    cdpNewDocScriptId = '';
  }
  cdpRegisterScriptMsgId = cdpSend('Page.addScriptToEvaluateOnNewDocument', { source: scriptSource });
}

function sendToTvOverlay(payload: any) {
  if (!cdpWs || cdpWs.readyState !== WebSocket.OPEN) return;
  const serialized = JSON.stringify(payload);
  cdpSend('Runtime.evaluate', {
    expression: `typeof window.__ytTvReceive === 'function' && window.__ytTvReceive(${serialized});`,
    silent: true
  });
}

function validVolume(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 100;
}
function defaultVolume() {
  const stored = persistentStore.map.get('tv.defaultVolume');
  return validVolume(stored) ? stored : 30;
}
async function getAutomationSettingsObj() {
  const onZeroVolume = (await persistentStore.get('automation.onZeroVolume')) || '';
  const onWake = (await persistentStore.get('automation.onWake')) || '';
  const collapseOnZeroVolume = (await persistentStore.get('automation.collapseOnZeroVolume')) !== false;
  const restoreOnWake = (await persistentStore.get('automation.restoreOnWake')) !== false;
  const pauseOnHide = (await persistentStore.get('automation.pauseOnHide')) !== false;
  const taskNames=Object.fromEntries(paired.taskOptions().map(t=>['tvpc-task:'+t.id,t.name]));
  return { taskNames, defaultVolume:defaultVolume(), onZeroVolume, onWake, collapseOnZeroVolume, restoreOnWake, pauseOnHide };
}

// This API intentionally omits Windows command strings and file paths.
async function remotePreferences(changes: Record<string, unknown>|undefined, authorized:()=>boolean) {
  const flags = ['collapseOnZeroVolume', 'restoreOnWake', 'pauseOnHide'] as const;
  const displays = await detectDisplays();
  if (!authorized()) return;
  if (changes !== undefined) {
    if (!changes || Array.isArray(changes) || Object.keys(changes).some(k =>
        !['name','display','defaultVolume','onWake','onZeroVolume',...flags].includes(k))) throw Error('Cài đặt không được hỗ trợ.');
    const values: Record<string, unknown> = {};
    for (const flag of flags) {
      if (!Object.hasOwn(changes,flag)) continue;
      if (typeof changes[flag] !== 'boolean') throw Error('Giá trị bật/tắt không hợp lệ.');
      values['automation.'+flag] = changes[flag];
    }
    if (Object.hasOwn(changes,'defaultVolume')) {
      if (!validVolume(changes.defaultVolume)) throw Error('Âm lượng phải từ 1 đến 100%.');
      values['tv.defaultVolume'] = changes.defaultVolume;
    }
    for (const key of ['onWake','onZeroVolume']) {
      if (!Object.hasOwn(changes,key)) continue;
      const id=changes[key];
      if (typeof id!=='string'||(id && !paired.taskFile(id))) throw Error('Tác vụ chưa được PC duyệt.');
      values['automation.'+key]=id ? 'tvpc-task:'+id : '';
    }
    let name = customDeviceName;
    if (Object.hasOwn(changes,'name')) {
      const input = changes.name;
      if (typeof input!=='string' || input.length>60 || /[\x00-\x1f\x7f<>&"']/.test(input))
        throw Error('Tên TV không hợp lệ. Dùng tối đa 60 ký tự.');
      name = input.trim()===DEVICE_NAME ? '' : input.trim();
      values['tv.customDeviceName'] = name;
    }
    if (Object.hasOwn(changes,'display')) {
      const target = displays.find(d=>d.deviceName===changes.display);
      if (!target) throw Error('Không tìm thấy màn hình. Hãy tải lại.');
      values['tv.preferredDisplay'] = target.deviceName;
    }
    if (!Object.keys(values).length) throw Error('Chưa có thay đổi.');
    persistentStore.saveSettings(values);
    const previousName = getEffectiveDeviceName();
    customDeviceName = name;
    if (typeof changes.display==='string') preferredDisplayDeviceName=changes.display;
    if (!LEGACY_LOUNGE_ENABLED && getEffectiveDeviceName() !== previousName) {
      await stopHybridDialServer();
      await startHybridDialServer();
    }
    await syncPreferences();
  }
  const settings = await getAutomationSettingsObj();
  const binding=(value:string)=>!value ? '' : Object.hasOwn(settings.taskNames,value) ? value.slice('tvpc-task:'.length) : 'local';
  return {
    taskOptions:paired.taskOptions(),onWake:binding(settings.onWake),onZeroVolume:binding(settings.onZeroVolume),
    name:getEffectiveDeviceName(), display:(await getTargetDisplay())?.deviceName, displays,
    ...Object.fromEntries(flags.map(key=>[key,settings[key]])),
    defaultVolume:settings.defaultVolume,
    startup:await windowsStartup.read()
  };
}

async function syncPreferences() {
  broadcastControl({action:'preferencesChanged',defaultVolume:defaultVolume()});
  if(cdpWs?.readyState===WebSocket.OPEN)registerCdpNewDocumentScript(buildBootstrapOverlayScript());
  await pushCdpStateSync();
}

async function pushCdpStateSync() {
  if (!cdpWs || cdpWs.readyState !== WebSocket.OPEN) return;
  const liveIp = getLocalIpAddress();
  const displays = cachedDisplays.length > 0 ? cachedDisplays : await detectDisplays();
  const selectedDisplay = await getTargetDisplay();
  const automationSettings = await getAutomationSettingsObj();
  let qrDataUrl = '';
  try {
    qrDataUrl = await QRCode.toDataURL(remoteUrl(liveIp), {
      width: 260,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' }
    });
  } catch {}

  sendToTvOverlay({
    type: 'stateSync',
    localIp: liveIp,
    port: PORT,
    deviceName: getEffectiveDeviceName(),
    displays,
    selectedDisplay,
    automationSettings,
    remoteUrl: remoteUrl(liveIp),
    qrDataUrl,
    isStandby,
    updateInfo: { ...updateState }
  });
}

async function handleTvOverlayMessage(msg: any) {
  if (!msg || typeof msg !== 'object') return;
  if(msg.type==='library'){library.report(msg);return;}

  if (msg.type === 'volume_change') {
    if (typeof msg.volume === 'number' && !(msg.muted && msg.volume===0)) {
      currentVolumeLevel = Math.max(0, Math.min(100, Math.round(msg.volume)));
    }
    if (typeof msg.muted === 'boolean') {
      isVolumeMuted = msg.muted;
    }
    connectedClients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: 'control',
          action: isVolumeMuted ? 'mute' : 'setVolume',
          volume: currentVolumeLevel, isMuted: isVolumeMuted,
          value: currentVolumeLevel
        }));
      }
    });
    return;
  }

  if (msg.type === 'volume_zero') {
    if (isVolumeMuted || currentVolumeLevel!==0) return;
    currentVolumeLevel = 0;
    isVolumeMuted = false;
    await handleVolumeAutomation(0, false, 'YouTube TV Volume 0');
    return;
  }

  if (msg.type === 'wake') {
    if (typeof msg.volume === 'number' && msg.volume > 0) {
      currentVolumeLevel = Math.max(0, Math.min(100, Math.round(msg.volume)));
      isVolumeMuted = false;
    }
    if (isStandby) {
      await exitStandbyMode('YouTube TV Wake / Volume > 0');
    }
    return;
  }

  if (msg.type === 'video_meta') {
    if (Number.isFinite(msg.position)) {
      currentPositionSeconds = Math.max(0,msg.position);
      positionLastUpdated = Date.now();
    }
    if (msg.videoId) currentVideo.videoId = msg.videoId;
    if (msg.title) currentVideo.title = msg.title;
    if (typeof msg.isPlaying === 'boolean') {
      currentVideo.isPlaying = msg.isPlaying;
      isVideoPlaying = msg.isPlaying;
    }
    currentVideo.source = 'YouTube TV Chính Chủ';
    currentVideo.timestamp = Date.now();
    connectedClients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: 'cast_video',
          video: currentVideo,
          isStandby,
          volume: currentVolumeLevel,
          isMuted: isVolumeMuted
        }));
      }
    });
    return;
  }

  if (msg.type === 'select_display') {
    const displays = await detectDisplays();
    const target = displays.find(d => (msg.deviceName && d.deviceName === msg.deviceName) || (msg.id && d.id === Number(msg.id)));
    if (target) {
      preferredDisplayDeviceName = target.deviceName;
      await persistentStore.set('tv.preferredDisplay', target.deviceName);
      await moveKioskWindowToDisplay(target);
      await syncPreferences();
    }
    return;
  }

  if (msg.type === 'save_automation' && msg.settings) {
    const s = msg.settings;
    for (const key of ['onZeroVolume','onWake']) {
      if (typeof s[key]==='string' && s[key].trim() && s[key].trim()!==lastPicked.get(key) &&
          s[key]!==persistentStore.map.get('automation.'+key)) return;
    }
    if (validVolume(s.defaultVolume)) await persistentStore.set('tv.defaultVolume',s.defaultVolume);
    if (typeof s.onZeroVolume === 'string') await persistentStore.set('automation.onZeroVolume', s.onZeroVolume.trim());
    if (typeof s.onWake === 'string') await persistentStore.set('automation.onWake', s.onWake.trim());
    if (typeof s.collapseOnZeroVolume === 'boolean') await persistentStore.set('automation.collapseOnZeroVolume', s.collapseOnZeroVolume);
    if (typeof s.restoreOnWake === 'boolean') await persistentStore.set('automation.restoreOnWake', s.restoreOnWake);
    if (typeof s.pauseOnHide === 'boolean') await persistentStore.set('automation.pauseOnHide', s.pauseOnHide);

    let shouldReloadForName = false;
    if (typeof msg.customDeviceName === 'string') {
      const prevEffective = getEffectiveDeviceName();
      const nextClean = msg.customDeviceName.trim();
      customDeviceName = nextClean === DEVICE_NAME ? '' : nextClean;
      await persistentStore.set('tv.customDeviceName', customDeviceName);
      if (getEffectiveDeviceName() !== prevEffective) {
        shouldReloadForName = true;
      }
    }

    if (shouldReloadForName) {
      if (!LEGACY_LOUNGE_ENABLED) {
        await stopHybridDialServer();
        await startHybridDialServer();
      }
      await syncPreferences();
      setTimeout(() => {
        sendToTvOverlay({ type: 'reload' });
      }, 150);
    } else {
      await syncPreferences();
    }
    return;
  }

  if (msg.type === 'test_automation') {
    const key=msg.trigger==='wake'?'onWake':'onZeroVolume';
    if (typeof msg.command!=='string'||!msg.command||
        (msg.command!==lastPicked.get(key)&&msg.command!==persistentStore.map.get('automation.'+key))) return;
    const result = await runCustomAutomation(msg.trigger || 'zero_volume', msg.command);
    sendToTvOverlay({ type: 'automation_test_result', ...result });
    return;
  }

  if (msg.type === 'browse_automation_file') {
    const target = msg.target === 'wake' ? 'wake' : 'zero_volume';
    const res = await pickAutomationFile();
    if (res.path) lastPicked.set(target==='wake'?'onWake':'onZeroVolume',res.path);
    if (res.path || res.error) {
      sendToTvOverlay({ type: 'browse_file_result', target, path: res.path, error: res.error });
    }
    return;
  }

  if (msg.type === 'check_update') {
    await checkForUpdates();
    return;
  }

  if (msg.type === 'apply_update') {
    await performSafeUpdate({ forceStash: Boolean(msg.forceStash) });
    return;
  }

  if (msg.type === 'standby') {
    await enterStandbyMode('YouTube TV Overlay');
    return;
  }

  if (msg.type === 'quit') {
    triggerCleanShutdown();
  }
}

async function pollCdpTargets() {
  if (cdpConnecting || (cdpWs && cdpWs.readyState === WebSocket.OPEN)) return;

  cdpConnecting = true;
  try {
    const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json`, {
      signal: AbortSignal.timeout(1500)
    });
    if (!res.ok) return;
    const targets = (await res.json()) as any[];
    if (!Array.isArray(targets)) return;

    const pages = targets.filter(t => t?.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && typeof t.url === 'string');
    const target = pages.find(t => {
      try {
        const url=new URL(t.url), socket=new URL(t.webSocketDebuggerUrl);
        return url.origin==='https://www.youtube.com' && /^\/tv(?:\/|$)/.test(url.pathname) &&
          socket.protocol==='ws:' && socket.hostname==='127.0.0.1' && socket.port===String(CDP_PORT);
      } catch { return false; }
    });
    if (!target) return;

    cdpTargetId = target.id || '';
    tvPageActive=onTvPage(target.url);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    cdpWs = ws;

    ws.on('open', () => {
      cdpConnecting = false;
      cdpNewDocScriptId = '';
      console.log('[CDP Bridge] Đã kết nối tới YouTube TV');
      const bootstrapScript = buildBootstrapOverlayScript();
      cdpSend('Page.enable');
      cdpSend('Runtime.enable');
      cdpSend('Network.enable');
      cdpSend('Network.setUserAgentOverride', { userAgent: TV_USER_AGENT });
      cdpSend('Runtime.addBinding', { name: '__ytTvBridge' });
      // PINs are personal. Keep them out of the page's JS context and stateSync.
      cdpSend('Runtime.addBinding', { name: '__tvpcRequestPin', executionContextName:'TVPC-Pair' });
      cdpSend('Page.addScriptToEvaluateOnNewDocument', {
        worldName:'TVPC-Pair', runImmediately:true,
        source:fs.readFileSync(path.join(__dirname,'public','tv-pair.js'),'utf8')
      });
      if (bootstrapScript) {
        registerCdpNewDocumentScript(bootstrapScript);
        cdpSend('Runtime.evaluate', { expression: bootstrapScript, silent: true });
      }
      setTimeout(() => {
        pushCdpStateSync().catch(() => {});
      }, 250);
    });

    const pinContexts = new Set<number>();
    const tvContexts = new Set<number>();
    ws.on('message', (raw: Buffer | string) => {
      try {
        const evt = JSON.parse(raw.toString());
        if (cdpWs!==ws) return;
        const ctx=evt.params?.context;
        if (evt.method==='Runtime.executionContextCreated' && ctx?.origin==='https://www.youtube.com' && ctx.auxData?.isDefault)
          tvContexts.add(ctx.id);
        if (evt.method === 'Runtime.executionContextCreated' && evt.params?.context?.name === 'TVPC-Pair') {
          pinContexts.add(evt.params.context.id);
        } else if (evt.method === 'Runtime.executionContextDestroyed') {
          tvContexts.delete(evt.params.executionContextId);
          pinContexts.delete(evt.params.executionContextId);
        } else if (evt.method === 'Runtime.executionContextsCleared') {
          tvContexts.clear();
          pinContexts.clear();
        } else if (evt.method === 'Runtime.bindingCalled' && evt.params?.name === '__tvpcRequestPin') {
          const contextId = evt.params.executionContextId;
          if (cdpWs !== ws || !pinContexts.has(contextId)) return;
          const reply = (text:string) => {
            if (cdpWs === ws && pinContexts.has(contextId)) cdpSend('Runtime.evaluate',{
              contextId, expression:`window.__tvpcShowPin(${JSON.stringify(text)})`, silent:true
            });
          };
          reply(paired.issuePin(reply,evt.params.payload==='settings'?'settings':'pair'));
        } else if (evt.id && evt.id === fullscreenRequest && evt.result?.bounds) {
          const {windowId,bounds} = evt.result;
          cdpSend('Browser.setWindowBounds',{windowId,bounds:{
            windowState:bounds.windowState==='fullscreen'?'normal':'fullscreen'
          }});
        } else if (evt.id && evt.id === cdpRegisterScriptMsgId && evt.result?.identifier) {
          cdpNewDocScriptId = evt.result.identifier;
        } else if (evt.method === 'Runtime.bindingCalled' && evt.params?.name === '__ytTvBridge') {
          if (!tvContexts.has(evt.params.executionContextId) || evt.params.payload.length>16384) return;
          const payload = JSON.parse(evt.params.payload || '{}');
          handleTvOverlayMessage(payload).catch(() => {});
        } else if(evt.method==='Page.navigatedWithinDocument' && evt.params?.frameId===cdpTargetId){
          tvPageActive=onTvPage(evt.params.url);
        } else if (evt.method === 'Page.frameNavigated' && !evt.params?.frame?.parentId) {
          tvPageActive=onTvPage(evt.params.frame.url);
          setTimeout(() => {
            const bootstrapScript = buildBootstrapOverlayScript();
            if (bootstrapScript) {
              cdpSend('Runtime.evaluate', { expression: bootstrapScript, silent: true });
            }
            pushCdpStateSync().catch(() => {});
          }, 500);
        }
      } catch {}
    });

    ws.on('close', () => {
      if (cdpWs === ws) cdpWs = null;
      cdpTargetId = '';
      cdpConnecting = false;
    });

    ws.on('error', () => {
      if (cdpWs === ws) cdpWs = null;
      cdpConnecting = false;
    });
  } catch {
    // Chrome CDP not ready yet
  } finally {
    if (!cdpWs || cdpWs.readyState !== WebSocket.OPEN) {
      cdpConnecting = false;
    }
  }
}

function startCdpBridgePoller() {
  if (cdpPollerTimer) clearInterval(cdpPollerTimer);
  cdpPollerTimer = setInterval(() => {
    pollCdpTargets().catch(() => {});
  }, 2000);
  pollCdpTargets().catch(() => {});
}

// ==========================================
// CUSTOM AUTOMATION ACTIONS & TRIGGER ENGINE
  // Tự động chạy tệp đã chọn khi âm lượng về 0 hoặc khi đánh thức TV
// ==========================================
const lastPicked=new Map<string,string>();
async function pickAutomationFile(): Promise<{ path: string; error?: string }> {
  if (process.platform !== 'win32') return { path: '', error: 'Chỉ hỗ trợ trên Windows.' };

  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    '$form = New-Object System.Windows.Forms.Form',
    '$form.TopMost = $true',
    '$form.ShowInTaskbar = $false',
    '$form.FormBorderStyle = "None"',
    '$form.Opacity = 0',
    '$form.Width = 1',
    '$form.Height = 1',
    '$form.StartPosition = "CenterScreen"',
    '$form.Show()',
    '$form.BringToFront()',
    '$form.Activate()',
    '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
    '$dlg.Title = "Chon file script hoac ung dung (.bat, .cmd, .exe, .ps1)"',
    '$dlg.Filter = "Batch & Scripts (*.bat;*.cmd;*.exe;*.ps1)|*.bat;*.cmd;*.exe;*.ps1|All Files (*.*)|*.*"',
    '$dlg.RestoreDirectory = $true',
    '$res = $dlg.ShowDialog($form)',
    '$form.Dispose()',
    'if ($res -eq [System.Windows.Forms.DialogResult]::OK) {',
    '  Write-Output $dlg.FileName',
    '}'
  ].join('\r\n');

  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');

  return new Promise((resolve) => {
    const ps = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );
    let stdout = '';
    let stderr = '';
    ps.stdout?.on('data', (d) => { stdout += d.toString('utf8'); });
    ps.stderr?.on('data', (d) => { stderr += d.toString('utf8'); });
    ps.on('close', (code) => {
      const picked = stdout.trim();
      if (picked) {
        resolve({ path: picked });
      } else if (code !== 0 && stderr.trim()) {
        resolve({ path: '', error: stderr.trim().split(/\r?\n/)[0] });
      } else {
        resolve({ path: '' });
      }
    });
    ps.on('error', (err) => {
      resolve({ path: '', error: err?.message || 'Không thể mở hộp thoại chọn file' });
    });
  });
}

async function runCustomAutomation(trigger: 'zero_volume' | 'wake', customCmd?: string): Promise<{ success: boolean; command?: string; error?: string; reason?: string }> {
  try {
    let cmd = customCmd;
    if (!cmd) {
      if (trigger === 'zero_volume') {
        cmd = await persistentStore.get('automation.onZeroVolume');
      } else if (trigger === 'wake') {
        cmd = await persistentStore.get('automation.onWake');
      }
    }
    if (typeof cmd === 'string' && cmd.trim()) {
      const trimmed = cmd.trim();
      if (trimmed.startsWith('tvpc-task:')) {
        const file=paired.taskFile(trimmed.slice('tvpc-task:'.length));
        if (!file) return {success:false,error:'Tác vụ không còn trong danh sách.'};
        await startTask(file,{time:Date.now(),name:path.basename(file),state:'Đang mở',output:''});
        return {success:true};
      }
      const unquoted = trimmed.replace(/^"|"$/g, '');
      // Paths are passed to the same fixed launcher as PC-approved tasks.
      await startTask(unquoted,{time:Date.now(),name:path.basename(unquoted),state:'Đang mở',output:''});
      return { success:true };
    }
  } catch (err: any) {
    console.error(`[Automation Trigger Exception]`, err);
    return { success: false, error: err.message };
  }
  return { success: false, reason: 'No command configured' };
}

async function handleVolumeAutomation(level: number, muted: boolean, reason: string) {
  if (muted) return;
  if (level === 0) {
    console.log(`[Volume Automation] Âm lượng về 0 -> Tự động hóa (${reason})`);
    const collapseSetting = await persistentStore.get('automation.collapseOnZeroVolume');
    const shouldCollapse = collapseSetting !== false; // Mặc định là true
    if (shouldCollapse) {
      await enterStandbyMode(`Âm lượng = 0 [${reason}]`);
    } else {
      // Dù không khép TV thì vẫn kích hoạt custom action
      await runCustomAutomation('zero_volume');
    }
  } else if (isStandby && level > 0) {
    console.log(`[Volume Automation] Tăng âm lượng > 0 -> Đánh thức TV (${reason})`);
    await exitStandbyMode(`Tăng âm lượng lên ${level}% [${reason}]`);
  }
}

async function enterStandbyMode(reason: string = 'Thao tác thủ công') {
  cancelAutoStandby();
  console.log(`[YouTube Cast Standby] Kích hoạt Chế độ chờ (Standby) [Lý do: ${reason}]. Thu nhỏ ẩn cửa sổ PC.`);
  isStandby = true;
  const pauseSetting = (await persistentStore.get('automation.pauseOnHide')) !== false;
  if (pauseSetting) {
    isVideoPlaying = false;
    sendToTvOverlay({ type: 'control', action: 'pauseForStandby' });
  }
  currentPositionSeconds = 0;
  if (LEGACY_LOUNGE_ENABLED) {
    ytPlayer.stop().catch(() => {});
  }
  broadcastStandbyState(true);
  broadcastControl({ action: 'standby' });
  await pushCdpStateSync();
  await minimizeKioskWindow();
  await runCustomAutomation('zero_volume');
}

async function exitStandbyMode(reason: string = 'Đánh thức / Bắt đầu phát', runWakeTask = true) {
  cancelAutoStandby();
  console.log(`[YouTube Cast Standby] Thoát Chế độ chờ -> Hiện ứng dụng [Lý do: ${reason}].`);
  isStandby = false;
  broadcastStandbyState(false);
  broadcastControl({ action: 'wake' });
  sendToTvOverlay({ type: 'control', action: 'resumeAfterWake' });
  await pushCdpStateSync();
  
  const restoreSetting = await persistentStore.get('automation.restoreOnWake');
  if (restoreSetting !== false) {
    await restoreKioskWindow();
  }
  if (runWakeTask) await runCustomAutomation('wake');
}

function broadcastVideo(videoData: typeof currentVideo) {
  const wasStandby = isStandby;
  cancelAutoStandby();
  isStandby = false;
  currentVideo = videoData;
  isVideoPlaying = videoData.isPlaying;
  lastVideoLoadTimestamp = Date.now();
  const message = JSON.stringify({
    type: 'cast_video',
    video: currentVideo,
    isStandby: false,
    volume: currentVolumeLevel,
    isMuted: isVolumeMuted,
    preferredQuality,
    subtitlesEnabled,
    subtitlesLang
  });
  connectedClients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
  if (wasStandby) {
    restoreKioskWindow().catch(() => {});
  }
}

function broadcastControl(controlData: any) {
  const message = JSON.stringify({ type: 'control', ...controlData });
  connectedClients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

function formatPairingCode(code: string): string {
  if (!code) return 'Đang tạo mã TV...';
  const clean = code.replace(/\s+/g, '');
  if (clean.length === 12) {
    return `${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6, 9)} ${clean.slice(9, 12)}`;
  }
  return clean;
}

function broadcastPairingCode(code: string) {
  const message = JSON.stringify({ 
    type: 'pairing_code', 
    pairingCode: formatPairingCode(code),
    rawCode: code 
  });
  connectedClients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// Fetch tiêu đề & thời lượng chuẩn xác của video từ YouTube chạy ngầm
async function resolveVideoMetadataAsync(videoId: string): Promise<{ duration: number; title: string }> {
  let dur = 0;
  let title = '';

  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (res.ok) {
      const html = await res.text();
      const mDur = html.match(/approxDurationMs...(\d+)/);
      if (mDur && mDur[1]) {
        dur = Math.round(parseInt(mDur[1], 10) / 1000);
      }
      const mTitle = html.match(/<title>([^<]+) - YouTube<\/title>/);
      if (mTitle && mTitle[1]) {
        title = mTitle[1].replace(/ - YouTube$/, '').trim();
      }
    }
  } catch {}

  // Dự phòng bằng oembed nếu chưa lấy được tiêu đề
  if (!title) {
    try {
      const oembedRes = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
      if (oembedRes.ok) {
        const oData = (await oembedRes.json()) as any;
        if (oData?.title) title = oData.title;
      }
    } catch {}
  }

  if (currentVideo.videoId === videoId) {
    if (title && (!currentVideo.title || currentVideo.title.startsWith('YouTube Video'))) {
      currentVideo.title = title;
      broadcastControl({ action: 'updateTitle', videoId, title });
    }

    if (dur > 0) {
      currentDurationVideoId = videoId;
      if (currentVideoDuration <= 0 || dur > currentVideoDuration) {
        currentVideoDuration = dur;
        currentSeekableEndTime = dur;
        lastNotifiedDuration = dur;
        console.log(`[Video Metadata] Đã tải thời lượng chuẩn từ YouTube cho (${videoId}): ${dur}s (${Math.floor(dur / 3600)}h ${Math.floor((dur % 3600) / 60)}m)`);
      }
      if (pendingDurationResolver) {
        const r = pendingDurationResolver;
        pendingDurationResolver = null;
        r(dur);
      }
      forceLoungeTimelineResync('Metadata duration resolved');
    }
  }

  return { duration: dur, title };
}

async function resolveVideoTitleAsync(videoId: string) {
  return resolveVideoMetadataAsync(videoId);
}

// ==========================================
// PERSISTENT DATA STORE (.yt-cast-store.json)
// Giữ nguyên screenId và deviceId qua các lần mở app để iPhone nhận diện tức thì ở lần bấm đầu tiên
// ==========================================
const STORE_FILE = path.resolve(__dirname, '.yt-cast-store.json');

class PersistentDataStore {
  map = new Map<string, any>();
  saveSettings(values: Record<string, unknown>) {
    const next = {...Object.fromEntries(this.map), ...values};
    const temp = STORE_FILE+'.tmp';
    fs.writeFileSync(temp,JSON.stringify(next,null,2),'utf8');
    fs.renameSync(temp,STORE_FILE);
    for (const [key,value] of Object.entries(values)) this.map.set(key,value);
  }
  constructor() {
    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          this.map.set(k, v);
        }
      }
    } catch {}
  }
  async get(key: string) {
    return this.map.get(key);
  }
  async set(key: string, val: any) {
    this.map.set(key, val);
    try {
      const obj: Record<string, any> = {};
      this.map.forEach((v, k) => { obj[k] = v; });
      fs.writeFileSync(STORE_FILE, JSON.stringify(obj, null, 2), 'utf8');
    } catch {}
  }
  setLogger() {}
}

// ==========================================
// FAST PLAYLIST REQUEST HANDLER
// Loại bỏ độ trễ 5-8s của Innertube.create() khi iPhone kết nối hoặc đổi bài
// ==========================================
class FastPlaylistRequestHandler {
  logger: any = null;
  setLogger(logger: any) {
    this.logger = logger;
  }
  reset() {}
  async getPreviousNextVideosAbortable(target: any, playlist: any, _abortSignal?: AbortSignal) {
    return this.getPreviousNextVideos(target, playlist);
  }
  async getPreviousNextVideos(target: any, playlist: any) {
    const ids: string[] = playlist?.videoIds || [];
    const idx = target?.context?.index !== undefined ? Number(target.context.index) : ids.indexOf(target?.id);
    const prevId = idx > 0 ? ids[idx - 1] : null;
    const nextId = idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null;
    return {
      previous: prevId ? { id: prevId, client: target.client, context: { playlistId: playlist.id, index: idx - 1 } } : null,
      next: nextId ? { id: nextId, client: target.client, context: { playlistId: playlist.id, index: idx + 1 } } : null
    };
  }
}

// ==========================================
// OFFICIAL YOUTUBE CAST PLAYER IMPLEMENTATION
// ==========================================
class WebCastPlayer extends Player {
  onBeforePlay(video: any, position: number) {
    console.log(`[Cast Player onBeforePlay] Chuẩn bị phát video mới: ${video.id}`);
    currentVideo.videoId = video.id;
    currentDurationVideoId = video.id;
    currentVideoDuration = 0;
    currentSeekableStartTime = 0;
    currentSeekableEndTime = 0;
    lastNotifiedDuration = 0;
    lastDurationNotifyTime = 0;
    currentPositionSeconds = Math.max(0, Math.floor(Number(position) || 0));
    positionLastUpdated = Date.now();
  }

  protected async doPlay(video: any, position: number): Promise<boolean> {
    const startSec = Math.max(0, Math.floor(Number(position) || 0));
    console.log(`[YouTube Cast Received from iPhone] Video ID: ${video.id}, Position: ${startSec}s`);

    // Tự động thoát Chế độ chờ và hiện lại cửa sổ TV full screen khi có video mới
    if (isStandby) {
      exitStandbyMode('Phát video Cast từ YouTube App');
    }

    currentPositionSeconds = startSec;
    positionLastUpdated = Date.now();
    lastSeekTimestamp = Date.now();
    isVideoPlaying = true;

    // Luôn đặt lại toàn bộ thời lượng và dải seek khi bắt đầu bất kỳ lượt phát mới nào để không bao giờ dính dữ liệu của video cũ
    currentDurationVideoId = video.id;
    currentVideoDuration = 0;
    currentSeekableStartTime = 0;
    currentSeekableEndTime = 0;
    lastDurationNotifyTime = 0;
    lastNotifiedDuration = 0;
    lastLoungeSyncPosition = startSec;
    lastLoungeSyncTime = Date.now();
    lastLoungeSyncPlaying = true;

    if (pendingDurationResolver) {
      const oldResolver = pendingDurationResolver;
      pendingDurationResolver = null;
      oldResolver(0);
    }

    const initialTitle = video.title || `YouTube Video (${video.id})`;
    broadcastVideo({
      videoId: video.id,
      title: initialTitle,
      isPlaying: true,
      startSeconds: startSec,
      timestamp: Date.now(),
      source: 'iPhone YouTube App'
    });

    // Kích hoạt ngay việc tải metadata (thời lượng thực & tiêu đề đầy đủ từ YouTube)
    const metaPromise = resolveVideoMetadataAsync(video.id);

    // Chờ tối đa 1600ms hoặc khi metadata / trình phát IFrame đã xác nhận xong duration thực
    if (currentVideoDuration <= 0 && connectedClients.size > 0) {
      await Promise.race([
        metaPromise,
        new Promise<number>((resolve) => {
          pendingDurationResolver = resolve;
          setTimeout(() => {
            if (pendingDurationResolver === resolve) {
              pendingDurationResolver = null;
              resolve(currentVideoDuration);
            }
          }, 1600);
        })
      ]);
    }

    lastLoungeSyncPosition = currentPositionSeconds;
    lastLoungeSyncTime = Date.now();
    lastLoungeSyncPlaying = isVideoPlaying;
    schedulePostLoadResyncs(video.id);

    return true;
  }

  protected async doPause(): Promise<boolean> {
    console.log('[YouTube Cast from iPhone] Pause command');
    if (isVideoPlaying) {
      currentPositionSeconds += (Date.now() - positionLastUpdated) / 1000;
      isVideoPlaying = false;
    }
    broadcastControl({ action: 'pause' });
    return true;
  }

  protected async doResume(): Promise<boolean> {
    console.log('[YouTube Cast from iPhone] Resume command');
    cancelAutoStandby();
    if (isStandby) {
      exitStandbyMode('iPhone Resume').catch(() => {});
    }
    positionLastUpdated = Date.now();
    isVideoPlaying = true;
    broadcastControl({ action: 'play' });
    return true;
  }

  protected async doStop(): Promise<boolean> {
    console.log('[YouTube Cast from iPhone] Stop/Transition command');
    isVideoPlaying = false;
    currentVideoDuration = 0;
    currentSeekableEndTime = 0;
    currentDurationVideoId = '';
    lastNotifiedDuration = 0;
    return true;
  }

  protected async doSeek(position: number): Promise<boolean> {
    let target = Math.max(0, Math.floor(Number(position) || 0));
    cancelAutoStandby();
    const maxSeek = Math.max(currentVideoDuration, currentSeekableEndTime);
    if (maxSeek > 0 && target > maxSeek) {
      target = maxSeek;
    }
    console.log(`[YouTube Cast Tua] iPhone yêu cầu tua tới: ${target}s (Duration: ${currentVideoDuration}s, SeekableEnd: ${currentSeekableEndTime}s)`);
    currentPositionSeconds = target;
    positionLastUpdated = Date.now();
    lastSeekTimestamp = Date.now();
    lastLoungeSyncPosition = target;
    lastLoungeSyncTime = Date.now();
    broadcastControl({ action: 'seekTo', value: target });
    if (currentVideo.videoId) {
      schedulePostLoadResyncs(currentVideo.videoId);
    }
    return true;
  }

  protected async doSetVolume(volume: { level: number; muted: boolean }): Promise<boolean> {
    console.log(`[YouTube Cast from iPhone] Set volume: ${volume.level}%, muted: ${volume.muted}`);
    // A Cast sender can announce full scale on load. Only the paired remote
    // can explicitly override the saved level for the current video.
    if(!volume.muted && Number.isFinite(volume.level)){
      const limit=volume.level>=100 ? currentVolumeLevel : Math.max(currentVolumeLevel,defaultVolume());
      currentVolumeLevel=Math.max(0,Math.min(limit,Math.round(volume.level)));
    }
    isVolumeMuted = Boolean(volume.muted);

    await handleVolumeAutomation(currentVolumeLevel, isVolumeMuted, 'iPhone YouTube Cast');

    if (volume.muted) {
      broadcastControl({ action: 'mute', volume:currentVolumeLevel, isMuted:true });
    } else {
      broadcastControl({ action: 'setVolume', value: currentVolumeLevel,volume:currentVolumeLevel,isMuted:false });
    }
    return true;
  }

  protected async doGetVolume() {
    return { level: currentVolumeLevel, muted: isVolumeMuted };
  }

  protected async doGetPosition(): Promise<number> {
    let current = currentPositionSeconds;
    if (isVideoPlaying && Date.now() - lastSeekTimestamp > 1200) {
      current += (Date.now() - positionLastUpdated) / 1000;
    }
    const maxDur = Math.max(currentVideoDuration, currentSeekableEndTime);
    if (maxDur > 0 && current > maxDur) {
      current = maxDur;
    }
    return Math.max(0, Math.floor(current));
  }

  protected async doGetDuration(): Promise<number> {
    if (currentDurationVideoId && currentVideo.videoId && currentDurationVideoId !== currentVideo.videoId) {
      return 0;
    }
    const effDur = Math.max(currentVideoDuration, currentSeekableEndTime);
    return effDur > 0 ? Math.round(effDur) : 0;
  }

  async getSeekableRange(): Promise<{ start: number; end: number }> {
    if (currentDurationVideoId && currentVideo.videoId && currentDurationVideoId !== currentVideo.videoId) {
      return { start: 0, end: 0 };
    }
    const effEnd = Math.max(currentVideoDuration, currentSeekableEndTime);
    return {
      start: 0,
      end: Math.max(0, Math.round(effEnd))
    };
  }
}

const ytPlayer = new WebCastPlayer();
const persistentStore = new PersistentDataStore();
currentVolumeLevel = defaultVolume();

// Khôi phục cài đặt độ phân giải, phụ đề và tên TV đã lưu
(async () => {
  const savedName = await persistentStore.get('tv.customDeviceName');
  if (typeof savedName === 'string' && savedName.trim()) {
    customDeviceName = savedName.trim();
  }
  const savedQuality = await persistentStore.get('tv.preferredQuality');
  if (typeof savedQuality === 'string' && savedQuality) {
    preferredQuality = savedQuality;
  }
  const savedSubs = await persistentStore.get('tv.subtitlesEnabled');
  if (typeof savedSubs === 'boolean') {
    subtitlesEnabled = savedSubs;
  }
  const savedSubsLang = await persistentStore.get('tv.subtitlesLang');
  if (typeof savedSubsLang === 'string' && savedSubsLang) {
    subtitlesLang = savedSubsLang;
  }
})();

// Lắng nghe sự kiện bật/tắt phụ đề trực tiếp từ nút CC trên ứng dụng YouTube của iPhone
ytPlayer.on('subtitlesTrack', async (evt: any) => {
  const payload = evt?.payload || {};
  const langCode = typeof payload.languageCode === 'string' ? payload.languageCode.trim() : '';
  const enabled = Boolean(langCode && langCode.toLowerCase() !== 'off' && langCode.toLowerCase() !== 'none');
  subtitlesEnabled = enabled;
  if (enabled && langCode) {
    subtitlesLang = langCode;
    await persistentStore.set('tv.subtitlesLang', subtitlesLang);
  }
  await persistentStore.set('tv.subtitlesEnabled', subtitlesEnabled);
  console.log(`[YouTube Cast Subtitles] Nhận lệnh Phụ đề từ iPhone: ${enabled ? `BẬT (${subtitlesLang})` : 'TẮT'}`);
  broadcastControl({
    action: 'setSubtitles',
    enabled: subtitlesEnabled,
    lang: subtitlesLang
  });
});

// ==========================================
// MULTI-MONITOR / DISPLAY SELECTION SYSTEM
// Cho phép chọn màn hình hiển thị (Màn hình chính / Màn hình phụ / TV) và tự động ghi nhớ cho các lần mở sau
// ==========================================
export interface DisplayInfo {
  id: number;
  deviceName: string;
  primary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

let cachedDisplays: DisplayInfo[] = [];
let preferredDisplayDeviceName: string = '';

function runPowerShellEncoded(psScript: string): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('');
    const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', '-'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });

    let stdout = '';
    ps.stdout.on('data', (d) => { stdout += d.toString(); });
    ps.on('close', () => { resolve(stdout.trim()); });
    ps.on('error', () => { resolve(''); });

    const scriptWithNewline = psScript.endsWith('\n') ? psScript : psScript + '\r\n';
    ps.stdin.write(scriptWithNewline);
    ps.stdin.end();
  });
}

async function detectDisplays(): Promise<DisplayInfo[]> {
  if (process.platform !== 'win32') {
    cachedDisplays = [{ id: 1, deviceName: 'DISPLAY1', primary: true, x: 0, y: 0, width: 1920, height: 1080 }];
    return cachedDisplays;
  }

  const ps = `
Add-Type -AssemblyName System.Windows.Forms
$screens = @([System.Windows.Forms.Screen]::AllScreens)
$result = @()
for ($i = 0; $i -lt $screens.Count; $i++) {
  $s = $screens[$i]
  $result += [PSCustomObject]@{
    id = $i + 1
    deviceName = $s.DeviceName
    primary = [bool]$s.Primary
    x = [int]$s.Bounds.X
    y = [int]$s.Bounds.Y
    width = [int]$s.Bounds.Width
    height = [int]$s.Bounds.Height
  }
}
$result | ConvertTo-Json -Compress
`;
  const out = await runPowerShellEncoded(ps);
  try {
    if (out) {
      const parsed = JSON.parse(out);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      if (arr.length > 0) {
        cachedDisplays = arr;
      }
    }
  } catch {}

  if (cachedDisplays.length === 0) {
    cachedDisplays = [{ id: 1, deviceName: '\\\\.\\DISPLAY1', primary: true, x: 0, y: 0, width: 1920, height: 1080 }];
  }
  return cachedDisplays;
}

async function getTargetDisplay(): Promise<DisplayInfo> {
  if (cachedDisplays.length === 0) {
    await detectDisplays();
  }
  if (!preferredDisplayDeviceName) {
    const saved = await persistentStore.get('tv.preferredDisplay');
    if (typeof saved === 'string' && saved) {
      preferredDisplayDeviceName = saved;
    }
  }
  if (preferredDisplayDeviceName) {
    const match = cachedDisplays.find(d => d.deviceName === preferredDisplayDeviceName);
    if (match) return match;
  }
  return cachedDisplays.find(d => d.primary) || cachedDisplays[0];
}

// Ghi tọa độ màn hình đã chọn vào Chrome Profile Preferences để Chrome mở đúng màn hình ngay từ đầu
function updateChromeProfilePlacement(display: DisplayInfo) {
  try {
    const tempDir = process.env.TEMP || os.tmpdir();
    const prefFile = path.join(tempDir, 'YouTubeTV_Profile', 'Default', 'Preferences');
    if (!fs.existsSync(prefFile)) return; // Tránh ghi đè file hỏng trước khi Chrome tự tạo profile chuẩn
    let prefs: any = {};
    try {
      prefs = JSON.parse(fs.readFileSync(prefFile, 'utf8'));
    } catch {
      return;
    }
    if (!prefs.browser) prefs.browser = {};
    prefs.browser.window_placement = {
      bottom: display.y + display.height,
      left: display.x,
      maximized: true,
      right: display.x + display.width,
      top: display.y,
      work_area_bottom: display.y + display.height,
      work_area_left: display.x,
      work_area_right: display.x + display.width,
      work_area_top: display.y
    };
    fs.writeFileSync(prefFile, JSON.stringify(prefs), 'utf8');
  } catch {}
}

async function isKioskRunning(): Promise<boolean> {
  if (process.platform !== 'win32') {
    return connectedClients.size > 0;
  }
  // 1. Kiểm tra nhanh & chính xác tuyệt đối qua TvWindowManager (quét cửa sổ & YouTubeTV_Profile trong 80ms)
  if (fs.existsSync(tvWindowManagerPath)) {
    return new Promise<boolean>((resolve) => {
      const proc = spawn(tvWindowManagerPath, ['status'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      let out = '';
      proc.stdout?.on('data', d => { out += d.toString(); });
      proc.on('close', () => {
        const hasWindow = out.includes('FOUND:') && !out.includes('FOUND:0');
        const hasProc = out.includes('PROCS:') && !out.includes('PROCS:0');
        resolve(hasWindow || hasProc);
      });
      proc.on('error', () => resolve(false));
      setTimeout(() => resolve(false), 1500);
    });
  }

  return connectedClients.size > 0;
}

function installedBrowser(){
  const candidates = [
    process.env['ProgramFiles'] ? path.join(process.env['ProgramFiles'], 'Google/Chrome/Application/chrome.exe') : '',
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe') : '',
    process.env['LOCALAPPDATA'] ? path.join(process.env['LOCALAPPDATA'], 'Google/Chrome/Application/chrome.exe') : '',
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe') : '',
    process.env['ProgramFiles'] ? path.join(process.env['ProgramFiles'], 'Microsoft/Edge/Application/msedge.exe') : '',
  ].filter(p => p && fs.existsSync(p));

  return candidates[0];
}

function openScreenPicker():Promise<void>{
  return new Promise((resolve,reject)=>{
    const browser=installedBrowser();
    if(!browser)return reject(Error('Chrome hoặc Edge chưa được cài.'));
    const child=spawn(browser,['--app=http://127.0.0.1:'+PORT+'/share'],{detached:true,stdio:'ignore'});
    child.once('error',reject);
    child.once('spawn',()=>{child.unref();resolve();});
  });
}

function launchKioskBrowser(display: DisplayInfo) {
  if (process.platform !== 'win32') return;
  updateChromeProfilePlacement(display);
  const tempDir = process.env.TEMP || os.tmpdir();
  const profileDir = path.join(tempDir, 'YouTubeTV_Profile');
  const commonArgs = [
    `--user-data-dir=${profileDir}`,
    '--profile-directory=Default',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=CalculateNativeWinOcclusion,ProfilePicker',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-session-crashed-bubble',
    `--user-agent=${TV_USER_AGENT}`,
    `--remote-debugging-port=${CDP_PORT}`,
    `--window-position=${display.x},${display.y}`,
    `--window-size=${display.width},${display.height}`,
    '--autoplay-policy=no-user-gesture-required',
    '--start-fullscreen',
    TV_URL
  ];
  const browserBin = installedBrowser() || 'chrome.exe';
  try {
    const child = spawn(browserBin, commonArgs, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch (err) {
    console.error('[Launch Kiosk Error]', err);
  }
}

// Di chuyển và đưa ngay lập tức cửa sổ TV Kiosk lên trên cùng màn hình (Foreground / Topmost) bằng Win32 API
async function moveKioskWindowToDisplay(display: DisplayInfo) {
  updateChromeProfilePlacement(display);
  if (process.platform !== 'win32') return;

  const ok = await runTvWindowManager('restore', display);
  if (ok) return;

  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class Win32TvForegrounder {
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

  public static List<IntPtr> FindWindows(int[] pids) {
    List<IntPtr> list = new List<IntPtr>();
    IntPtr hWinSta = OpenWindowStation("WinSta0", false, 0x037F);
    if (hWinSta != IntPtr.Zero) SetProcessWindowStation(hWinSta);
    IntPtr hDesk = OpenDesktop("Default", 0, false, 0x01FF);
    if (hDesk != IntPtr.Zero) SetThreadDesktop(hDesk);

    HashSet<int> pidSet = new HashSet<int>(pids);

    if (hDesk != IntPtr.Zero) {
      EnumDesktopWindows(hDesk, (hWnd, lParam) => {
        uint pid;
        GetWindowThreadProcessId(hWnd, out pid);
        StringBuilder sbCls = new StringBuilder(256);
        GetClassName(hWnd, sbCls, 256);
        string cls = sbCls.ToString();
        StringBuilder sbTitle = new StringBuilder(256);
        GetWindowText(hWnd, sbTitle, 256);
        string title = sbTitle.ToString();

        bool matchPid = pidSet.Contains((int)pid);
        bool matchTitle = title.Contains("YouTube TV") || title.Contains("YouTube-TV");
        bool matchCls = (cls == "Chrome_WidgetWin_1");

        if ((matchPid && matchCls) || (matchTitle && matchCls)) {
          if (!list.Contains(hWnd)) list.Add(hWnd);
        }
        return true;
      }, IntPtr.Zero);
    }

    EnumWindows((hWnd, lParam) => {
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      StringBuilder sbCls = new StringBuilder(256);
      GetClassName(hWnd, sbCls, 256);
      string cls = sbCls.ToString();
      StringBuilder sbTitle = new StringBuilder(256);
      GetWindowText(hWnd, sbTitle, 256);
      string title = sbTitle.ToString();

      bool matchPid = pidSet.Contains((int)pid);
      bool matchTitle = title.Contains("YouTube TV") || title.Contains("YouTube-TV");
      bool matchCls = (cls == "Chrome_WidgetWin_1");

      if ((matchPid && matchCls) || (matchTitle && matchCls)) {
        if (!list.Contains(hWnd)) list.Add(hWnd);
      }
      return true;
    }, IntPtr.Zero);

    return list;
  }

  public static void BringToFront(IntPtr hWnd, int x, int y, int w, int h) {
    if (hWnd == IntPtr.Zero) return;

    // 1. Chỉ gọi SW_RESTORE (9) khi cửa sổ thực sự đang bị thu nhỏ dưới Taskbar (IsIconic)
    if (IsIconic(hWnd)) {
      ShowWindow(hWnd, 9); // SW_RESTORE
    } else {
      ShowWindow(hWnd, 5); // SW_SHOW
    }

    // 2. Đưa lên đỉnh Z-order (HWND_TOPMOST = -1), không dùng SWP_FRAMECHANGED
    SetWindowPos(hWnd, new IntPtr(-1), x, y, w, h, 0x0040);

    // 3. Vượt qua cơ chế chặn chiếm tiêu điểm (Focus Stealing Prevention) của Windows bằng AttachThreadInput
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

    // 4. SwitchToThisWindow không dùng hiệu ứng Alt-Tab
    try {
      SwitchToThisWindow(hWnd, false);
    } catch {}

    // 5. Giải phóng về HWND_NOTOPMOST (-2) sau khi đã chiếm đỉnh để tránh lỗi full đen màn hình của DWM
    try {
      SetWindowPos(hWnd, new IntPtr(-2), x, y, w, h, 0x0040 | 0x0001 | 0x0002);
    } catch {}
  }
}
"@

$allPids = @(Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'chrome.exe' -or $_.Name -eq 'msedge.exe') -and $_.CommandLine -like '*YouTubeTV_Profile*' } | Select-Object -ExpandProperty ProcessId)
if ($allPids.Count -gt 0) {
  $targetHwnds = [Win32TvForegrounder]::FindWindows([int[]]$allPids)
  foreach ($h in $targetHwnds) {
    [Win32TvForegrounder]::BringToFront($h, ${display.x}, ${display.y}, ${display.width}, ${display.height})
  }

  # Fallback nếu FindWindows không khớp class
  if ($targetHwnds.Count -eq 0) {
    foreach ($pidVal in $allPids) {
      $pr = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
      if ($pr -and $pr.MainWindowHandle -ne 0) {
        [Win32TvForegrounder]::BringToFront($pr.MainWindowHandle, ${display.x}, ${display.y}, ${display.width}, ${display.height})
      }
    }
  }
}
`;
  await runPowerShellEncoded(ps);
}

// Chuẩn hóa mọi bản tin setPlaylist / updatePlaylist từ iPhone để:
// 1. Khi vuốt xuống tìm kiếm và chọn video đơn lẻ (không có listId hoặc currentIndex), video luôn tự phát ngay lập tức
// 2. Không bao giờ bị xóa danh sách phát (playlistCleared) làm mất mini-player trên iPhone
const origUpdateByMessage = ytPlayer.queue.updateByMessage.bind(ytPlayer.queue);
ytPlayer.queue.updateByMessage = async (message: any, client: any) => {
  const p = message?.payload || {};
  console.log(`[Lounge Queue Message] ${message?.name}:`, JSON.stringify(p));

  let eventVideoId: string | undefined;
  let eventType: string | undefined;
  if (p.eventDetails) {
    try {
      const ed = typeof p.eventDetails === 'string' ? JSON.parse(p.eventDetails) : p.eventDetails;
      eventVideoId = ed?.videoId;
      eventType = ed?.eventType;
    } catch {}
  }

  const videoIdsList = p.videoIds ? String(p.videoIds).split(',').filter(Boolean) : [];
  const resolvedVideoId = p.videoId || eventVideoId || videoIdsList[0] || '';

  if (message?.name === 'setPlaylist') {
    if (resolvedVideoId) {
      if (isStandby) {
        exitStandbyMode('Nhận video mới từ setPlaylist');
      }
      p.videoId = resolvedVideoId;
      if (!p.videoIds || !videoIdsList.includes(resolvedVideoId)) {
        p.videoIds = resolvedVideoId;
      }
      if (!p.listId) {
        p.listId = ytPlayer.queue.id || `PPSV_${resolvedVideoId}`;
      }
      const updatedList = String(p.videoIds).split(',').filter(Boolean);
      if (p.currentIndex === undefined || p.currentIndex === null || p.currentIndex === '') {
        const idx = updatedList.indexOf(resolvedVideoId);
        p.currentIndex = String(idx >= 0 ? idx : 0);
      }
    } else if (!p.listId && ytPlayer.queue.current?.id) {
      // Giữ lại video đang phát nếu iPhone gửi gói rỗng khi người dùng vuốt thu nhỏ
      p.videoId = ytPlayer.queue.current.id;
      p.videoIds = ytPlayer.queue.videoIds.length > 0 ? ytPlayer.queue.videoIds.join(',') : ytPlayer.queue.current.id;
      p.listId = ytPlayer.queue.id || `PPSV_${ytPlayer.queue.current.id}`;
      p.currentIndex = String(ytPlayer.queue.current.context?.index ?? 0);
    }

    const res = await origUpdateByMessage(message, client);

    // Chỉ dùng fallback nếu origUpdateByMessage không gán được queue.current (tránh gọi play() 2 lần gây lỗi tua video)
    if (resolvedVideoId && !ytPlayer.queue.current) {
      console.log(`[Queue Fallback] queue.current trống, chủ động kích hoạt phát video mới: ${resolvedVideoId}`);
      const updatedIds = ytPlayer.queue.videoIds;
      const idx = updatedIds.indexOf(resolvedVideoId);
      const newTarget = {
        id: resolvedVideoId,
        client,
        context: {
          playlistId: p.listId || ytPlayer.queue.id || `PPSV_${resolvedVideoId}`,
          index: idx >= 0 ? idx : (Number(p.currentIndex) || 0)
        }
      };
      await ytPlayer.play(newTarget, parseInt(p.currentTime, 10) || 0);
    }
    return res;
  } else if (message?.name === 'updatePlaylist') {
    if (isStandby && resolvedVideoId) {
      exitStandbyMode('Nhận video mới từ updatePlaylist');
    }
    if (!p.listId && (p.videoIds || resolvedVideoId || ytPlayer.queue.id)) {
      p.listId = ytPlayer.queue.id || `PPSV_${resolvedVideoId || currentVideo.videoId}`;
    }
    if (!p.videoIds && resolvedVideoId) {
      p.videoIds = resolvedVideoId;
    }

    // Nếu người dùng chọn phát một video mới trong danh sách chờ (VIDEO_SELECTED)
    if (eventType === 'VIDEO_SELECTED' && eventVideoId) {
      exitStandbyMode('Nhận VIDEO_SELECTED từ updatePlaylist');
      await origUpdateByMessage(message, client);
      const updatedIds = ytPlayer.queue.videoIds;
      const idx = updatedIds.indexOf(eventVideoId);
      const selectedVideo = {
        id: eventVideoId,
        client,
        context: {
          playlistId: p.listId || ytPlayer.queue.id || `PPSV_${eventVideoId}`,
          index: idx >= 0 ? idx : 0
        }
      };
      await ytPlayer.play(selectedVideo, 0);
      return;
    }
  }

  return await origUpdateByMessage(message, client);
};

const ytReceiver = new YouTubeCastReceiver(ytPlayer, {
  device: {
    name: DEVICE_NAME,
    screenName: DEVICE_NAME
  },
  dial: {
    corsAllowOrigins: true,
    bindToAddresses: [getLocalIpAddress()]
  } as any,
  app: {
    enableAutoplayOnConnect: true,
    playlistRequestHandler: new FastPlaylistRequestHandler() as any,
    resetPlayerOnDisconnectPolicy: Constants.RESET_PLAYER_ON_DISCONNECT_POLICIES.ALL_EXPLICITLY_DISCONNECTED
  },
  dataStore: persistentStore as any,
  logLevel: 'warn'
});

// Khởi tạo nhận diện màn hình và cấu hình vị trí cửa sổ đã lưu ngay khi bật server
detectDisplays().then(() => getTargetDisplay()).then((target) => {
  updateChromeProfilePlacement(target);
  console.log(`[Display Manager] Màn hình khởi động đã chọn: Màn hình ${target.id} (${target.deviceName}) [${target.x},${target.y} ${target.width}x${target.height}]`);
}).catch(() => {});

ytReceiver.on('senderConnect', async (sender: any) => {
  const senderName = sender?.name || 'iPhone';
  console.log(`[YouTube Cast] Connected to sender: ${senderName}. Kích hoạt đưa cửa sổ TV lên trên cùng màn hình!`);
  broadcastControl({ action: 'senderConnected', senderName });
  // Đưa ngay cửa sổ TV lên trên cùng màn hình và thoát chế độ ẩn khi điện thoại kết nối lại
  await exitStandbyMode(`Điện thoại kết nối lại (${senderName})`);
});

ytReceiver.on('senderDisconnect', (sender: any, implicit?: boolean) => {
  const senderName = sender?.name || 'Thiết bị';
  console.log(`[YouTube Cast] Sender disconnected: ${senderName} (implicit: ${implicit})`);
  // GIỮ NGUYÊN VIDEO ĐANG CHẠY: Rớt connect vẫn cho phép video tiếp tục chạy bình thường trên TV!
  // Tuyệt đối không dừng video và không ẩn TV khi mất kết nối từ điện thoại.
});

// Only the receiver reports player state. Rebuild commands before forwarding.
function remoteControl(input:any) {
  if (input?.type!=='control') return;
  const {action,value,enabled,lang}=input;
  if(action==='tvSearch' && typeof value==='string' && value.trim() && value.length<=120 && !/[\uD800-\uDFFF]/u.test(value))
    return {type:'control',action,value:value.trim()};
  if(action==='tvKey' && tvKey(value))return {type:'control',action,value};
  if (['play','pause','mute','unMute','toggleFullscreen','resync','dismissPanels','tvHome'].includes(action))
    return {type:'control',action};
  if ((action==='setVolume' && Number.isInteger(value) && value>=0 && value<=100) ||
      (action==='seekRelative' && [-30,-10,10,30].includes(value)) ||
      (action==='setQuality' && ['auto','large','hd720','hd1080','highres'].includes(value)))
    return {type:'control',action,value};
  if (action==='setSubtitles' && typeof enabled==='boolean' && ['vi','en'].includes(lang))
    return {type:'control',action,enabled,lang};
}

// WebSocket connection for the TV screen and iPhone Remote
wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
  if (!isLoopback(req)) remoteSockets.set(ws, req);
  ws.once('close', () => remoteSockets.delete(ws));
  ws.on('error', () => ws.terminate());
  let since = Date.now(), messages = 0;
  connectedClients.add(ws);
  ws.send(JSON.stringify({ 
    type: 'cast_video', 
    video: currentVideo,
    isStandby,
    pairingCode: formatPairingCode(realPairingCode),
    volume: currentVolumeLevel,
    isMuted: isVolumeMuted,
    preferredQuality,
    subtitlesEnabled,
    subtitlesLang
  }));

  // A monitoring connection must not reposition the kiosk over a camera window.
  if (LEGACY_LOUNGE_ENABLED && !isStandby && isLoopback(req)) {
    getTargetDisplay().then((target) => {
      moveKioskWindowToDisplay(target).catch(() => {});
    }).catch(() => {});
  }

  ws.on('message', async (raw: Buffer | string) => {
    if (remoteSockets.has(ws) && !paired.allowed(req)) return ws.close(1008);
    if (Date.now() - since > 1000) { since = Date.now(); messages = 0; }
    if (++messages > 100) return ws.close(1008, 'Slow down');
    try {
      let data = JSON.parse(raw.toString());
      if (remoteSockets.has(ws)) {
        data=remoteControl(data);
        if (!data) return;
      }

      // Đồng bộ thời gian thực (position, duration, seekableStart, seekableEnd, playerState) từ YouTube IFrame Player trên PC gửi về
      if (data.type === 'player_sync') {
        if (data.videoId && data.videoId !== currentVideo.videoId) {
          return;
        }
        // Chặn tuyệt đối dữ liệu tồn đọng từ video cũ nếu YouTube IFrame trên PC chưa kịp chuyển sang video mới
        if (data.verifiedVideoId && data.verifiedVideoId !== currentVideo.videoId) {
          return;
        }

        let shouldNotifyLounge = Boolean(data.forceResync);
        let durationChanged = false;

        currentSeekableStartTime = 0;
        const incomingSeekEnd = typeof data.seekableEnd === 'number' && data.seekableEnd > 0 ? Math.round(data.seekableEnd) : 0;
        const incomingDur = typeof data.duration === 'number' && data.duration > 0 ? Math.round(data.duration) : 0;

        // Cập nhật vị trí giây thực tế (bỏ qua trong 1.2s đầu sau khi người dùng vừa bấm tua để tránh giật ngược)
        if (typeof data.position === 'number' && data.position >= 0) {
          if (data.forceResync || Date.now() - lastSeekTimestamp > 1200) {
            // Tính độ lệch thực tế (drift) giữa đồng hồ dự đoán trên iPhone và giây phát thực trên PC
            const iphonePredictedPos = lastLoungeSyncPlaying
              ? lastLoungeSyncPosition + (Date.now() - lastLoungeSyncTime) / 1000
              : lastLoungeSyncPosition;
            const drift = Math.abs(data.position - iphonePredictedPos);

            currentPositionSeconds = data.position;
            positionLastUpdated = Date.now();

            // Nếu đồng hồ trên iPhone lệch >= 1.5s so với video thực trên PC, hoặc sau mỗi 4s định kỳ -> ép đồng bộ lại ngay
            if (drift >= 1.5 || Date.now() - lastLoungeSyncTime >= 4000) {
              shouldNotifyLounge = true;
            }
          }
        }

        // Cập nhật thời lượng thực (không dùng Math.max tích lũy qua nhiều bài để tránh kẹt duration của video dài trước đó)
        const nextDur = Math.max(incomingDur, incomingSeekEnd);
        if (nextDur > 0) {
          // Bảo vệ: Chỉ cập nhật nếu backend chưa có duration hoặc client phát hiện duration lớn hơn (tránh bị gói tin lẻ/chương/tồn đọng nhỏ hơn ghi đè)
          if (currentVideoDuration <= 0 || nextDur > currentVideoDuration) {
            currentVideoDuration = nextDur;
            currentSeekableEndTime = nextDur;
            currentDurationVideoId = currentVideo.videoId;
          }

          const isLiveTick = lastNotifiedDuration > 0 && Math.abs(currentVideoDuration - lastNotifiedDuration) <= 3;
          if (
            lastNotifiedDuration === 0 ||
            (!isLiveTick && Math.abs(currentVideoDuration - lastNotifiedDuration) >= 1) ||
            (isLiveTick && Math.abs(currentVideoDuration - lastNotifiedDuration) >= 15 && Date.now() - lastDurationNotifyTime > 10000)
          ) {
            durationChanged = true;
            shouldNotifyLounge = true;
            lastNotifiedDuration = currentVideoDuration;
            lastDurationNotifyTime = Date.now();
            console.log(`[Player Sync] Đã đồng bộ thời lượng thực của video (${currentVideo.videoId}): ${currentVideoDuration}s (pos=${Math.floor(currentPositionSeconds)}s)`);
          }

          if (pendingDurationResolver) {
            const r = pendingDurationResolver;
            pendingDurationResolver = null;
            r(currentVideoDuration);
          }
        }

        // Đồng bộ trạng thái Đang phát / Tạm dừng / Kết thúc từ trình phát YouTube
        if (typeof data.playerState === 'number') {
          if (data.playerState === 1) {
            cancelAutoStandby();
            if (!isVideoPlaying) {
              isVideoPlaying = true;
              positionLastUpdated = Date.now();
              shouldNotifyLounge = true;
            }
          } else if (data.playerState === 2 && isVideoPlaying && Date.now() - lastSeekTimestamp > 1200) {
            isVideoPlaying = false;
            shouldNotifyLounge = true;
          } else if (data.playerState === 0) {
            // Video kết thúc: Chỉ xử lý khi video đã phát ổn định (> 2.5s từ lúc nạp bài)
            if (!isStandby && Date.now() - lastVideoLoadTimestamp > 2500) {
              isVideoPlaying = false;
              currentVideo.isPlaying = false;
              const queueIds = ytPlayer.queue.videoIds || [];
              const curIdx = queueIds.indexOf(currentVideo.videoId);
              const hasNextInQueue = queueIds.length > 1 && curIdx >= 0 && curIdx < queueIds.length - 1;
              if (hasNextInQueue) {
                console.log(`[Player Sync] Video (${currentVideo.videoId}) kết thúc -> Tự động phát bài tiếp theo trong hàng đợi...`);
                ytPlayer.next().catch(() => {});
              } else if (!autoStandbyTimer) {
                console.log(`[Player Sync] Video (${currentVideo.videoId}) đã kết thúc và không còn bài tiếp theo. Tự động về Chế độ chờ sau 1s...`);
                ytPlayer.stop().catch(() => {});
                scheduleAutoStandby('Hết video và không có bài tiếp theo', 1000);
              }
            }
            return;
          }
        }

        // Báo cho ứng dụng YouTube trên iPhone cập nhật thanh thời gian & tổng thời lượng chính xác (gửi nguyên khối NowPlaying + OnStateChange, không dùng trạng thái LOADING giả)
        if (
          currentVideoDuration > 0 &&
          (durationChanged || data.forceResync || (Date.now() - lastSeekTimestamp > 1200 && shouldNotifyLounge && Date.now() - lastExternalNotifyTime > 700))
        ) {
          lastExternalNotifyTime = Date.now();
          lastLoungeSyncPosition = currentPositionSeconds;
          lastLoungeSyncTime = Date.now();
          lastLoungeSyncPlaying = isVideoPlaying;
          const targetStatus = isVideoPlaying
            ? Constants.PLAYER_STATUSES.PLAYING
            : Constants.PLAYER_STATUSES.PAUSED;
          if (ytPlayer.status === Constants.PLAYER_STATUSES.PLAYING || ytPlayer.status === Constants.PLAYER_STATUSES.PAUSED || ytPlayer.status === Constants.PLAYER_STATUSES.LOADING) {
            await (ytPlayer as any).notifyExternalStateChange(targetStatus, true).catch(() => {});
          }
        }
        return;
      }

      if (data.type === 'video_ended') {
        if (!isStandby && Date.now() - lastVideoLoadTimestamp > 2500) {
          if (!data.videoId || data.videoId === currentVideo.videoId) {
            isVideoPlaying = false;
            currentVideo.isPlaying = false;
            const queueIds = ytPlayer.queue.videoIds || [];
            const curIdx = queueIds.indexOf(currentVideo.videoId);
            const hasNextInQueue = queueIds.length > 1 && curIdx >= 0 && curIdx < queueIds.length - 1;
            if (hasNextInQueue) {
              console.log(`[Video Ended] Video (${currentVideo.videoId}) kết thúc -> Tự động phát bài tiếp theo trong hàng đợi...`);
              ytPlayer.next().catch(() => {});
            } else if (!autoStandbyTimer) {
              console.log(`[Video Ended] Video (${currentVideo.videoId}) đã kết thúc -> Tự động về Chế độ chờ sau 1s...`);
              ytPlayer.stop().catch(() => {});
              scheduleAutoStandby('Hết video và không có bài tiếp theo', 1000);
            }
          }
        }
        return;
      }

      if (data.type === 'standby' || (data.type === 'control' && data.action === 'standby')) {
        await enterStandbyMode('Yêu cầu từ Remote/Client');
        return;
      }

      if (data.type === 'wake' || (data.type === 'control' && data.action === 'wake')) {
        await exitStandbyMode('Yêu cầu từ Remote/Client');
        return;
      }

      if (data.type === 'control') {
        const relativeSeek = data.action==='seekRelative' && typeof data.value==='number' ? data.value : null;
        const hasCdpOverlay = !LEGACY_LOUNGE_ENABLED && Boolean(cdpWs && cdpWs.readyState === WebSocket.OPEN);
        if(data.action==='tvKey'||data.action==='tvSearch'){
          if(!hasCdpOverlay || !tvPageActive || isStandby){
            ws.send(JSON.stringify({type:'navigationError',error:'Hãy bật YouTube TV trên PC trước khi dùng phím điều hướng.'}));
            return;
          }
          if(data.action==='tvSearch'){
            const search=remoteControl(data);
            if(search)sendToTvOverlay(search);
          }else pressTvKey(data.value,cdpSend);
          return;
        }
        if (data.action==='dismissPanels' || data.action==='tvHome') {
          if (!hasCdpOverlay) {
            ws.send(JSON.stringify({type:'navigationError',error:'Hãy bật YouTube TV trên PC trước.'}));
            return;
          }
          paired.dismissPin();
          if(data.action==='tvHome' && isStandby) await exitStandbyMode('Remote Home');
          if(data.action==='tvHome')cdpSend('Page.bringToFront');
          sendToTvOverlay({type:'control',action:data.action});
          return;
        }
        if (data.action === 'setVolume' && typeof data.value === 'number') {
          currentVolumeLevel = Math.max(0, Math.min(100, Math.round(data.value)));
          isVolumeMuted = false;
          // Trong chế độ CDP Overlay, để overlay chạy đếm ngược an toàn 1.5s rồi mới gửi 'volume_zero'
          if (!hasCdpOverlay || currentVolumeLevel > 0) {
            handleVolumeAutomation(currentVolumeLevel, false, 'Remote WebSocket');
          }
        } else if (data.action === 'mute') {
          isVolumeMuted = true;
        } else if (data.action === 'unMute') {
          isVolumeMuted = false;
        } else if (data.action === 'seekRelative' && typeof data.value === 'number') {
          let basePos = currentPositionSeconds;
          if (isVideoPlaying && Date.now() - lastSeekTimestamp > 1200) {
            basePos += (Date.now() - positionLastUpdated) / 1000;
          }
          let target = Math.max(0, Math.round(basePos + data.value));
          const maxDur = Math.max(currentVideoDuration, currentSeekableEndTime);
          if (maxDur > 0 && target > maxDur) {
            target = Math.max(0, maxDur - 1);
          }
          currentPositionSeconds = target;
          positionLastUpdated = Date.now();
          lastSeekTimestamp = Date.now();
          lastLoungeSyncPosition = target;
          lastLoungeSyncTime = Date.now();
          data.action = 'seekTo';
          data.value = target;
          (ytPlayer as any).notifyExternalStateChange(undefined, true).catch(() => {});
          if (currentVideo.videoId) {
            schedulePostLoadResyncs(currentVideo.videoId);
          }
        } else if (data.action === 'seekTo' && typeof data.value === 'number') {
          const target = Math.max(0, Math.floor(data.value));
          currentPositionSeconds = target;
          positionLastUpdated = Date.now();
          lastSeekTimestamp = Date.now();
          lastLoungeSyncPosition = target;
          lastLoungeSyncTime = Date.now();
          (ytPlayer as any).notifyExternalStateChange(undefined, true).catch(() => {});
          if (currentVideo.videoId) {
            schedulePostLoadResyncs(currentVideo.videoId);
          }
        } else if (data.action === 'resync') {
          sendToTvOverlay({type:'control',action:'requestSync'});
          broadcastControl({ action: 'requestSync' });
          setTimeout(() => {
            forceLoungeTimelineResync('Manual / Remote Resync').catch(() => {});
          }, 150);
          return;
        } else if (data.action === 'setQuality' && typeof data.value === 'string') {
          preferredQuality = data.value;
          persistentStore.set('tv.preferredQuality', preferredQuality).catch(() => {});
          console.log(`[Player Settings] Đã chỉnh độ phân giải ưu tiên: ${preferredQuality}`);
        } else if (data.action === 'setSubtitles') {
          subtitlesEnabled = Boolean(data.enabled);
          if (typeof data.lang === 'string' && data.lang) {
            subtitlesLang = data.lang;
            persistentStore.set('tv.subtitlesLang', subtitlesLang).catch(() => {});
          }
          persistentStore.set('tv.subtitlesEnabled', subtitlesEnabled).catch(() => {});
          console.log(`[Player Settings] Đã chỉnh phụ đề: ${subtitlesEnabled ? `BẬT (${subtitlesLang})` : 'TẮT'}`);
        } else if (data.action === 'toggleSubtitles') {
          subtitlesEnabled = !subtitlesEnabled;
          if (typeof data.lang === 'string' && data.lang) {
            subtitlesLang = data.lang;
            persistentStore.set('tv.subtitlesLang', subtitlesLang).catch(() => {});
          }
          persistentStore.set('tv.subtitlesEnabled', subtitlesEnabled).catch(() => {});
          data.action = 'setSubtitles';
          data.enabled = subtitlesEnabled;
          data.lang = subtitlesLang;
          console.log(`[Player Settings] Chuyển đổi phụ đề: ${subtitlesEnabled ? `BẬT (${subtitlesLang})` : 'TẮT'}`);
        }

        if (hasCdpOverlay && data.action==='toggleFullscreen') {
          fullscreenRequest=cdpSend('Browser.getWindowForTarget',{targetId:cdpTargetId});
        }
        if (hasCdpOverlay && data.action==='setSubtitles') {
          sendToTvOverlay({type:'control', action:'setSubtitles', enabled:subtitlesEnabled, lang:subtitlesLang});
        }
        if (['setVolume','mute','unMute'].includes(data.action)) {
          data.volume=currentVolumeLevel;
          data.isMuted=isVolumeMuted;
        }
        // Forward control commands to TV screen, CDP overlay & remotes
        if (['setVolume', 'volumeUp', 'volumeDown', 'mute', 'unMute', 'toggleMute', 'play', 'pause', 'togglePlay', 'seekRelative', 'seekTo', 'setQuality'].includes(data.action)) {
          sendToTvOverlay({ type: 'control', action: relativeSeek !== null ? 'seekRelative' : data.action,
            value: relativeSeek ?? data.value ?? data.volume ?? data.offset });
        }
        connectedClients.forEach(client => {
          if (client !== ws && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
          }
        });
      } else if (data.type === 'cast') {
        const vid = data.videoId;
        if (vid) {
          currentVideoDuration = 0;
          currentSeekableStartTime = 0;
          currentSeekableEndTime = 0;
          lastDurationNotifyTime = 0;
          lastNotifiedDuration = 0;
          lastSeekTimestamp = 0;
          currentPositionSeconds = 0;
          positionLastUpdated = Date.now();
          sendToTvOverlay({ type: 'control', action: 'castVideo', videoId: vid });
          broadcastVideo({
            videoId: vid,
            title: data.title || `Video YouTube (${vid})`,
            isPlaying: true,
            startSeconds: 0,
            timestamp: Date.now(),
            source: 'iPhone Remote Control'
          });
        }
      }
    } catch {}
  });

  ws.on('close', () => {
    connectedClients.delete(ws);
  });
});

const pairingService = ytReceiver.getPairingCodeRequestService();
pairingService.on('response', (code: string) => {
  console.log(`[YouTube Official TV Code]: ${code}`);
  realPairingCode = code;
  broadcastPairingCode(code);
});

pairingService.on('error', (err: any) => {
  console.log('[YouTube Pairing Code Error]:', err.message);
  // Auto restart pairing service if it stopped
  setTimeout(() => {
    try { pairingService.start(); } catch {}
  }, 5000);
});

// ==========================================
// HYBRID DIAL/SSDP SERVER (Wi-Fi Auto-Discovery cho Official YouTube TV)
// Giúp app YouTube trên iPhone/Android tự quét thấy PC trên mạng LAN
// ==========================================
const DIAL_PORT = Number(process.env.DIAL_PORT) || 3000;
let dialHttpServer: http.Server | null = null;
let dialInstance: any = null;
let isDialRunning = false;

function attachDialSsdpHandlers(dialSrv: any, deviceLabel: string, bindIp: string) {
  const peer = dialSrv?.ssdpPeer;
  if (!peer || typeof peer.on !== 'function') return;

  let retriesLeft = 25;
  peer.on('error', (err: any) => {
    if (err?.code === 'EACCES' && retriesLeft > 0) {
      retriesLeft--;
      try { peer.close(); } catch {}
      setTimeout(() => {
        if (!dialInstance || dialInstance !== dialSrv) return;
        try {
          peer.start();
        } catch {}
      }, 30);
      return;
    }
    console.warn(`[Hybrid DIAL SSDP] Cảnh báo socket (${bindIp}): ${err?.message || err}`);
  });

  peer.on('ready', () => {
    isDialRunning = true;
    console.log(`[Hybrid DIAL] Đang phát sóng Wi-Fi "${deviceLabel}" trên ${bindIp}:${DIAL_PORT}/ytcr`);
  });
}

async function startHybridDialServer() {
  if (isDialRunning) return;
  try {
    const dialLib = await loadPeerDial();
    if (!dialLib || typeof dialLib.Server !== 'function') {
      console.warn('[Hybrid DIAL] Không tìm thấy thư viện @patrickkfkan/peer-dial — bỏ qua DIAL/SSDP (vẫn dùng được mã TV & QR Remote).');
      isDialRunning = false;
      return;
    }

    let appPid = await persistentStore.get('app.pid');
    if (typeof appPid !== 'string' || !appPid.trim()) {
      appPid = randomUUID();
      await persistentStore.set('app.pid', appPid);
    }

    const dialApp = express();
    const bindIp = getLocalIpAddress();
    dialApp.disable('x-powered-by');
    dialApp.use((req, res, next) => {
      if (!validClient(req, false) && req.get('origin') !== 'https://www.youtube.com')
        return res.sendStatus(403);
      const address = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
      if (!isLoopback(req) && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address))
        return res.sendStatus(403);
      next();
    });
    const deviceLabel = getEffectiveDeviceName();

    dialInstance = new dialLib.Server({
      expressApp: dialApp,
      port: DIAL_PORT,
      host: bindIp,
      corsAllowOrigins: true,
      prefix: '/ytcr',
      friendlyName: deviceLabel,
      manufacturer: 'YouTube TV PC',
      modelName: 'Windows Receiver',
      bindToAddresses: [bindIp],
      delegate: {
        getApp: (appName: string) => {
          if (appName === 'YouTube') {
            return {
              name: 'YouTube',
              state: 'running',
              allowStop: false,
              pid: appPid
            } as any;
          }
          return undefined as any;
        },
        launchApp: (_appName: string, launchData: string, callback: (pid: string) => void) => {
          console.log('[Hybrid DIAL] Nhận lệnh kết nối Cast từ điện thoại');
          // DIAL discovery and launch do not carry a paired remote session.
          exitStandbyMode('DIAL Cast từ điện thoại', false).catch(() => {});
          if (launchData && typeof launchData === 'string' && launchData.trim()) {
            const cleanLaunch = launchData.trim().replace(/^\?/, '');
            const targetUrl = `https://www.youtube.com/tv?${cleanLaunch}`;
            if (cdpWs && cdpWs.readyState === WebSocket.OPEN) {
              cdpSend('Page.navigate', { url: targetUrl });
            }
          }
          callback(appPid);
        },
        stopApp: (_appName: string, _pid: string, callback?: (stopped: boolean) => void) => {
          if (typeof callback === 'function') callback(false);
        }
      }
    } as any);

    attachDialSsdpHandlers(dialInstance, deviceLabel, bindIp);

    await new Promise<void>((resolve) => {
      const httpSrv = http.createServer(dialApp);
      dialHttpServer = httpSrv;
      httpSrv.on('error', (err: any) => {
        console.warn(`[Hybrid DIAL] Không thể mở cổng DIAL ${DIAL_PORT}: ${err?.message || err}`);
        dialHttpServer = null;
        dialInstance = null;
        isDialRunning = false;
        resolve();
      });
      httpSrv.listen(DIAL_PORT, bindIp, () => {
        try {
          dialInstance.start();
          isDialRunning = true;
        } catch (err: any) {
          console.warn(`[Hybrid DIAL] Lỗi khởi chạy SSDP:`, err?.message || err);
        }
        resolve();
      });
    });
  } catch (err: any) {
    console.warn('[Hybrid DIAL] Lỗi khởi tạo:', err?.message || err);
    isDialRunning = false;
  }
}

async function stopHybridDialServer() {
  try {
    if (dialInstance) {
      dialInstance.stop();
    }
  } catch {}
  dialInstance = null;
  if (dialHttpServer) {
    try {
      dialHttpServer.close();
    } catch {}
    dialHttpServer = null;
  }
  isDialRunning = false;
  await new Promise(r => setTimeout(r, 150));
}

// Start YouTube Cast receiver services
async function initCastReceiver() {
  const savedName = await persistentStore.get('tv.customDeviceName');
  if (typeof savedName === 'string' && savedName.trim()) {
    customDeviceName = savedName.trim();
  }
  if (!LEGACY_LOUNGE_ENABLED) {
    console.log('[Official TV Mode] Đang chạy chế độ YouTube TV Chính Chủ (https://www.youtube.com/tv) + CDP Bridge + Hybrid DIAL.');
    await startHybridDialServer();
    return;
  }
  try {
    await ytReceiver.start();
    pairingService.start();
    console.log(`[YouTube Cast Engine] Running with DIAL on LAN! Ready for iPhone Cast.`);
  } catch (err: any) {
    console.log('[YouTube Cast Receiver Init]:', err.message);
  }
}

initCastReceiver();
startCdpBridgePoller();

// ==========================================
// HTTP ENDPOINTS
// ==========================================

// Dedicated Mobile Web Remote endpoint for iPhone
installAppleIcons(app,path.join(__dirname,'public','remote-assets'));
app.use('/remote-assets', express.static(path.join(__dirname, 'public', 'remote-assets'), { maxAge: 0 }));
app.get('/remote-sw.js', (_req, res) => res.sendFile(path.join(__dirname, 'public/remote-assets/sw.js')));
app.get('/api/remote-qr', requireLocalhost, async (_req, res) => {
  const url = remoteUrl(getLocalIpAddress());
  try { res.json({ url, qr: await QRCode.toDataURL(url, { width: 256 }) }); }
  catch { res.sendStatus(500); }
});
app.get('/remote', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Frame-Options', 'DENY');
  res.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://img.youtube.com https://i.ytimg.com; connect-src 'self' "+(req.secure?'wss://':'ws://')+req.get('host')+"; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.set('Permissions-Policy',req.secure?'camera=(),microphone=(self),geolocation=()':'camera=(),microphone=(),geolocation=()');
  res.sendFile(path.resolve(__dirname, 'public', 'remote.html'));
});

// REST API for direct cast
app.post('/api/cast', async (req, res) => {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch {}
  }
  const url = body?.url || (typeof req.body === 'string' ? req.body : '');
  let targetId = body?.videoId || '';

  if (typeof url!=='string' || url.length>2048) return res.sendStatus(400);
  if (url) {
    const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/);
    if (match && match[1]) targetId = match[1];
    else {
      const anyMatch = url.match(/([a-zA-Z0-9_-]{11})/);
      if (anyMatch) targetId = anyMatch[1];
    }
  }

  if (typeof targetId!=='string'||!/^[a-zA-Z0-9_-]{11}$/.test(targetId) ||
      (body?.title!=null && (typeof body.title!=='string'||body.title.length>256))) return res.sendStatus(400);
  if (targetId) {
    if (isStandby) {
      await exitStandbyMode('Cast từ Web / iPhone');
    }

    let resolvedTitle = body?.title;
    if (!resolvedTitle || resolvedTitle.startsWith('Video') || resolvedTitle.startsWith('YouTube Video')) {
      try {
        const oembedRes = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${targetId}&format=json`);
        if (oembedRes.ok) {
          const oData = (await oembedRes.json()) as any;
          if (oData.title) resolvedTitle = oData.title;
        }
      } catch {}
    }

    currentDurationVideoId = targetId;
    currentVideoDuration = 0;
    currentSeekableStartTime = 0;
    currentSeekableEndTime = 0;
    lastDurationNotifyTime = 0;
    lastNotifiedDuration = 0;
    lastSeekTimestamp = 0;
    currentPositionSeconds = 0;
    positionLastUpdated = Date.now();

    resolveVideoMetadataAsync(targetId);
    sendToTvOverlay({ type: 'control', action: 'castVideo', videoId: targetId });

    broadcastVideo({
      videoId: targetId,
      title: resolvedTitle || `YouTube Video (${targetId})`,
      isPlaying: true,
      startSeconds: 0,
      timestamp: Date.now(),
      source: body?.source || 'Cast từ Web / iPhone'
    });
    return res.json({ success: true, videoId: targetId, title: resolvedTitle });
  }

  return res.status(400).json({ error: 'Video ID or URL invalid' });
});

const receiverStartedAt = Date.now();
app.get('/api/status', (req, res) => {
  const liveIp = getLocalIpAddress();
  return res.json({
    mode: LEGACY_LOUNGE_ENABLED ? 'legacy-lounge' : 'official-tv',
    cdpConnected: Boolean(cdpWs && cdpWs.readyState === WebSocket.OPEN),
    dialRunning: isDialRunning,
    dialPort: DIAL_PORT,
    localIp: liveIp,
    port: PORT,
    deviceName: getEffectiveDeviceName(),
    pairingCode: LEGACY_LOUNGE_ENABLED ? formatPairingCode(realPairingCode) : 'Xem trên YouTube TV',
    rawPairingCode: realPairingCode,
    isLoungeConnected: LEGACY_LOUNGE_ENABLED ? (ytReceiver.status as string) === 'running' : Boolean(cdpWs && cdpWs.readyState === WebSocket.OPEN),
    isStandby,
    currentVideo,
    position: Math.floor(currentPositionSeconds),
    duration: Math.max(currentVideoDuration, currentSeekableEndTime),
    seekableStartTime: currentSeekableStartTime,
    seekableEndTime: Math.max(currentSeekableEndTime, currentVideoDuration),
    volume: currentVolumeLevel,
    isMuted: isVolumeMuted,
    defaultVolume:defaultVolume(),
    preferredQuality,
    subtitlesEnabled,
    subtitlesLang,
    receiverStartedAt,
    lastPair:paired.lastPair(),
    protected:!isLoopback(req) && paired.protected(),
    connectedScreenClients: connectedClients.size
  });
});

// Chuyển đổi thủ công Chế độ chờ (Standby) từ API / Web / Remote
app.post('/api/standby', async (req, res) => {
  const { standby } = req.body || {};
  if (standby === false) {
    await exitStandbyMode('Yêu cầu bật từ API / Web');
    if (!currentVideo.videoId) {
      currentVideo.videoId = 'LXb3EKWsInQ';
      currentVideo.title = 'Thiên Nhiên 4K Ultra HD';
      currentVideo.source = 'Bật từ Chế độ chờ';
      broadcastVideo(currentVideo);
    }
  } else {
    await enterStandbyMode('Yêu cầu Chế độ chờ từ API / Web');
  }
  return res.json({ success: true, isStandby });
});

// 1-Tap endpoints cho iOS Shortcut / Siri / Home Screen Widget / Webhook (hỗ trợ cả GET và POST)
app.get('/api/hide', async (req, res) => {
  await enterStandbyMode('Yêu cầu từ iOS Shortcut / Webhook (/api/hide)');
  return res.json({ success: true, isStandby: true });
});

app.post('/api/hide', async (req, res) => {
  await enterStandbyMode('Yêu cầu từ iOS Shortcut / Webhook (/api/hide)');
  return res.json({ success: true, isStandby: true });
});

app.get('/api/wake', async (req, res) => {
  await exitStandbyMode('Yêu cầu từ iOS Shortcut / Webhook (/api/wake)');
  return res.json({ success: true, isStandby: false });
});

app.post('/api/wake', async (req, res) => {
  await exitStandbyMode('Yêu cầu từ iOS Shortcut / Webhook (/api/wake)');
  return res.json({ success: true, isStandby: false });
});

app.get('/api/toggle', async (req, res) => {
  if (isStandby) {
    await exitStandbyMode('Toggle từ iOS Shortcut / Webhook');
  } else {
    await enterStandbyMode('Toggle từ iOS Shortcut / Webhook');
  }
  return res.json({ success: true, isStandby });
});

app.post('/api/toggle', async (req, res) => {
  if (isStandby) {
    await exitStandbyMode('Toggle từ iOS Shortcut / Webhook');
  } else {
    await enterStandbyMode('Toggle từ iOS Shortcut / Webhook');
  }
  return res.json({ success: true, isStandby });
});

// Refresh pairing code endpoint
app.post('/api/refresh-code', async (req, res) => {
  if (!LEGACY_LOUNGE_ENABLED) {
    return res.json({
      success: true,
      mode: 'official-tv',
      pairingCode: 'Xem trên YouTube TV'
    });
  }
  try {
    pairingService.stop();
    pairingService.start();
  } catch {}
  return res.json({ 
    success: true, 
    pairingCode: formatPairingCode(realPairingCode) 
  });
});

// Đồng bộ lại thời gian thực (Timeline Resync) giữa PC IFrame và iPhone YouTube App
app.post('/api/resync', async (req, res) => {
  broadcastControl({ action: 'requestSync' });
  await new Promise(r => setTimeout(r, 200));
  await forceLoungeTimelineResync('API /api/resync');
  return res.json({
    success: true,
    videoId: currentVideo.videoId,
    position: Math.floor(currentPositionSeconds),
    duration: currentVideoDuration,
    isPlaying: isVideoPlaying
  });
});

// Lấy danh sách màn hình kết nối và màn hình đang được chọn lưu
app.get('/api/displays', async (req, res) => {
  const displays = await detectDisplays();
  const target = await getTargetDisplay();
  return res.json({
    displays,
    selectedDeviceName: target.deviceName,
    selectedDisplay: target
  });
});

// Trả về cờ vị trí màn hình cho start.bat (--window-position=X,Y --window-size=W,H)
app.get('/api/display-flags', async (req, res) => {
  const target = await getTargetDisplay();
  updateChromeProfilePlacement(target);
  res.type('text/plain').send(`--window-position=${target.x},${target.y} --window-size=${target.width},${target.height}`);
});

// Kiểm tra xem cửa sổ Kiosk Chrome/Edge đã đang mở hay chưa (tránh mở nhiều cửa sổ trùng lặp)
app.get('/api/is-kiosk-running', async (req, res) => {
  const running = await isKioskRunning();
  return res.json({ running });
});

// Chọn và lưu màn hình hiển thị TV (chuyển cửa sổ ngay lập tức & lưu cho lần khởi động sau)
app.post('/api/displays/select', async (req, res) => {
  const { deviceName, id } = req.body || {};
  const displays = await detectDisplays();
  const target = displays.find(d => (deviceName && d.deviceName === deviceName) || (id && d.id === Number(id)));
  if (!target) {
    return res.status(400).json({ error: 'Display not found' });
  }

  preferredDisplayDeviceName = target.deviceName;
  await persistentStore.set('tv.preferredDisplay', target.deviceName);
  console.log(`[Display Manager] Đã lưu cài đặt màn hình: Màn hình ${target.id} (${target.deviceName}) [${target.x},${target.y}]`);

  await moveKioskWindowToDisplay(target);
  await syncPreferences();

  broadcastControl({
    action: 'displayChanged',
    selectedDeviceName: target.deviceName,
    selectedDisplay: target
  });

  return res.json({
    success: true,
    selectedDeviceName: target.deviceName,
    selectedDisplay: target,
    displays
  });
});

// Middleware bảo mật nội bộ: Chặn thiết bị lạ trên Wi-Fi/LAN gọi các API nhạy cảm (chạy lệnh Windows / tắt app)
function requireLocalhost(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = req.socket?.remoteAddress || '';
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') {
    return next();
  }
  return res.status(403).json({
    success: false,
    error: 'Forbidden: Only localhost (PC) is permitted to invoke this endpoint.'
  });
}

function triggerCleanShutdown() {
  console.log('[System] Nhận lệnh Tắt ứng dụng...');
  broadcastControl({ action: 'quit' });
  stopHybridDialServer().catch(() => {});
  setTimeout(() => {
    try {
      server.close();
    } catch {}

    // Đóng cửa sổ trình duyệt Kiosk (YouTubeTV_Profile) mà không ảnh hưởng trình duyệt cá nhân
    if (process.platform === 'win32') {
      exec(
        `powershell -WindowStyle Hidden -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*YouTubeTV_Profile*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`,
        { windowsHide: true },
        () => {
          process.exit(0);
        }
      );
      setTimeout(() => process.exit(0), 1200);
    } else {
      process.exit(0);
    }
  }, 300);
}

// Lấy cấu hình tự động hóa & custom actions
app.get('/api/settings/automation', requireLocalhost, async (req, res) => {
  const onZeroVolume = (await persistentStore.get('automation.onZeroVolume')) || '';
  const onWake = (await persistentStore.get('automation.onWake')) || '';
  const collapseOnZeroVolume = (await persistentStore.get('automation.collapseOnZeroVolume')) !== false;
  const restoreOnWake = (await persistentStore.get('automation.restoreOnWake')) !== false;
  const pauseOnHide = (await persistentStore.get('automation.pauseOnHide')) !== false;

  return res.json({
    onZeroVolume,
    onWake,
    collapseOnZeroVolume,
    restoreOnWake,
    pauseOnHide,
    customDeviceName: getEffectiveDeviceName()
  });
});

// Lưu cấu hình tự động hóa & custom actions (Chỉ cho phép localhost)
app.post('/api/settings/automation', requireLocalhost, async (req, res) => {
  const { onZeroVolume, onWake, collapseOnZeroVolume, restoreOnWake, pauseOnHide, customDeviceName: nextName } = req.body || {};
  if (typeof onZeroVolume === 'string') {
    await persistentStore.set('automation.onZeroVolume', onZeroVolume.trim());
  }
  if (typeof onWake === 'string') {
    await persistentStore.set('automation.onWake', onWake.trim());
  }
  if (typeof collapseOnZeroVolume === 'boolean') {
    await persistentStore.set('automation.collapseOnZeroVolume', collapseOnZeroVolume);
  }
  if (typeof restoreOnWake === 'boolean') {
    await persistentStore.set('automation.restoreOnWake', restoreOnWake);
  }
  if (typeof pauseOnHide === 'boolean') {
    await persistentStore.set('automation.pauseOnHide', pauseOnHide);
  }
  if (typeof nextName === 'string') {
    const prevEffective = getEffectiveDeviceName();
    const clean = nextName.trim();
    customDeviceName = clean === DEVICE_NAME ? '' : clean;
    await persistentStore.set('tv.customDeviceName', customDeviceName);
    if (!LEGACY_LOUNGE_ENABLED && getEffectiveDeviceName() !== prevEffective) {
      await stopHybridDialServer();
      await startHybridDialServer();
    }
  }

  await syncPreferences();

  console.log('[Automation Settings] Đã cập nhật cài đặt tự động hóa thành công:', {
    onZeroVolume,
    onWake,
    collapseOnZeroVolume,
    restoreOnWake
  });

  return res.json({ success: true, message: 'Đã lưu cấu hình tự động hóa thành công!' });
});

// Chạy thử (Test Run) lệnh tự động hóa ngay từ UI (Chỉ cho phép localhost)
app.post('/api/settings/automation/test', requireLocalhost, async (req, res) => {
  const { command, trigger } = req.body || {};
  const targetTrigger = trigger || 'zero_volume';
  const result = await runCustomAutomation(targetTrigger, command);
  return res.json(result);
});

// Mở hộp thoại chọn file script (.bat/.cmd/.exe/.ps1) trên Windows (Chỉ cho phép localhost)
app.post('/api/settings/automation/browse', requireLocalhost, async (req, res) => {
  const result = await pickAutomationFile();
  return res.json({ success: Boolean(result.path), path: result.path, error: result.error });
});

// ==========================================
// SAFE 1-CLICK SELF-UPDATER (GitHub Public Repo - Safe Mode)
// ==========================================
const UPDATE_REPO_OWNER = 'viphuygia';
const UPDATE_REPO_NAME = 'youtube-tv-pc-receiver';
const UPDATE_REMOTE = 'origin';
const UPDATE_BRANCH = 'main';
const packagedVersion = fs.existsSync(path.join(__dirname,'release.json'))
  ? JSON.parse(fs.readFileSync(path.join(__dirname,'release.json'),'utf8')).version : '';

const updateState = {
  checking: false,
  updating: false,
  hasUpdate: false,
  canAutoUpdate: false,
  currentCommit: '',
  latestCommit: '',
  commitsBehind: 0,
  changelog: [] as string[],
  isDirty: false,
  dirtyFiles: [] as string[],
  statusMessage: '',
  error: '',
  lastCheckedAt: 0
};

function runExecAsync(command: string, timeoutMs = 15000): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    exec(command, { cwd: __dirname, windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: (stdout || '').toString(),
        stderr: (stderr || '').toString(),
        error: err ? err.message : undefined
      });
    });
  });
}

function broadcastUpdateState() {
  sendToTvOverlay({
    type: 'update_status',
    updateInfo: { ...updateState }
  });
}

const IGNORED_AUTO_LOCKFILES = new Set(['package-lock.json', 'bun.lock']);

async function getTrackedDirtyInfo(): Promise<{ realDirtyFiles: string[]; lockfilesDirty: string[] }> {
  const statusRes = await runExecAsync('git status --porcelain --untracked-files=no');
  const lines = statusRes.ok
    ? statusRes.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    : [];
  const realDirtyFiles: string[] = [];
  const lockfilesDirty: string[] = [];
  for (const line of lines) {
    // porcelain format: "M  path" or "MM path"
    const filePath = line.replace(/^[A-Z? ]{2}\s+/, '').replace(/^"|"$/g, '').trim();
    if (IGNORED_AUTO_LOCKFILES.has(filePath)) {
      lockfilesDirty.push(filePath);
    } else {
      realDirtyFiles.push(line);
    }
  }
  return { realDirtyFiles, lockfilesDirty };
}

async function checkForUpdates() {
  if (updateState.checking || updateState.updating) {
    return { ...updateState };
  }

  updateState.checking = true;
  updateState.error = '';
  updateState.statusMessage = 'Đang kiểm tra bản cập nhật từ GitHub...';
  broadcastUpdateState();

  try {
    const hasGit = fs.existsSync(path.join(__dirname, '.git'));
    if (hasGit) {
      const { realDirtyFiles } = await getTrackedDirtyInfo();
      updateState.isDirty = realDirtyFiles.length > 0;
      updateState.dirtyFiles = realDirtyFiles;

      const curRes = await runExecAsync('git rev-parse --short HEAD');
      if (curRes.ok) {
        updateState.currentCommit = curRes.stdout.trim();
      }

      const fetchRes = await runExecAsync(`git fetch ${UPDATE_REMOTE} ${UPDATE_BRANCH}`, 15000);
      if (!fetchRes.ok) {
        updateState.canAutoUpdate = false;
        updateState.error = `Không thể kết nối GitHub (${UPDATE_REMOTE}/${UPDATE_BRANCH}): ${fetchRes.stderr.trim() || fetchRes.error || 'Lỗi mạng'}`;
        updateState.statusMessage = 'Kiểm tra cập nhật thất bại.';
        return { ...updateState };
      }

      const latestRes = await runExecAsync(`git rev-parse --short ${UPDATE_REMOTE}/${UPDATE_BRANCH}`);
      if (latestRes.ok) {
        updateState.latestCommit = latestRes.stdout.trim();
      }

      const countRes = await runExecAsync(`git rev-list --count HEAD..${UPDATE_REMOTE}/${UPDATE_BRANCH}`);
      const behind = countRes.ok ? parseInt(countRes.stdout.trim(), 10) : 0;
      updateState.commitsBehind = Number.isFinite(behind) && behind > 0 ? behind : 0;

      if (updateState.commitsBehind > 0) {
        const logRes = await runExecAsync(`git log HEAD..${UPDATE_REMOTE}/${UPDATE_BRANCH} --oneline -n 5`);
        updateState.changelog = logRes.ok
          ? logRes.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
          : [];
      } else {
        updateState.changelog = [];
      }

      updateState.canAutoUpdate = true;
      updateState.hasUpdate = updateState.commitsBehind > 0;
      updateState.statusMessage = updateState.hasUpdate
        ? `Có ${updateState.commitsBehind} bản cập nhật mới trên GitHub!`
        : 'Bạn đang dùng phiên bản mới nhất.';
    } else {
      if (packagedVersion) {
        updateState.currentCommit = 'v' + packagedVersion;
        updateState.canAutoUpdate = false;
        const response = await fetch(`https://api.github.com/repos/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/releases/latest`,
          { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'TV-PC' } }).catch(() => null);
        const latest = response?.ok ? (await response.json() as any).tag_name : '';
        updateState.latestCommit = latest || '';
        updateState.hasUpdate = Boolean(latest && latest !== updateState.currentCommit);
        updateState.statusMessage = !latest ? 'Chưa kiểm tra được GitHub Releases.' : updateState.hasUpdate
          ? 'Có phiên bản mới. Tải bộ cài hoặc ZIP tương ứng từ GitHub Releases.'
          : 'Bạn đang dùng phiên bản mới nhất.';
        return { ...updateState };
      }
      const savedCommit = (await persistentStore.get('update.installedCommit')) || '';
      updateState.currentCommit = typeof savedCommit === 'string' && savedCommit ? savedCommit : 'ZIP';
      updateState.isDirty = false;
      updateState.dirtyFiles = [];
      try {
        const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/commits/${UPDATE_BRANCH}`, {
          signal: AbortSignal.timeout(8000),
          headers: { 'User-Agent': 'YouTube-TV-Receiver' }
        });
        if (res.ok) {
          const data = (await res.json()) as any;
          updateState.latestCommit = typeof data?.sha === 'string' ? data.sha.slice(0, 7) : '';
          const msg = typeof data?.commit?.message === 'string' ? data.commit.message.split(/\r?\n/)[0].trim() : '';
          updateState.changelog = msg ? [`${updateState.latestCommit} ${msg}`] : [];
        } else {
          updateState.error = `Không thể kiểm tra bản mới từ GitHub API (HTTP ${res.status}).`;
        }
      } catch (err: any) {
        updateState.error = `Lỗi kết nối GitHub API: ${err?.message || 'Timeout'}`;
      }
      updateState.canAutoUpdate = Boolean(updateState.latestCommit);
      updateState.hasUpdate = Boolean(updateState.latestCommit && savedCommit !== updateState.latestCommit);
      updateState.commitsBehind = updateState.hasUpdate ? 1 : 0;
      if (updateState.error) {
        updateState.statusMessage = 'Kiểm tra cập nhật thất bại.';
      } else {
        updateState.statusMessage = updateState.hasUpdate
          ? 'Có bản cập nhật mới trên GitHub (chế độ tải ZIP)!'
          : 'Bạn đang dùng phiên bản mới nhất.';
      }
    }
  } finally {
    updateState.checking = false;
    updateState.lastCheckedAt = Date.now();
    broadcastUpdateState();
  }

  return { ...updateState };
}

function readPackageDepsSignature(pkgPath: string): string {
  try {
    if (!fs.existsSync(pkgPath)) return '';
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return JSON.stringify({
      dependencies: parsed?.dependencies || {},
      devDependencies: parsed?.devDependencies || {}
    });
  } catch {
    return '';
  }
}

function copyUpdatedTreeSafe(srcDir: string, destDir: string) {
  const skipTopEntries = new Set([
    '.yt-cast-store.json',
    '.env',
    '.env.local',
    'node_modules',
    '.git',
    'dist-installer',
    'build-staging',
    '.node-persist'
  ]);
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (skipTopEntries.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      try {
        if (!fs.existsSync(destPath)) fs.mkdirSync(destPath, { recursive: true });
        copyUpdatedTreeSafe(srcPath, destPath);
      } catch {}
    } else {
      try {
        fs.copyFileSync(srcPath, destPath);
      } catch {}
    }
  }
}

async function performZipUpdate(expected?:string): Promise<{ success: boolean; error?: string; updated?: boolean; restarted?: boolean }> {
  if (packagedVersion) return {success:false,error:'Hãy tải bộ cài hoặc ZIP từ GitHub Releases.'};
  const zipPath = path.join(os.tmpdir(), 'yt-tv-update.zip');
  const extractDir = path.join(os.tmpdir(), 'yt-tv-update-extract');

  updateState.isDirty = false;
  updateState.dirtyFiles = [];
  updateState.updating = true;
  updateState.error = '';
  updateState.statusMessage = 'Đang tải gói cập nhật ZIP từ GitHub...';
  broadcastUpdateState();

  try {
    let targetCommit = updateState.latestCommit || '';
    let archiveRef = 'refs/heads/'+UPDATE_BRANCH;
    try {
      const apiRes = await fetch(`https://api.github.com/repos/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/commits/${UPDATE_BRANCH}`, {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'YouTube-TV-Receiver' }
      });
      if (apiRes.ok) {
        const apiJson = (await apiRes.json()) as any;
        if (typeof apiJson?.sha === 'string' && apiJson.sha) {
          targetCommit = apiJson.sha.slice(0, 7);
          archiveRef = apiJson.sha;
        }
      }
    } catch {}

    if (expected && (targetCommit !== expected || !/^[a-f0-9]{40}$/.test(archiveRef))) throw Error('Phiên bản đã thay đổi.');
    const zipUrl = `https://github.com/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/archive/${archiveRef}.zip`;
    const zipRes = await fetch(zipUrl, { signal: AbortSignal.timeout(45000) });
    if (!zipRes.ok) {
      throw new Error(`Không thể tải ZIP từ GitHub (HTTP ${zipRes.status})`);
    }
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    fs.writeFileSync(zipPath, zipBuf);

    if (fs.existsSync(extractDir)) {
      fs.rmSync(extractDir, { recursive: true, force: true });
    }
    fs.mkdirSync(extractDir, { recursive: true });

    updateState.statusMessage = 'Đang giải nén và áp dụng mã nguồn mới...';
    broadcastUpdateState();

    const extractCmd = `powershell -NoProfile -WindowStyle Hidden -Command "Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force"`;
    const extractRes = await runExecAsync(extractCmd, 45000);
    if (!extractRes.ok) {
      throw new Error(`Lỗi giải nén gói ZIP: ${extractRes.stderr.trim() || extractRes.error || 'Unknown error'}`);
    }

    const subDirs = fs.readdirSync(extractDir, { withFileTypes: true }).filter(d => d.isDirectory());
    const extractedRoot = subDirs.length > 0 ? path.join(extractDir, subDirs[0].name) : extractDir;

    const oldDeps = readPackageDepsSignature(path.join(__dirname, 'package.json'));
    copyUpdatedTreeSafe(extractedRoot, __dirname);
    const newDeps = readPackageDepsSignature(path.join(__dirname, 'package.json'));

    if (newDeps && newDeps !== oldDeps) {
      updateState.statusMessage = 'Phát hiện thay đổi thư viện, đang chạy npm install...';
      broadcastUpdateState();
      await runExecAsync('npm install --no-audit --no-fund', 120000);
    }

    if (targetCommit) {
      await persistentStore.set('update.installedCommit', targetCommit);
      updateState.currentCommit = targetCommit;
      updateState.latestCommit = targetCommit;
    }

    try { fs.rmSync(zipPath, { force: true }); } catch {}
    try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}

    updateState.hasUpdate = false;
    updateState.commitsBehind = 0;
    updateState.changelog = [];
    updateState.updating = false;
    updateState.statusMessage = 'Cập nhật ZIP thành công! Đang khởi động lại YouTube TV...';
    broadcastUpdateState();

    setTimeout(() => {
      const launcherExe = path.join(__dirname, 'YouTubeTV.exe');
      const startBat = path.join(__dirname, 'start.bat');
      if (process.platform === 'win32') {
        if (fs.existsSync(launcherExe)) {
          const child = spawn(launcherExe, [], { cwd: __dirname, detached: true, stdio: 'ignore', windowsHide: true });
          child.unref();
        } else if (fs.existsSync(startBat)) {
          const child = spawn('cmd.exe', ['/c', startBat], { cwd: __dirname, detached: true, stdio: 'ignore', windowsHide: true });
          child.unref();
        }
      }
    }, 1000);

    return { success: true, updated: true, restarted: true };
  } catch (err: any) {
    try { fs.rmSync(zipPath, { force: true }); } catch {}
    try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}
    updateState.error = err?.message || 'Lỗi cập nhật ZIP không xác định';
    updateState.statusMessage = 'Cập nhật thất bại.';
    updateState.updating = false;
    broadcastUpdateState();
    return { success: false, error: updateState.error };
  }
}

async function remoteUpdate(target?:string) {
  if (updateState.checking || updateState.updating) throw Error('TV PC đang kiểm tra hoặc cập nhật.');
  if (target === undefined) {
    await checkForUpdates();
    if (updateState.error) throw Error('Không kiểm tra được GitHub. Hãy thử lại.');
    const {currentCommit,latestCommit,statusMessage,hasUpdate,isDirty,canAutoUpdate} = updateState;
    return {currentCommit,latestCommit,statusMessage,hasUpdate,isDirty,canAutoUpdate};
  }
  if (!updateState.hasUpdate || !updateState.canAutoUpdate || updateState.error ||
      target !== updateState.latestCommit || Date.now()-updateState.lastCheckedAt > 300000)
    throw Error('Hãy kiểm tra lại phiên bản trước khi cập nhật.');
  const result = await performSafeUpdate({target});
  if (!result.success) throw Error(result.code==='DIRTY_WORKTREE' ?
    'PC có thay đổi cục bộ. Hãy xử lý trên PC.' : 'Cập nhật thất bại. Kiểm tra trên PC.');
  return {restarted:!!result.restarted,receiverStartedAt};
}

async function performSafeUpdate(options?: { forceStash?: boolean; target?:string }): Promise<{ success: boolean; code?: string; error?: string; dirtyFiles?: string[]; updated?: boolean; restarted?: boolean }> {
  if (updateState.updating) {
    return { success: false, error: 'Đang trong quá trình cập nhật.' };
  }

  if (!fs.existsSync(path.join(__dirname, '.git'))) {
    return await performZipUpdate(options?.target);
  }

  if (options?.target) {
    const branch = await runExecAsync('git branch --show-current');
    const ref = await runExecAsync('git rev-parse origin/main');
    const status = await runExecAsync('git status --porcelain --untracked-files=no');
    if (!branch.ok || branch.stdout.trim()!=='main' || !ref.ok ||
        !ref.stdout.trim().startsWith(options.target) || !status.ok || status.stdout.trim())
      return {success:false,code:'DIRTY_WORKTREE'};
  }
  // Kiểm tra file tracked bị sửa (bỏ qua file untracked như .lnk và tự xử lý lockfile từ npm install)
  const { realDirtyFiles, lockfilesDirty } = await getTrackedDirtyInfo();
  if (updateState.updating || updateState.checking) return {success:false};
  if ((realDirtyFiles.length > 0 || (options?.target && lockfilesDirty.length)) && !options?.forceStash) {
    updateState.isDirty = true;
    updateState.dirtyFiles = realDirtyFiles;
    updateState.error = 'Phát hiện thay đổi cục bộ chưa commit. Bạn có thể bấm "Cất thay đổi & Cập nhật" để sao lưu an toàn vào git stash rồi cập nhật.';
    updateState.statusMessage = 'Có thay đổi cục bộ — chờ xác nhận cất vào git stash.';
    broadcastUpdateState();
    return {
      success: false,
      code: 'DIRTY_WORKTREE',
      error: updateState.error,
      dirtyFiles: realDirtyFiles
    };
  }

  updateState.updating = true;
  updateState.error = '';
  broadcastUpdateState();

  try {
    if (lockfilesDirty.length > 0) {
      await runExecAsync(`git checkout -- ${lockfilesDirty.join(' ')}`);
    }

    if (realDirtyFiles.length > 0 && options?.forceStash) {
      updateState.statusMessage = 'Đang sao lưu thay đổi cục bộ vào git stash...';
      broadcastUpdateState();
      const stashRes = await runExecAsync('git stash push -m "auto-backup-before-update"');
      if (!stashRes.ok) {
        updateState.error = `Không thể sao lưu thay đổi cục bộ (git stash): ${stashRes.stderr.trim() || stashRes.error || 'Lỗi không xác định'}`;
        updateState.statusMessage = 'Cập nhật thất bại.';
        updateState.updating = false;
        broadcastUpdateState();
        return { success: false, error: updateState.error };
      }
    }

    updateState.isDirty = false;
    updateState.dirtyFiles = [];
    updateState.statusMessage = 'Đang tải mã nguồn mới từ GitHub (git pull)...';
    broadcastUpdateState();
    const oldHead = (await runExecAsync('git rev-parse HEAD')).stdout.trim();
    const pullRes = options?.target ? await runExecAsync(`git merge --ff-only ${options.target}`,25000) : await runExecAsync(`git pull --ff-only ${UPDATE_REMOTE} ${UPDATE_BRANCH}`, 25000);
    if (!pullRes.ok) {
      updateState.error = `Không thể cập nhật tự động (git pull --ff-only thất bại): ${pullRes.stderr.trim() || pullRes.error || 'Lỗi không xác định'}`;
      updateState.statusMessage = 'Cập nhật thất bại.';
      updateState.updating = false;
      broadcastUpdateState();
      return { success: false, error: updateState.error };
    }

    const newHead = (await runExecAsync('git rev-parse HEAD')).stdout.trim();
    if (oldHead === newHead) {
      updateState.hasUpdate = false;
      updateState.commitsBehind = 0;
      updateState.changelog = [];
      updateState.updating = false;
      updateState.statusMessage = 'Ứng dụng đã ở phiên bản mới nhất.';
      broadcastUpdateState();
      return { success: true, updated: false };
    }

    const diffRes = await runExecAsync(`git diff --name-only ${oldHead} ${newHead}`);
    const changedFiles = diffRes.ok
      ? diffRes.stdout.split(/\r?\n/).map(f => f.trim()).filter(Boolean)
      : [];
    if (changedFiles.includes('package.json') || changedFiles.includes('package-lock.json')) {
      updateState.statusMessage = 'Phát hiện thay đổi thư viện, đang chạy npm install...';
      broadcastUpdateState();
      await runExecAsync('npm install --no-audit --no-fund', 120000);
    }

    updateState.hasUpdate = false;
    updateState.commitsBehind = 0;
    updateState.changelog = [];
    updateState.currentCommit = newHead.slice(0, 7);
    updateState.latestCommit = newHead.slice(0, 7);
    updateState.updating = false;
    updateState.statusMessage = 'Cập nhật thành công! Đang khởi động lại YouTube TV...';
    broadcastUpdateState();

    setTimeout(() => {
      const launcherExe = path.join(__dirname, 'YouTubeTV.exe');
      const startBat = path.join(__dirname, 'start.bat');
      if (process.platform === 'win32') {
        if (fs.existsSync(launcherExe)) {
          const child = spawn(launcherExe, [], { cwd: __dirname, detached: true, stdio: 'ignore', windowsHide: true });
          child.unref();
        } else if (fs.existsSync(startBat)) {
          const child = spawn('cmd.exe', ['/c', startBat], { cwd: __dirname, detached: true, stdio: 'ignore', windowsHide: true });
          child.unref();
        }
      }
    }, 1000);

    return { success: true, updated: true, restarted: true };
  } catch (err: any) {
    updateState.error = err?.message || 'Lỗi cập nhật không xác định';
    updateState.updating = false;
    broadcastUpdateState();
    return { success: false, error: updateState.error };
  }
}

// Kiểm tra trạng thái cập nhật từ GitHub
app.get('/api/update/status', async (req, res) => {
  if (req.query?.refresh === '1') {
    await checkForUpdates();
  }
  return res.json({ ...updateState });
});

app.post('/api/update/check', requireLocalhost, async (req, res) => {
  const result = await checkForUpdates();
  return res.json(result);
});

app.post('/api/update/apply', requireLocalhost, async (req, res) => {
  const forceStash = Boolean(req.body?.forceStash);
  const result = await performSafeUpdate({ forceStash });
  if (!result.success) {
    return res.status(result.code === 'DIRTY_WORKTREE' ? 409 : 500).json(result);
  }
  return res.json(result);
});

// Quit app endpoint (Đóng Kiosk TV & tắt máy chủ từ chế độ Fullscreen - Chỉ cho phép localhost)
app.post('/api/quit', requireLocalhost, async (req, res) => {
  res.json({ success: true });
  triggerCleanShutdown();
});

// ==========================================
// Vite / Static Frontend
// ==========================================
const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(__dirname, 'dist', 'index.html'));

async function startServer() {
  const distDir = path.resolve(__dirname, 'dist');
  const assetsDir = path.resolve(distDir, 'assets');
  const hasDist = fs.existsSync(path.resolve(distDir, 'index.html'));

  // Trong chế độ Official YouTube TV, UI chính chạy trực tiếp trên youtube.com/tv
  // Không khởi động Vite dev server khi thiếu dist/ để tránh treo >15s trên máy khác
  if (!hasDist && LEGACY_LOUNGE_ENABLED) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use((req,res,next)=>isLoopback(req)?next():res.sendStatus(403));
    app.use(vite.middlewares);
  } else if (hasDist) {
    // Tự động ánh xạ file bundle .js / .css mới nhất nếu trình duyệt còn lưu cache tên hash cũ (chống tuyệt đối lỗi màn hình trắng)
    app.use('/assets', (req, res, next) => {
      const requestedFile = path.join(assetsDir, path.basename(req.path));
      if (fs.existsSync(requestedFile)) {
        return next();
      }
      try {
        if (fs.existsSync(assetsDir)) {
          const files = fs.readdirSync(assetsDir);
          if (req.path.endsWith('.js')) {
            const latestJs = files.find(f => f.startsWith('index-') && f.endsWith('.js'));
            if (latestJs) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.type('application/javascript');
              return res.sendFile(path.join(assetsDir, latestJs));
            }
          } else if (req.path.endsWith('.css')) {
            const latestCss = files.find(f => f.startsWith('index-') && f.endsWith('.css'));
            if (latestCss) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.type('text/css');
              return res.sendFile(path.join(assetsDir, latestCss));
            }
          }
        }
      } catch {}
      next();
    });

    app.use(express.static(distDir, {
      etag: false,
      lastModified: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      }
    }));

    app.use((req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    // Fallback siêu nhẹ cho bản clone/ZIP chưa có dist/: chuyển hướng trang chủ về /remote
    app.get('/', (_req, res) => {
      res.redirect('/remote');
    });
  }

  if (tlsCert && tlsKey) startTLS().catch(err=>console.error('[Remote HTTPS]',err.message));
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`YouTube Cast Receiver running on http://${getLocalIpAddress()}:${PORT} (Mode: ${LEGACY_LOUNGE_ENABLED ? 'Legacy Lounge' : 'Official YouTube TV + CDP'})`);
    setTimeout(() => {
      checkForUpdates().catch(() => {});
    }, 5000);
  });
}

process.stdout?.on('error', () => {});
process.stderr?.on('error', () => {});

process.on('uncaughtException', (err: any) => {
  if (err?.code === 'EPIPE') return;
  console.error('[UncaughtException]', err?.message || err);
});

process.on('unhandledRejection', (reason: any) => {
  console.error('[UnhandledRejection]', reason?.message || reason);
});

startServer();
