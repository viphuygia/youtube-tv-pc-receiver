import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Sparkles,
  Trash2,
  RefreshCw,
  Hand,
  Image as ImageIcon,
  Wifi
} from 'lucide-react';
import { playPartySfx } from './audioEngine';

export interface TetPhotoItemView {
  id: string;
  filename: string;
  url: string;
  caption: string;
  takenBy: string;
  createdAt: number;
}

interface Props {
  familyName: string;
  wifiSsid: string;
  wifiQrDataUrl: string;
  cameraGreetingEnabled: boolean;
  photos: TetPhotoItemView[];
  onCameraActiveChange: (active: boolean) => void;
  onTriggerGreet: (force?: boolean, guestName?: string) => void;
  onVoiceCommand: (transcript: string) => void;
  onPhotoUploaded: () => void;
}

export const TetCameraLobby: React.FC<Props> = ({
  familyName,
  wifiSsid,
  wifiQrDataUrl,
  cameraGreetingEnabled,
  photos,
  onCameraActiveChange,
  onTriggerGreet,
  onVoiceCommand,
  onPhotoUploaded
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const motionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [motionScore, setMotionScore] = useState(0);
  const [autoGreetOn, setAutoGreetOn] = useState(cameraGreetingEnabled);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [flashActive, setFlashActive] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [lastVoiceText, setLastVoiceText] = useState('');

  useEffect(() => {
    setAutoGreetOn(cameraGreetingEnabled);
  }, [cameraGreetingEnabled]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevFrameRef.current = null;
    setCameraOn(false);
    setMotionScore(0);
    onCameraActiveChange(false);
  }, [onCameraActiveChange]);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      setCameraError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Trình duyệt này không hỗ trợ truy cập Camera (cần mở qua localhost hoặc HTTPS).');
          return;
        }
        stopCamera();
        const constraints: MediaStreamConstraints = {
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: false
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraOn(true);
        onCameraActiveChange(true);

        const all = await navigator.mediaDevices.enumerateDevices();
        const cams = all.filter((d) => d.kind === 'videoinput');
        setDevices(cams);
        if (!deviceId && cams.length > 0) {
          setSelectedDeviceId(cams[0].deviceId);
        }
      } catch (err: any) {
        setCameraError(err?.message || 'Không thể mở Camera. Hãy cắm Webcam USB và cấp quyền truy cập.');
        setCameraOn(false);
        onCameraActiveChange(false);
      }
    },
    [onCameraActiveChange, stopCamera]
  );

  // Auto-start camera when entering Camera Lobby
  useEffect(() => {
    startCamera();
    return () => {
      stopCamera();
      try {
        recognitionRef.current?.stop();
      } catch {}
    };
  }, []);

  // Real-time lightweight motion / arrival detector (64x36 frame diff @ 2Hz)
  useEffect(() => {
    if (!cameraOn) return;
    const timer = setInterval(() => {
      const video = videoRef.current;
      const canvas = motionCanvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const w = 64;
      const h = 36;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(video, 0, 0, w, h);
      const curr = ctx.getImageData(0, 0, w, h).data;
      const prev = prevFrameRef.current;

      if (prev && prev.length === curr.length) {
        let changed = 0;
        const totalPixels = w * h;
        for (let i = 0; i < curr.length; i += 4) {
          const diff =
            Math.abs(curr[i] - prev[i]) +
            Math.abs(curr[i + 1] - prev[i + 1]) +
            Math.abs(curr[i + 2] - prev[i + 2]);
          if (diff > 55) changed++;
        }
        const pct = Math.min(100, Math.round((changed / totalPixels) * 100));
        setMotionScore(pct);
        if (autoGreetOn && pct >= 14) {
          onTriggerGreet(false);
        }
      }
      prevFrameRef.current = new Uint8ClampedArray(curr);
    }, 550);

    return () => clearInterval(timer);
  }, [cameraOn, autoGreetOn, onTriggerGreet]);

  // Capture Tết Framed Photo with 3-2-1 countdown
  const captureFramedPhoto = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !cameraOn || savingPhoto) return;

    setSavingPhoto(true);
    try {
      for (const n of [3, 2, 1]) {
        setCountdown(n);
        playPartySfx('drum');
        await new Promise((r) => setTimeout(r, 850));
      }
      setCountdown(null);
      setFlashActive(true);
      playPartySfx('firework');
      setTimeout(() => setFlashActive(false), 320);

      const cw = 1280;
      const ch = 720;
      const out = document.createElement('canvas');
      out.width = cw;
      out.height = ch;
      const ctx = out.getContext('2d');
      if (!ctx) return;

      // Mirror video nicely like a photo booth
      ctx.save();
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, cw, ch);
      ctx.restore();

      // Imperial Gold & Lacquer Tết Frame overlay
      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 18;
      ctx.strokeRect(9, 9, cw - 18, ch - 18);
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 6;
      ctx.strokeRect(24, 24, cw - 48, ch - 48);

      // Bottom celebratory banner
      const grad = ctx.createLinearGradient(0, ch - 115, 0, ch);
      grad.addColorStop(0, 'rgba(36, 7, 12, 0)');
      grad.addColorStop(0.45, 'rgba(36, 7, 12, 0.85)');
      grad.addColorStop(1, 'rgba(20, 4, 7, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(18, ch - 115, cw - 36, 97);

      ctx.fillStyle = '#f2c14e';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillText(`🧧 CHÚC MỪNG NĂM MỚI • ${familyName}`, 48, ch - 52);

      ctx.fillStyle = '#fff8e7';
      ctx.font = '600 20px system-ui, sans-serif';
      const stamp = new Date().toLocaleString('vi-VN');
      ctx.fillText(`📸 Kỷ niệm Xuân • ${stamp}`, 48, ch - 24);

      const imageDataUrl = out.toDataURL('image/jpeg', 0.86);
      await fetch('/api/tet/photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl,
          caption: `Chúc Mừng Năm Mới — ${familyName}`,
          takenBy: 'Camera TV'
        })
      });
      onPhotoUploaded();
    } finally {
      setCountdown(null);
      setSavingPhoto(false);
    }
  }, [cameraOn, familyName, onPhotoUploaded, savingPhoto]);

  // Vietnamese Voice Interaction (SpeechRecognition)
  const toggleVoiceAssistant = useCallback(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setLastVoiceText('Trình duyệt không hỗ trợ nhận diện giọng nói (Chrome/Edge trên Windows hỗ trợ tốt nhất).');
      return;
    }
    if (voiceListening) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setVoiceListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'vi-VN';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event: any) => {
      const last = event.results[event.results.length - 1];
      const text = (last?.[0]?.transcript || '').trim();
      if (!text) return;
      setLastVoiceText(text);
      const lower = text.toLowerCase();
      if (lower.includes('chụp ảnh') || lower.includes('chụp hình') || lower.includes('cười lên')) {
        captureFramedPhoto();
      } else {
        onVoiceCommand(text);
      }
    };
    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);
    recognitionRef.current = rec;
    rec.start();
    setVoiceListening(true);
    setLastVoiceText('Đang nghe... Hãy nói "Chúc Tết", "Mật khẩu Wi-Fi", "Chụp ảnh", "Rút quẻ" hoặc "Mở Karaoke"!');
  }, [captureFramedPhoto, onVoiceCommand, voiceListening]);

  const deletePhoto = async (id: string) => {
    await fetch(`/api/tet/photos/${id}`, { method: 'DELETE' });
    onPhotoUploaded();
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-5 p-5 overflow-hidden">
      {/* Hidden small canvas for motion detection */}
      <canvas ref={motionCanvasRef} className="hidden" />

      {/* Left 8 cols: Live Camera Stage + Photobooth Frame */}
      <div className="xl:col-span-8 flex flex-col min-h-0 gap-4">
        <div className="relative flex-1 min-h-[320px] rounded-3xl overflow-hidden border-2 border-[#f2c14e]/55 bg-[#120407] shadow-2xl">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />

          {/* Decorative Tết Gold Corner Overlay */}
          <div className="pointer-events-none absolute inset-3 rounded-2xl border border-[#f2c14e]/45" />
          <div className="pointer-events-none absolute top-5 left-6 px-3.5 py-1.5 rounded-full bg-[#24070c]/85 border border-[#f2c14e]/50 text-[#f2c14e] text-xs font-bold flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${cameraOn ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'}`} />
            {cameraOn ? 'LỄ TÂN CAMERA AI • ĐANG TRỰC TẾT' : 'CAMERA CHƯA BẬT'}
            {cameraOn && (
              <span className="ml-2 font-mono text-[#fff8e7]/80">Chuyển động: {motionScore}%</span>
            )}
          </div>

          {/* Floating Mini Wi-Fi QR in corner of Camera screen */}
          {wifiQrDataUrl && (
            <div className="absolute top-5 right-6 bg-[#fff9eb]/95 rounded-2xl p-2 border-2 border-[#f2c14e] shadow-xl flex items-center gap-2.5">
              <img src={wifiQrDataUrl} alt="Wi-Fi QR" className="w-16 h-16 rounded-md" />
              <div className="pr-1">
                <div className="text-[10px] font-black uppercase text-[#8b0e1a] flex items-center gap-1">
                  <Wifi className="w-3 h-3" /> Quét Wi-Fi
                </div>
                <div className="text-xs font-bold text-[#1a0608] max-w-[110px] truncate">{wifiSsid}</div>
              </div>
            </div>
          )}

          {/* Bottom Tết Banner */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#160408]/95 via-[#160408]/55 to-transparent px-6 py-4 flex items-end justify-between">
            <div>
              <div className="text-xl font-black text-[#f2c14e]">🧧 CHÚC MỪNG NĂM MỚI • {familyName}</div>
              <div className="text-xs text-[#fff8e7]/80 mt-0.5">
                Đứng trước Camera để Bot tự chào hỏi • Bấm "Chụp Ảnh Tết" để lưu kỷ niệm lên điện thoại cả nhà!
              </div>
            </div>
          </div>

          {/* 3-2-1 Countdown Overlay */}
          {countdown !== null && (
            <div className="absolute inset-0 bg-black/45 flex items-center justify-center z-20">
              <div className="text-[140px] font-black text-[#f2c14e] drop-shadow-[0_10px_40px_rgba(242,193,78,0.85)] animate-bounce">
                {countdown}
              </div>
            </div>
          )}

          {/* Flash Overlay */}
          {flashActive && <div className="absolute inset-0 bg-white z-30 transition-opacity" />}

          {/* Camera Off / Error State */}
          {!cameraOn && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#180509]/95">
              <CameraOff className="w-14 h-14 text-[#f2c14e]/60 mb-3" />
              <div className="text-xl font-black text-[#fff8e7]">Cắm Webcam USB hoặc bật Camera máy tính</div>
              <p className="text-sm text-[#f7e1b5]/75 max-w-md mt-2">
                {cameraError || 'Bật Camera để TV tự động chào khách tới xông đất, giao tiếp giọng nói và chụp ảnh kỷ niệm Tết.'}
              </p>
              <button
                type="button"
                onClick={() => startCamera(selectedDeviceId || undefined)}
                className="mt-4 px-5 py-2.5 rounded-xl bg-[#f2c14e] text-[#2a060a] font-black text-sm hover:brightness-110"
              >
                📷 Bật Camera Ngay
              </button>
            </div>
          )}
        </div>

        {/* Camera Control Bar */}
        <div className="rounded-2xl border border-[#f2c14e]/30 bg-[#1f070c]/95 p-3.5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!cameraOn || savingPhoto}
            onClick={captureFramedPhoto}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#f2c14e] to-[#e09f24] text-[#24060a] font-black text-sm disabled:opacity-40 flex items-center gap-2 focus:outline-none focus:ring-2 focus:ring-white"
          >
            <Camera className="w-4 h-4" />
            {savingPhoto ? 'Đang chụp...' : '📸 Chụp Ảnh Tết (3s)'}
          </button>

          <button
            type="button"
            onClick={() => onTriggerGreet(true)}
            className="px-4 py-2.5 rounded-xl bg-[#7c0c19] hover:bg-[#991b1b] border border-[#f2c14e]/40 text-[#fff8e7] font-bold text-sm flex items-center gap-2"
          >
            <Hand className="w-4 h-4 text-[#f2c14e]" />
            Chào Khách Ngay
          </button>

          <button
            type="button"
            onClick={toggleVoiceAssistant}
            className={`px-4 py-2.5 rounded-xl border font-bold text-sm flex items-center gap-2 ${
              voiceListening
                ? 'bg-emerald-600 border-emerald-300 text-white animate-pulse'
                : 'bg-white/10 hover:bg-white/15 border-white/20 text-[#fff8e7]'
            }`}
          >
            {voiceListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {voiceListening ? 'Đang Nghe Giọng Nói...' : '🎙️ Giao Tiếp Giọng Nói'}
          </button>

          <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-[#f7e1b5] cursor-pointer">
            <input
              type="checkbox"
              checked={autoGreetOn}
              onChange={(e) => setAutoGreetOn(e.target.checked)}
              className="accent-[#f2c14e] w-4 h-4"
            />
            Tự chào khi có người bước vào
          </label>

          {devices.length > 1 && (
            <select
              value={selectedDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                startCamera(e.target.value);
              }}
              className="bg-black/40 border border-[#f2c14e]/35 text-[#fff8e7] text-xs rounded-lg px-2.5 py-2"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Webcam ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => (cameraOn ? stopCamera() : startCamera(selectedDeviceId || undefined))}
            className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#fff8e7]"
            title={cameraOn ? 'Tắt Camera' : 'Bật lại Camera'}
          >
            {cameraOn ? <CameraOff className="w-4 h-4" /> : <RefreshCw className="w-4 h-4" />}
          </button>
        </div>

        {lastVoiceText && (
          <div className="px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-100 text-xs flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
            <span className="truncate">🎙️ {lastVoiceText}</span>
          </div>
        )}
      </div>

      {/* Right 4 cols: Album Ảnh Tết Gia Đình */}
      <div className="xl:col-span-4 rounded-3xl border border-[#f2c14e]/30 bg-[#1c060a]/95 p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-[#f2c14e]" />
            <h3 className="text-base font-black text-[#fff8e7]">Album Ảnh Tết ({photos.length})</h3>
          </div>
          <span className="text-[11px] text-[#f7e1b5]/70">Tải về trên Remote</span>
        </div>

        {photos.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 text-[#f7e1b5]/65">
            <Camera className="w-10 h-10 mb-2 opacity-50" />
            <div className="text-sm font-bold text-[#fff8e7]/80">Chưa có ảnh kỷ niệm nào</div>
            <div className="text-xs mt-1">
              Bấm "📸 Chụp Ảnh Tết" để chụp ảnh khung vàng Tết — mọi người trong nhà có thể tải ảnh ngay trên điện thoại!
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {photos.map((p) => (
              <div
                key={p.id}
                className="group relative rounded-2xl overflow-hidden border border-[#f2c14e]/30 bg-black/40"
              >
                <img src={p.url} alt={p.caption} className="w-full aspect-video object-cover" />
                <div className="p-2.5 flex items-center justify-between gap-2 bg-[#24070c]/90">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#fff8e7] truncate">{p.caption}</div>
                    <div className="text-[10px] text-[#f7e1b5]/70">
                      {new Date(p.createdAt).toLocaleTimeString('vi-VN')} • {p.takenBy}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deletePhoto(p.id)}
                    className="p-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/40 text-red-200"
                    title="Xóa ảnh"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
