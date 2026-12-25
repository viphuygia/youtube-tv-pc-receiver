import React, { useEffect, useState } from 'react';
import {
  Wifi,
  Mic,
  Camera,
  Dices,
  Gift,
  Settings,
  Users,
  Sparkles,
  QrCode,
  Eye,
  EyeOff
} from 'lucide-react';

export interface TetHostConfigView {
  familyName: string;
  welcomeMessage: string;
  wifiSsid: string;
  wifiPassword: string;
  wifiEncryption: 'WPA' | 'WEP' | 'nopass';
  cameraGreetingEnabled: boolean;
  cameraCooldownSec: number;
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
  onSelectMode,
  onLuckyDraw,
  onTestGreet,
  onOpenSettings
}) => {
  const [now, setNow] = useState(() => new Date());
  const [showWifiPass, setShowWifiPass] = useState(true);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const timeStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-5 p-6 overflow-y-auto">
      {/* Hero Greeting & Clock Banner */}
      <div className="relative rounded-3xl border border-[#f2c14e]/35 bg-gradient-to-br from-[#3b0a12]/95 via-[#24070c]/95 to-[#160408]/95 px-7 py-6 shadow-[0_20px_60px_rgba(0,0,0,0.45)] overflow-hidden">
        <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-[#f2c14e]/10 blur-3xl pointer-events-none" />
        <div className="flex flex-wrap items-center justify-between gap-6 relative z-10">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#f2c14e]/15 border border-[#f2c14e]/40 text-[#f2c14e] text-xs font-bold tracking-wider uppercase mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              Sảnh Chào Khách Tết • An Khang Thịnh Vượng
            </div>
            <h1 className="text-3xl xl:text-4xl font-black tracking-tight text-[#fff8e7] leading-tight">
              🏮 {tetConfig.familyName}
            </h1>
            <p className="mt-2 text-base xl:text-lg text-[#f7e1b5]/90 leading-relaxed">
              {tetConfig.welcomeMessage}
            </p>
            {lastGreetingBanner && (
              <div className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-sm font-semibold">
                <span>👋</span>
                <span>{lastGreetingBanner}</span>
              </div>
            )}
          </div>

          <div className="text-right shrink-0">
            <div className="font-mono text-5xl xl:text-6xl font-black tracking-tight text-[#f2c14e] tabular-nums drop-shadow">
              {timeStr}
            </div>
            <div className="text-sm text-[#f7e1b5]/80 capitalize mt-1">{dateStr}</div>
            <div className="mt-3 flex items-center justify-end gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-[#fff8e7]">
                <Users className="w-3.5 h-3.5 text-[#f2c14e]" />
                {connectedGuests} khách đang kết nối
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                  cameraActive
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/5 border-white/15 text-white/60'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraActive ? 'Camera Lễ Tân: Đang trực' : 'Camera Lễ Tân: Tắt'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column QR Cards: Wi-Fi QR + Party Remote QR */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Wi-Fi QR Card */}
        <div className="rounded-3xl border border-[#f2c14e]/35 bg-[#1f070c]/90 p-6 flex items-center gap-6 shadow-xl">
          <div className="shrink-0 w-44 h-44 rounded-2xl bg-[#fff9eb] p-2.5 flex items-center justify-center shadow-inner border-2 border-[#f2c14e]">
            {wifiQrDataUrl ? (
              <img src={wifiQrDataUrl} alt="QR Wi-Fi Nhà" className="w-full h-full object-contain rounded-lg" />
            ) : (
              <div className="text-center px-2">
                <Wifi className="w-10 h-10 text-[#8b0e1a] mx-auto mb-2" />
                <div className="text-xs font-bold text-[#3b0a12]">Chưa cài Wi-Fi</div>
                <div className="text-[11px] text-[#6b2128] mt-1">Bấm Cài Đặt để nhập tên & mật khẩu</div>
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#f2c14e] mb-1">
              <Wifi className="w-4 h-4" />
              Bước 1 • Quét Camera Vào Wi-Fi Nhà
            </div>
            <h2 className="text-2xl font-black text-[#fff8e7] truncate">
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
                  Mở Camera iPhone / Android soi thẳng vào mã QR để tự động kết nối Wi-Fi không cần gõ phím.
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[#f7e1b5]/75">
                Cài đặt tên Wi-Fi & mật khẩu nhà bạn để TV tự tạo mã QR cho khách tới chơi Tết quét vào mạng ngay lập tức.
              </p>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#f2c14e]/15 hover:bg-[#f2c14e]/25 border border-[#f2c14e]/45 text-[#f2c14e] text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#f2c14e]"
            >
              <Settings className="w-4 h-4" />
              {tetConfig.wifiSsid ? 'Sửa Wi-Fi & Lời Chào' : 'Cài Đặt QR Wi-Fi Ngay'}
            </button>
          </div>
        </div>

        {/* Party Remote QR Card */}
        <div className="rounded-3xl border border-[#f2c14e]/35 bg-[#1f070c]/90 p-6 flex items-center gap-6 shadow-xl">
          <div className="shrink-0 w-44 h-44 rounded-2xl bg-white p-2.5 flex items-center justify-center shadow-inner border-2 border-[#f2c14e]">
            {remoteQrDataUrl ? (
              <img src={remoteQrDataUrl} alt="QR Remote Chơi Tết" className="w-full h-full object-contain rounded-lg" />
            ) : (
              <QrCode className="w-12 h-12 text-[#8b0e1a]" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300 mb-1">
              <QrCode className="w-4 h-4" />
              Bước 2 • Quét QR Điều Khiển & Chơi Tết
            </div>
            <h2 className="text-2xl font-black text-[#fff8e7]">
              Điện Thoại = Tay Cầm Chơi Tết
            </h2>
            <p className="mt-1.5 text-sm text-[#f7e1b5]/80 leading-relaxed">
              Chọn bài Karaoke theo tên người hát, làm Micro không dây chấm điểm, đặt Lộc Xu Bầu Cua, bắn pháo hoa, gửi lời chúc & tải ảnh Tết!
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
          className="group text-left rounded-2xl p-5 bg-gradient-to-br from-[#7c0c19] to-[#46070f] border border-[#f2c14e]/40 hover:border-[#f2c14e] focus:outline-none focus:ring-4 focus:ring-[#f2c14e] transition-all shadow-lg"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#f2c14e]/20 text-[#f2c14e] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Mic className="w-6 h-6" />
          </div>
          <div className="text-lg font-black text-[#fff8e7]">Karaoke Chấm Điểm</div>
          <div className="text-xs text-[#f7e1b5]/80 mt-1">
            Xếp bài theo tên người • MC Bot • {queueCount} bài đang chờ
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectMode('camera')}
          className="group text-left rounded-2xl p-5 bg-gradient-to-br from-[#2b102c] to-[#1a081c] border border-pink-400/35 hover:border-[#f2c14e] focus:outline-none focus:ring-4 focus:ring-[#f2c14e] transition-all shadow-lg"
        >
          <div className="w-12 h-12 rounded-2xl bg-pink-400/20 text-pink-300 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Camera className="w-6 h-6" />
          </div>
          <div className="text-lg font-black text-[#fff8e7]">Camera Lễ Tân & Chụp Ảnh</div>
          <div className="text-xs text-pink-100/80 mt-1">
            Tự chào khách qua Webcam • Photobooth Tết ({photosCount} ảnh)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectMode('baucua')}
          className="group text-left rounded-2xl p-5 bg-gradient-to-br from-[#5c2c06] to-[#321603] border border-amber-400/40 hover:border-[#f2c14e] focus:outline-none focus:ring-4 focus:ring-[#f2c14e] transition-all shadow-lg"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-400/20 text-amber-300 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Dices className="w-6 h-6" />
          </div>
          <div className="text-lg font-black text-[#fff8e7]">Bầu Cua Tôm Cá</div>
          <div className="text-xs text-amber-100/80 mt-1">
            Cả nhà đặt Lộc Xu trên điện thoại • Mở bát trực tiếp trên TV
          </div>
        </button>

        <div className="rounded-2xl p-5 bg-gradient-to-br from-[#123524] to-[#0a1f15] border border-emerald-400/35 flex flex-col justify-between shadow-lg">
          <div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-400/20 text-emerald-300 flex items-center justify-center mb-3">
              <Gift className="w-6 h-6" />
            </div>
            <div className="text-lg font-black text-[#fff8e7]">Rút Quẻ & Chào Khách</div>
            <div className="text-xs text-emerald-100/80 mt-1">
              Hái lộc đầu xuân hoặc cho MC Bot chào khách ngay!
            </div>
          </div>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={onLuckyDraw}
              className="flex-1 py-2 px-3 rounded-xl bg-[#f2c14e] text-[#2a060a] font-black text-xs hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-white"
            >
              🧧 Rút Quẻ
            </button>
            <button
              type="button"
              onClick={onTestGreet}
              className="flex-1 py-2 px-3 rounded-xl bg-white/15 text-[#fff8e7] font-bold text-xs hover:bg-white/25 focus:outline-none focus:ring-2 focus:ring-[#f2c14e]"
            >
              👋 Chào Khách
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
