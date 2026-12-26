import React, { useEffect, useState } from 'react';
import {
  Wifi,
  Mic,
  MicOff,
  Camera,
  Dices,
  Gift,
  Settings,
  Users,
  Sparkles,
  QrCode,
  Eye,
  EyeOff,
  Send
} from 'lucide-react';
import { Tet3DAvatarScene, MascotState } from './Tet3DAvatarScene';

export interface HouseGuideItemView {
  id: string;
  title: string;
  icon: string;
  keywords: string;
  answer: string;
}

export interface TetHostConfigView {
  familyName: string;
  welcomeMessage: string;
  wifiSsid: string;
  wifiPassword: string;
  wifiEncryption: 'WPA' | 'WEP' | 'nopass';
  cameraGreetingEnabled: boolean;
  cameraCooldownSec: number;
  houseGuides?: HouseGuideItemView[];
}

export interface AssistantReplyView {
  question: string;
  sender: string;
  answer: string;
  intent: string;
  timestamp: number;
}

interface Props {
  tetConfig: TetHostConfigView;
  wifiQrDataUrl: string;
  remoteQrDataUrl: string;
  remoteUrl: string;
  connectedGuests: number;
  queueCount: number;
  photosCount: number;
  cameraActive: boolean;
  lastGreetingBanner: string | null;
  assistantState: MascotState;
  lastAssistantReply: AssistantReplyView | null;
  siriListening: boolean;
  onAskSiri: (question: string, sender?: string) => void;
  onToggleSiriVoice: () => void;
  onSelectMode: (mode: 'lobby' | 'karaoke' | 'baucua' | 'camera') => void;
  onLuckyDraw: () => void;
  onTestGreet: () => void;
  onOpenSettings: () => void;
}

export const TetWelcomeLobby: React.FC<Props> = ({
  tetConfig,
  wifiQrDataUrl,
  remoteQrDataUrl,
  remoteUrl,
  connectedGuests,
  queueCount,
  photosCount,
  cameraActive,
  lastGreetingBanner,
  assistantState,
  lastAssistantReply,
  siriListening,
  onAskSiri,
  onToggleSiriVoice,
  onSelectMode,
  onLuckyDraw,
  onTestGreet,
  onOpenSettings
}) => {
  const [now, setNow] = useState(() => new Date());
  const [showWifiPass, setShowWifiPass] = useState(true);
  const [siriInput, setSiriInput] = useState('');

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const timeStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const guides = tetConfig.houseGuides?.length ? tetConfig.houseGuides : [];

  const handleSubmitAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const q = siriInput.trim();
    if (!q) return;
    onAskSiri(q, 'Khách Trước TV');
    setSiriInput('');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-5 p-5 xl:p-6 overflow-y-auto">
      {/* Hero 3D Mascot & Siri Tết Voice Concierge Banner */}
      <div className="relative rounded-3xl border border-[#f2c14e]/40 bg-gradient-to-br from-[#3b0a12]/95 via-[#22060b]/95 to-[#140407]/95 px-6 py-5 shadow-[0_20px_60px_rgba(0,0,0,0.5)] overflow-hidden">
        <div className="absolute -left-16 -top-16 w-72 h-72 rounded-full bg-[#f2c14e]/12 blur-3xl pointer-events-none" />
        <div className="absolute -right-12 bottom-0 w-72 h-72 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Left 4 cols: Real-time Three.js 3D Bé Lân / Thần Tài Mascot */}
          <div className="lg:col-span-4 flex flex-col items-center">
            <div className="relative w-full h-[250px] xl:h-[280px] rounded-2xl overflow-hidden bg-[radial-gradient(circle_at_center,rgba(242,193,78,0.16),transparent_68%)]">
              <Tet3DAvatarScene state={assistantState} onClick={onToggleSiriVoice} className="w-full h-full" />
              <div className="pointer-events-none absolute bottom-2 inset-x-0 flex justify-center">
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider border backdrop-blur-md ${
                    assistantState === 'listening'
                      ? 'bg-emerald-500/25 border-emerald-300 text-emerald-100 animate-pulse'
                      : assistantState === 'speaking'
                        ? 'bg-[#f2c14e]/25 border-[#f2c14e] text-[#fff8e7]'
                        : assistantState === 'celebrating'
                          ? 'bg-amber-500/35 border-yellow-300 text-yellow-100'
                          : 'bg-black/45 border-[#f2c14e]/35 text-[#f2c14e]'
                  }`}
                >
                  {assistantState === 'listening'
                    ? '🎙️ Bé Lân đang lắng nghe...'
                    : assistantState === 'speaking'
                      ? '🔊 Bé Lân đang trả lời!'
                      : assistantState === 'celebrating'
                        ? '🎆 Chúc Mừng Năm Mới!'
                        : '✨ Chạm Bé Lân 3D để hỏi Siri Tết'}
                </span>
              </div>
            </div>
          </div>

          {/* Right 8 cols: Family Header + Clock + Siri Voice/Quick Questions */}
          <div className="lg:col-span-8 flex flex-col gap-3.5 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 max-w-xl">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f2c14e]/15 border border-[#f2c14e]/40 text-[#f2c14e] text-[11px] font-bold tracking-wider uppercase mb-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  Trợ Lý 3D Siri Tết • Lễ Tân AI Tại Gia
                </div>
                <h1 className="text-2xl xl:text-3xl font-black tracking-tight text-[#fff8e7] leading-tight">
                  🏮 {tetConfig.familyName}
                </h1>
                <p className="mt-1 text-sm text-[#f7e1b5]/85 leading-relaxed">
                  {tetConfig.welcomeMessage}
                </p>
              </div>

              <div className="text-right shrink-0">
                <div className="font-mono text-4xl xl:text-5xl font-black tracking-tight text-[#f2c14e] tabular-nums">
                  {timeStr}
                </div>
                <div className="text-xs text-[#f7e1b5]/75 capitalize mt-0.5">{dateStr}</div>
                <div className="mt-2 flex items-center justify-end gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-semibold text-[#fff8e7]">
                    <Users className="w-3 h-3 text-[#f2c14e]" />
                    {connectedGuests} khách
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      cameraActive
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'bg-white/5 border-white/15 text-white/60'
                    }`}
                  >
                    <Camera className="w-3 h-3" />
                    {cameraActive ? 'Cam trực' : 'Cam tắt'}
                  </span>
                </div>
              </div>
            </div>

            {/* Live Siri Answer Spotlight */}
            {(lastAssistantReply || lastGreetingBanner) && (
              <div className="rounded-2xl bg-gradient-to-r from-[#2c0d14] to-[#123026] border border-[#f2c14e]/45 px-4 py-3 shadow-lg">
                {lastAssistantReply ? (
                  <>
                    <div className="text-[11px] font-bold text-[#f2c14e]/90 mb-0.5">
                      💬 {lastAssistantReply.sender} hỏi: &ldquo;{lastAssistantReply.question}&rdquo;
                    </div>
                    <div className="text-sm xl:text-base font-bold text-[#fff8e7] leading-snug">
                      {lastAssistantReply.answer}
                    </div>
                  </>
                ) : (
                  <div className="text-sm font-bold text-emerald-200">👋 {lastGreetingBanner}</div>
                )}
              </div>
            )}

            {/* Voice + Text Ask Bar */}
            <form onSubmit={handleSubmitAsk} className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleSiriVoice}
                className={`px-4 py-2.5 rounded-2xl font-black text-sm flex items-center gap-2 transition-all shadow-lg focus:outline-none focus:ring-2 focus:ring-white ${
                  siriListening
                    ? 'bg-emerald-500 text-white animate-pulse ring-4 ring-emerald-400/40'
                    : 'bg-gradient-to-r from-[#f2c14e] to-[#d99b1e] text-[#24060a] hover:brightness-110'
                }`}
              >
                {siriListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span>{siriListening ? 'Đang nghe...' : 'Hỏi Siri Tết'}</span>
              </button>

              <div className="flex-1 min-w-[200px] relative">
                <input
                  type="text"
                  value={siriInput}
                  onChange={(e) => setSiriInput(e.target.value)}
                  placeholder='Gõ câu hỏi (VD: "Đường ra ao tôm?", "Mật khẩu Wi-Fi?")...'
                  className="w-full pl-4 pr-11 py-2.5 rounded-2xl bg-black/45 border border-[#f2c14e]/35 text-sm text-[#fff8e7] placeholder-[#f7e1b5]/45 focus:outline-none focus:border-[#f2c14e]"
                />
                <button
                  type="submit"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-xl bg-[#f2c14e]/20 hover:bg-[#f2c14e]/35 text-[#f2c14e]"
                  title="Gửi câu hỏi"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>

            {/* 1-Tap Quick Question Chips */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onAskSiri('Mật khẩu Wi-Fi là gì?', 'Khách Trên TV')}
                className="px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-xs font-bold transition-all"
              >
                📶 Mật khẩu Wi-Fi
              </button>
              {guides.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onAskSiri(g.title, 'Khách Trên TV')}
                  className="px-3 py-1.5 rounded-full bg-white/8 hover:bg-[#f2c14e]/20 border border-[#f2c14e]/25 text-[#fff8e7] text-xs font-bold transition-all"
                >
                  {g.icon} {g.title}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onAskSiri('Mấy giờ rồi?', 'Khách Trên TV')}
                className="px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/15 text-[#f7e1b5] text-xs font-semibold"
              >
                🕐 Mấy giờ rồi?
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column QR Cards: Wi-Fi QR + Party Remote QR */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Wi-Fi QR Card */}
        <div className="rounded-3xl border border-[#f2c14e]/35 bg-[#1f070c]/90 p-5 flex items-center gap-5 shadow-xl">
          <div className="shrink-0 w-40 h-40 rounded-2xl bg-[#fff9eb] p-2.5 flex items-center justify-center shadow-inner border-2 border-[#f2c14e]">
            {wifiQrDataUrl ? (
              <img src={wifiQrDataUrl} alt="QR Wi-Fi Nhà" className="w-full h-full object-contain rounded-lg" />
            ) : (
              <div className="text-center px-2">
                <Wifi className="w-9 h-9 text-[#8b0e1a] mx-auto mb-1.5" />
                <div className="text-xs font-bold text-[#3b0a12]">Chưa cài Wi-Fi</div>
                <div className="text-[11px] text-[#6b2128] mt-0.5">Bấm Cài Đặt để nhập tên &amp; mật khẩu</div>
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#f2c14e] mb-1">
              <Wifi className="w-4 h-4" />
              Bước 1 • Quét Camera Vào Wi-Fi Nhà
            </div>
            <h2 className="text-xl font-black text-[#fff8e7] truncate">
              {tetConfig.wifiSsid || 'Chưa thiết lập Wi-Fi'}
            </h2>
            {tetConfig.wifiSsid ? (
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center gap-2 text-sm text-[#f7e1b5]">
                  <span className="opacity-75">Mật khẩu:</span>
                  <span className="font-mono font-bold text-base text-[#f2c14e] bg-black/35 px-2.5 py-0.5 rounded-lg">
                    {tetConfig.wifiEncryption === 'nopass'
                      ? 'Không mật khẩu (Mở)'
                      : showWifiPass
                      ? tetConfig.wifiPassword || '(Trống)'
                      : '••••••••'}
                  </span>
                  {tetConfig.wifiEncryption !== 'nopass' && (
                    <button
                      type="button"
                      onClick={() => setShowWifiPass((v) => !v)}
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#f7e1b5]"
                      title="Ẩn/Hiện mật khẩu"
                    >
                      {showWifiPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#f7e1b5]/70">
                  Mở Camera iPhone / Android soi thẳng vào mã QR để tự động kết nối Wi-Fi.
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-[#f7e1b5]/75">
                Cài đặt tên Wi-Fi &amp; mật khẩu nhà bạn (và sửa hướng dẫn ra ao tôm, nhà vệ sinh...) để Siri Tết trả lời tự động.
              </p>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#f2c14e]/15 hover:bg-[#f2c14e]/25 border border-[#f2c14e]/45 text-[#f2c14e] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#f2c14e]"
            >
              <Settings className="w-4 h-4" />
              Cài Đặt Wi-Fi &amp; Hướng Dẫn Nhà
            </button>
          </div>
        </div>

        {/* Party Remote QR Card */}
        <div className="rounded-3xl border border-[#f2c14e]/35 bg-[#1f070c]/90 p-5 flex items-center gap-5 shadow-xl">
          <div className="shrink-0 w-40 h-40 rounded-2xl bg-white p-2.5 flex items-center justify-center shadow-inner border-2 border-[#f2c14e]">
            {remoteQrDataUrl ? (
              <img src={remoteQrDataUrl} alt="QR Remote Chơi Tết" className="w-full h-full object-contain rounded-lg" />
            ) : (
              <QrCode className="w-12 h-12 text-[#8b0e1a]" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300 mb-1">
              <QrCode className="w-4 h-4" />
              Bước 2 • Quét QR Điều Khiển &amp; Chơi Tết
            </div>
            <h2 className="text-xl font-black text-[#fff8e7]">Điện Thoại = Tay Cầm Chơi Tết</h2>
            <p className="mt-1.5 text-xs text-[#f7e1b5]/80 leading-relaxed">
              Hỏi Siri Tết, chọn bài Karaoke theo tên người hát, làm Micro không dây, đặt Lộc Xu Bầu Cua 3D, bắn pháo hoa &amp; tải ảnh Tết!
            </p>
            <div className="mt-3 font-mono text-xs text-[#f2c14e] bg-black/35 px-3 py-1.5 rounded-lg truncate border border-[#f2c14e]/25">
              {remoteUrl || 'http://<IP-MAY-TINH>:8547/karaoke/remote'}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Launch 4 Party Activities (D-Pad Friendly) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onSelectMode('karaoke')}
          className="group text-left rounded-2xl p-4 bg-gradient-to-br from-[#7c0c19] to-[#46070f] border border-[#f2c14e]/40 hover:border-[#f2c14e] focus:outline-none focus:ring-4 focus:ring-[#f2c14e] transition-all shadow-lg"
        >
          <div className="w-11 h-11 rounded-2xl bg-[#f2c14e]/20 text-[#f2c14e] flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
            <Mic className="w-5 h-5" />
          </div>
          <div className="text-base font-black text-[#fff8e7]">Karaoke Chấm Điểm</div>
          <div className="text-xs text-[#f7e1b5]/80 mt-0.5">
            Xếp bài theo tên • {queueCount} bài chờ
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectMode('camera')}
          className="group text-left rounded-2xl p-4 bg-gradient-to-br from-[#2b102c] to-[#1a081c] border border-pink-400/35 hover:border-[#f2c14e] focus:outline-none focus:ring-4 focus:ring-[#f2c14e] transition-all shadow-lg"
        >
          <div className="w-11 h-11 rounded-2xl bg-pink-400/20 text-pink-300 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
            <Camera className="w-5 h-5" />
          </div>
          <div className="text-base font-black text-[#fff8e7]">Camera Lễ Tân &amp; Ảnh</div>
          <div className="text-xs text-pink-100/80 mt-0.5">
            Tự chào khách • {photosCount} ảnh Tết
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectMode('baucua')}
          className="group text-left rounded-2xl p-4 bg-gradient-to-br from-[#5c2c06] to-[#321603] border border-amber-400/40 hover:border-[#f2c14e] focus:outline-none focus:ring-4 focus:ring-[#f2c14e] transition-all shadow-lg"
        >
          <div className="w-11 h-11 rounded-2xl bg-amber-400/20 text-amber-300 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
            <Dices className="w-5 h-5" />
          </div>
          <div className="text-base font-black text-[#fff8e7]">Bầu Cua 3D</div>
          <div className="text-xs text-amber-100/80 mt-0.5">
            Xúc xắc 3D lăn thật • Lộc Xu vui xuân
          </div>
        </button>

        <div className="rounded-2xl p-4 bg-gradient-to-br from-[#123524] to-[#0a1f15] border border-emerald-400/35 flex flex-col justify-between shadow-lg">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-400/20 text-emerald-300 flex items-center justify-center shrink-0">
              <Gift className="w-5 h-5" />
            </div>
            <div>
              <div className="text-base font-black text-[#fff8e7]">Rút Quẻ &amp; Chào</div>
              <div className="text-[11px] text-emerald-100/80">Hái lộc đầu xuân ngay!</div>
            </div>
          </div>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={onLuckyDraw}
              className="flex-1 py-2 px-2.5 rounded-xl bg-[#f2c14e] text-[#2a060a] font-black text-xs hover:brightness-110"
            >
              🧧 Rút Quẻ
            </button>
            <button
              type="button"
              onClick={onTestGreet}
              className="flex-1 py-2 px-2.5 rounded-xl bg-white/15 text-[#fff8e7] font-bold text-xs hover:bg-white/25"
            >
              👋 Chào
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
