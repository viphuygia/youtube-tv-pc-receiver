import React, { useEffect, useRef, useState } from 'react';
import {
  Music, ListMusic, Sparkles, Bot, Mic, MicOff, Search,
  User, Users, ArrowUp, Play, Pause, SkipForward, Award,
  Trash2, Send, Gift, Trophy, Edit3, Check, X, Volume2, VolumeX,
  Dices, Camera, Wifi, Download, Tv
} from 'lucide-react';
import {
  BOT_PERSONALITIES,
  TET_KARAOKE_CATALOG,
  BotPersonality,
  KaraokeSongPreset,
  ScoreResult,
  formatSingerDisplay
} from './karaokeCatalog';
import { startMicCapture } from './audioEngine';
import type { TetHostConfigView } from './TetWelcomeLobby';
import type { TetPhotoItemView } from './TetCameraLobby';
import type { BauCuaFace, BauCuaStateView } from './TetBauCuaBoard';

interface QueueItem {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  singerName: string;
  coSingerName?: string;
  requestedBy: string;
  priority: boolean;
  addedAt: number;
}

interface CurrentSong extends QueueItem {
  status: 'playing' | 'paused' | 'scoring';
  startedAt: number;
}

interface RoomState {
  tvMode?: 'lobby' | 'karaoke' | 'baucua' | 'camera';
  tetConfig?: TetHostConfigView;
  wifiQrDataUrl?: string;
  photos?: TetPhotoItemView[];
  bauCua?: BauCuaStateView;
  currentSong: CurrentSong | null;
  queue: QueueItem[];
  leaderboard: ScoreResult[];
  lastScore: ScoreResult | null;
  botConfig: {
    personality: BotPersonality;
    voiceEnabled: boolean;
    autoComment: boolean;
  };
  connectedGuests: number;
}

const BAU_CUA_OPTIONS: { id: BauCuaFace; emoji: string; label: string }[] = [
  { id: 'bau', emoji: '🍐', label: 'Bầu' },
  { id: 'cua', emoji: '🦀', label: 'Cua' },
  { id: 'tom', emoji: '🦐', label: 'Tôm' },
  { id: 'ca', emoji: '🐟', label: 'Cá' },
  { id: 'ga', emoji: '🐓', label: 'Gà' },
  { id: 'nai', emoji: '🦌', label: 'Nai' }
];

const QUICK_WISHES = [
  'Chúc Mừng Năm Mới 2027! 🎆',
  'Hát hay quá trời ơi! 👏',
  'Lì xì đầu năm đi ca sĩ ơi! 🧧',
  '100 điểm không có nhưng! 🔥',
  'Vạn Sự Như Ý · An Khang Thịnh Vượng 🌸'
];

export default function KaraokeRemoteApp() {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [connected, setConnected] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'songs' | 'queue' | 'party' | 'tet' | 'bot'>('songs');
  const [tetSubTab, setTetSubTab] = useState<'baucua' | 'photos' | 'wifi'>('baucua');
  const [betAmount, setBetAmount] = useState<number>(100);
  const [wifiSsidInput, setWifiSsidInput] = useState<string>('');
  const [wifiPassInput, setWifiPassInput] = useState<string>('');
  const [familyNameInput, setFamilyNameInput] = useState<string>('');
  const [wifiFormInit, setWifiFormInit] = useState<boolean>(false);
  const [siriQuestion, setSiriQuestion] = useState<string>('');
  const [siriAnswer, setSiriAnswer] = useState<string>('');
  const [siriLoading, setSiriLoading] = useState<boolean>(false);

  const askSiri = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setSiriLoading(true);
    try {
      const r = await fetch('/api/tet/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed, sender: myName.trim() || 'Khách' })
      });
      const d = await r.json();
      if (d?.answer) {
        setSiriAnswer(d.answer);
        showToast('🎙️ Bé Lân 3D đang trả lời trên TV!');
      }
    } finally {
      setSiriLoading(false);
    }
  };

  // Guest identity & song singer assignment
  const [myName, setMyName] = useState<string>(() => {
    try {
      return localStorage.getItem('yt_karaoke_guest_name') || '';
    } catch {
      return '';
    }
  });
  const [singerInput, setSingerInput] = useState<string>(() => {
    try {
      return localStorage.getItem('yt_karaoke_guest_name') || '';
    } catch {
      return '';
    }
  });
  const [coSingerInput, setCoSingerInput] = useState<string>('');

  // Search & Catalog
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<Array<{ videoId: string; title: string; artist: string; durationLabel?: string; thumbnail?: string }>>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [catalogCat, setCatalogCat] = useState<'tet' | 'bolero' | 'nhac-tre' | 'remix' | 'all'>('tet');
  const [toastMsg, setToastMsg] = useState<string>('');

  // Inline singer edit in queue
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSingerVal, setEditSingerVal] = useState<string>('');
  const [editCoSingerVal, setEditCoSingerVal] = useState<string>('');

  // Party interactions & Wireless Phone Mic
  const [wishText, setWishText] = useState<string>('');
  const [botChatInput, setBotChatInput] = useState<string>('');
  const [phoneMicOn, setPhoneMicOn] = useState<boolean>(false);
  const [phoneMicEnergy, setPhoneMicEnergy] = useState<number>(0);
  const [phoneMicError, setPhoneMicError] = useState<string>('');
  const stopMicRef = useRef<(() => void) | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? '' : cur)), 2400);
  };

  useEffect(() => {
    try {
      localStorage.setItem('yt_karaoke_guest_name', myName);
    } catch {}
    if (wsRef.current?.readyState === WebSocket.OPEN && myName.trim()) {
      wsRef.current.send(JSON.stringify({ type: 'register', role: 'remote', name: myName.trim() }));
    }
  }, [myName]);

  useEffect(() => {
    fetch('/api/karaoke/state')
      .then((r) => r.json())
      .then((d) => {
        if (d.state) setRoom(d.state);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/karaoke`;
    let ws: WebSocket;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        ws.send(JSON.stringify({ type: 'register', role: 'remote', name: myName.trim() || 'Khách' }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'karaoke_state' && msg.state) {
            setRoom(msg.state);
          }
        } catch {}
      };

      ws.onclose = () => {
        setConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try { ws?.close(); } catch {}
      stopMicRef.current?.();
    };
  }, []);

  const sendWs = (payload: Record<string, any>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const sendControl = async (payload: Record<string, any>) => {
    try {
      await fetch('/api/karaoke/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {}
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(`/api/karaoke/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      setSearchResults(Array.isArray(data.results) ? data.results : []);
    } catch {
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddSong = async (song: { videoId: string; title: string; artist: string }, priority = false) => {
    const finalSinger = singerInput.trim() || myName.trim() || 'Khách Xuân';
    if (!myName.trim() && singerInput.trim()) {
      setMyName(singerInput.trim());
    }
    const res = await fetch('/api/karaoke/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoId: song.videoId,
        title: song.title,
        artist: song.artist,
        singerName: finalSinger,
        coSingerName: coSingerInput.trim() || undefined,
        requestedBy: myName.trim() || finalSinger,
        priority
      })
    }).catch(() => null);

    if (res && res.ok) {
      showToast(
        priority
          ? `🧧 Đã ưu tiên "${song.title}" cho ${formatSingerDisplay(finalSinger, coSingerInput)}!`
          : `✅ Đã xếp "${song.title}" cho ${formatSingerDisplay(finalSinger, coSingerInput)}`
      );
    }
  };

  const handleQueuePatch = async (id: string, body: Record<string, any>) => {
    await fetch(`/api/karaoke/queue/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).catch(() => {});
  };

  const handleQueueDelete = async (id: string) => {
    await fetch(`/api/karaoke/queue/${id}`, { method: 'DELETE' }).catch(() => {});
  };

  const startEditSinger = (item: QueueItem) => {
    setEditingId(item.id);
    setEditSingerVal(item.singerName);
    setEditCoSingerVal(item.coSingerName || '');
  };

  const saveEditSinger = async (id: string) => {
    if (!editSingerVal.trim()) return;
    await handleQueuePatch(id, {
      singerName: editSingerVal.trim(),
      coSingerName: editCoSingerVal.trim()
    });
    setEditingId(null);
    showToast('Đã cập nhật tên người hát!');
  };

  const togglePhoneMic = async () => {
    if (phoneMicOn) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setPhoneMicOn(false);
      setPhoneMicEnergy(0);
      return;
    }
    setPhoneMicError('');
    try {
      const stopFn = await startMicCapture((telemetry) => {
        setPhoneMicEnergy(telemetry.energy);
        sendWs({
          type: 'audio_telemetry',
          ...telemetry,
          source: 'phone',
          owner: myName.trim() || singerInput.trim() || 'Điện thoại'
        });
      });
      stopMicRef.current = stopFn;
      setPhoneMicOn(true);
      showToast('🎙️ Đã bật Mic Không Dây chấm điểm lên TV!');
    } catch (err: any) {
      setPhoneMicError(
        err?.message || 'Trình duyệt chặn micro qua HTTP LAN — vẫn có thể chấm điểm qua Mic TV hoặc tương tác cổ vũ!'
      );
    }
  };

  const sendReaction = (kind: string) => {
    sendWs({ type: 'reaction', kind, sender: myName.trim() || 'Khách' });
  };

  const sendSfx = (sound: string) => {
    sendWs({ type: 'sfx', sound, sender: myName.trim() || 'Khách' });
  };

  const handleSendWish = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = wishText.trim();
    if (!clean) return;
    sendWs({ type: 'danmaku', text: clean, sender: myName.trim() || 'Khách', color: '#F3D06B' });
    setWishText('');
    showToast('✨ Đã bắn lời chúc lên màn hình TV!');
  };

  const handleSendBotChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = botChatInput.trim();
    if (!clean) return;
    setBotChatInput('');
    await sendControl({ action: 'botChat', text: clean, sender: myName.trim() || 'Khách' });
    showToast('🤖 MC Bot đã trả lời trên màn hình TV!');
  };

  const currentSong = room?.currentSong || null;
  const queue = room?.queue || [];
  const leaderboard = room?.leaderboard || [];
  const botConfig = room?.botConfig || { personality: 'tao-quan' as BotPersonality, voiceEnabled: true, autoComment: true };

  const displayedSongs: Array<{ videoId: string; title: string; artist: string; durationLabel?: string }> =
    searchResults.length > 0
      ? searchResults
      : catalogCat === 'all'
        ? TET_KARAOKE_CATALOG
        : TET_KARAOKE_CATALOG.filter((s: KaraokeSongPreset) => s.category === catalogCat);

  return (
    <div className="min-h-screen bg-[#100709] text-[#FAF5EB] flex flex-col pb-20">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#16080c]/95 backdrop-blur-lg border-b border-[#D4AF37]/25 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#B91C1C] to-[#7F1D1D] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-[#F3D06B]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-[#FFF8E7] leading-tight truncate">
              KARAOKE TẾT REMOTE
            </h1>
            <div className="text-[11px] font-mono flex items-center gap-1.5 text-[#C9B3A5]">
              <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
              <span>{connected ? 'Đã kết nối TV' : 'Đang kết nối...'}</span>
            </div>
          </div>
        </div>

        {/* Quick My Name Input */}
        <div className="flex items-center gap-1.5 bg-[#0d0507] border border-[#D4AF37]/30 rounded-xl px-2.5 py-1.5 max-w-[160px]">
          <User className="w-3.5 h-3.5 text-[#F3D06B] shrink-0" />
          <input
            type="text"
            value={myName}
            onChange={(e) => {
              setMyName(e.target.value);
              if (!singerInput || singerInput === myName) setSingerInput(e.target.value);
            }}
            placeholder="Tên của bạn..."
            className="w-full bg-transparent text-xs text-white placeholder-[#8D7366] focus:outline-none"
          />
        </div>
      </header>

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#1e0c11]/95 border border-[#D4AF37]/60 text-xs font-bold text-[#F3D06B] shadow-2xl whitespace-nowrap max-w-[92vw] truncate">
          {toastMsg}
        </div>
      )}

      {/* Now Singing Mini Strip */}
      {currentSong && (
        <div className="mx-3 mt-3 p-3 rounded-2xl bg-gradient-to-r from-[#280e14] to-[#19090d] border border-[#D4AF37]/35 flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="px-2 py-0.5 rounded-md bg-[#D4AF37] text-[#1A090D] text-[10px] font-extrabold truncate">
                🎤 {formatSingerDisplay(currentSong.singerName, currentSong.coSingerName)}
              </span>
              <span className="text-[10px] font-mono text-[#C9B3A5] uppercase">Đang hát</span>
            </div>
            <div className="text-xs font-bold text-white truncate">{currentSong.title}</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => sendControl({ action: currentSong.status === 'paused' ? 'play' : 'pause' })}
              className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white active:scale-95"
            >
              {currentSong.status === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
            <button
              onClick={() => sendControl({ action: 'finishAndScore' })}
              className="px-2.5 h-8 rounded-lg bg-[#D4AF37] text-[#1A090D] text-[11px] font-extrabold active:scale-95"
            >
              Chấm điểm
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Views */}
      <main className="flex-1 p-3.5 space-y-3.5 max-w-lg w-full mx-auto">
        {activeTab === 'songs' && (
          <>
            {/* Singer Name Selector Card */}
            <div className="p-3.5 rounded-2xl bg-[#190a0e] border border-[#D4AF37]/30 space-y-2.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#F3D06B] font-bold flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>Xếp Bài Cho Ai Hát?</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={singerInput}
                  onChange={(e) => setSingerInput(e.target.value)}
                  placeholder="Tên người hát (VD: Chú Ba)"
                  className="px-3 py-2 rounded-xl bg-[#0d0507] border border-white/15 text-xs text-white placeholder-[#8D7366] focus:border-[#F3D06B] focus:outline-none"
                />
                <input
                  type="text"
                  value={coSingerInput}
                  onChange={(e) => setCoSingerInput(e.target.value)}
                  placeholder="Song ca cùng (tùy chọn)"
                  className="px-3 py-2 rounded-xl bg-[#0d0507] border border-white/15 text-xs text-white placeholder-[#8D7366] focus:border-[#F3D06B] focus:outline-none"
                />
              </div>
            </div>

            {/* Search Bar */}
            <form onSubmit={handleSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#A38A7C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm bài hát Karaoke hoặc dán link YouTube..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#190a0e] border border-white/15 text-xs text-white placeholder-[#8D7366] focus:border-[#F3D06B] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isSearching}
                className="px-4 py-2.5 rounded-xl bg-[#B91C1C] active:scale-95 text-white text-xs font-bold shrink-0"
              >
                {isSearching ? '...' : 'Tìm'}
              </button>
            </form>

            {/* Category Filter */}
            {searchResults.length === 0 ? (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {[
                  { id: 'tet', label: '🧧 Nhạc Tết' },
                  { id: 'bolero', label: '🎸 Bolero' },
                  { id: 'nhac-tre', label: '🎵 Nhạc Trẻ' },
                  { id: 'remix', label: '🔥 Remix' },
                  { id: 'all', label: 'Tất cả' }
                ].map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setCatalogCat(c.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                      catalogCat === c.id
                        ? 'bg-[#D4AF37] text-[#1A090D]'
                        : 'bg-[#190a0e] text-[#C9B3A5] border border-white/10'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                onClick={() => { setSearchResults([]); setSearchQuery(''); }}
                className="text-xs text-[#F3D06B] font-semibold"
              >
                ← Quay lại kho nhạc Tết tuyển chọn
              </button>
            )}

            {/* Song Cards */}
            <div className="space-y-2.5">
              {displayedSongs.map((song) => (
                <div
                  key={song.videoId}
                  className="p-3 rounded-2xl bg-[#190a0e] border border-white/8 space-y-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white leading-snug">{song.title}</div>
                    <div className="text-[11px] text-[#A38A7C] mt-0.5">
                      {song.artist} {song.durationLabel ? `· ${song.durationLabel}` : ''}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => handleAddSong(song, false)}
                      className="py-2 rounded-xl bg-[#991B1B] active:scale-95 text-white text-xs font-bold"
                    >
                      + Xếp bài
                    </button>
                    <button
                      onClick={() => handleAddSong(song, true)}
                      className="py-2 rounded-xl bg-[#D4AF37]/20 border border-[#D4AF37]/45 active:scale-95 text-[#F3D06B] text-xs font-bold"
                    >
                      🧧 Ưu tiên lên đầu
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {activeTab === 'queue' && (
          <div className="space-y-3">
            {/* Stage Playback Controls */}
            {currentSong && (
              <div className="p-3.5 rounded-2xl bg-[#1d0b10] border border-[#D4AF37]/35 space-y-2.5">
                <div className="text-[11px] font-mono uppercase text-[#F3D06B] font-bold">ĐIỀU KHIỂN SÂN KHẤU</div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => sendControl({ action: currentSong.status === 'paused' ? 'play' : 'pause' })}
                    className="py-2.5 rounded-xl bg-white/10 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    {currentSong.status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    <span>{currentSong.status === 'paused' ? 'Phát' : 'Dừng'}</span>
                  </button>
                  <button
                    onClick={() => sendControl({ action: 'finishAndScore' })}
                    className="py-2.5 rounded-xl bg-[#D4AF37] text-[#1A090D] text-xs font-extrabold flex items-center justify-center gap-1"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Chấm điểm</span>
                  </button>
                  <button
                    onClick={() => sendControl({ action: 'next' })}
                    className="py-2.5 rounded-xl bg-[#991B1B] text-white text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Bài tiếp</span>
                  </button>
                </div>
              </div>
            )}

            <div className="text-xs font-mono uppercase tracking-wider text-[#C9B3A5] flex justify-between px-1">
              <span>HÀNG ĐỢI THEO TÊN NGƯỜI</span>
              <span>{queue.length} bài</span>
            </div>

            {queue.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[#190a0e] border border-white/8 text-center text-xs text-[#A38A7C]">
                Hàng đợi đang trống. Sang tab &quot;Chọn bài&quot; để thêm bài nhé!
              </div>
            ) : (
              queue.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-2xl bg-[#190a0e] border border-white/10 space-y-2.5"
                >
                  {editingId === item.id ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editSingerVal}
                          onChange={(e) => setEditSingerVal(e.target.value)}
                          placeholder="Tên người hát"
                          className="px-2.5 py-1.5 rounded-lg bg-[#0d0507] border border-[#F3D06B]/50 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={editCoSingerVal}
                          onChange={(e) => setEditCoSingerVal(e.target.value)}
                          placeholder="Song ca (tùy chọn)"
                          className="px-2.5 py-1.5 rounded-lg bg-[#0d0507] border border-white/15 text-xs text-white"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => saveEditSinger(item.id)}
                          className="flex-1 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Lưu tên
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-bold text-[#F3D06B]">#{idx + 1}</span>
                          <span className="px-2.5 py-0.5 rounded-md bg-[#991B1B] text-white text-xs font-bold truncate">
                            {formatSingerDisplay(item.singerName, item.coSingerName)}
                          </span>
                        </div>
                        <button
                          onClick={() => startEditSinger(item)}
                          className="px-2 py-1 rounded-lg bg-white/8 text-[11px] text-[#F3D06B] flex items-center gap-1 shrink-0"
                        >
                          <Edit3 className="w-3 h-3" /> Đổi tên
                        </button>
                      </div>
                      <div className="text-xs font-semibold text-white">{item.title}</div>
                      <div className="flex items-center gap-1.5 pt-1">
                        {idx > 0 && (
                          <button
                            onClick={() => handleQueuePatch(item.id, { action: 'top' })}
                            className="flex-1 py-1.5 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#F3D06B] text-[11px] font-bold flex items-center justify-center gap-1"
                          >
                            <ArrowUp className="w-3 h-3" /> Lên đầu
                          </button>
                        )}
                        <button
                          onClick={() => handleQueuePatch(item.id, { action: 'playNow' })}
                          className="flex-1 py-1.5 rounded-lg bg-emerald-900/50 border border-emerald-500/35 text-emerald-200 text-[11px] font-bold flex items-center justify-center gap-1"
                        >
                          <Play className="w-3 h-3" /> Hát ngay
                        </button>
                        <button
                          onClick={() => handleQueueDelete(item.id)}
                          className="px-3 py-1.5 rounded-lg bg-red-950/60 border border-red-500/30 text-red-300 text-[11px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'party' && (
          <div className="space-y-4">
            {/* Wireless Phone Mic Card */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#230c12] to-[#15080b] border border-[#D4AF37]/35 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-extrabold text-[#F3D06B]">🎙️ MIC KHÔNG DÂY CHẤM ĐIỂM</div>
                  <div className="text-[11px] text-[#C9B3A5] mt-0.5">
                    Dùng micro điện thoại truyền tín hiệu giọng hát lên TV để chấm điểm!
                  </div>
                </div>
                <button
                  onClick={togglePhoneMic}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shrink-0 ${
                    phoneMicOn
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#B91C1C] text-white'
                  }`}
                >
                  {phoneMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span>{phoneMicOn ? 'Đang thu' : 'Bật Mic'}</span>
                </button>
              </div>
              {phoneMicOn && (
                <div className="space-y-1">
                  <div className="w-full h-2.5 rounded-full bg-black/50 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 via-[#F3D06B] to-red-500 transition-all duration-100"
                      style={{ width: `${phoneMicEnergy}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-mono text-emerald-300 text-right tabular-nums">
                    Cường độ giọng: {phoneMicEnergy}%
                  </div>
                </div>
              )}
              {phoneMicError && (
                <div className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded-xl p-2.5">
                  {phoneMicError}
                </div>
              )}
            </div>

            {/* Live Reactions Pad */}
            <div className="p-4 rounded-2xl bg-[#190a0e] border border-white/10 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                BẮN HIỆU ỨNG LÊN MÀN HÌNH TV
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { kind: 'fireworks', icon: '🎆', label: 'Pháo hoa' },
                  { kind: 'lixi', icon: '🧧', label: 'Lì xì' },
                  { kind: 'blossom', icon: '🌸', label: 'Hoa mai' },
                  { kind: 'clap', icon: '👏', label: 'Vỗ tay' },
                  { kind: 'fire', icon: '🔥', label: 'Cháy phố' },
                  { kind: 'heart', icon: '❤️', label: 'Thả tim' },
                  { kind: 'laugh', icon: '😂', label: 'Cười lăn' }
                ].map((r) => (
                  <button
                    key={r.kind}
                    onClick={() => sendReaction(r.kind)}
                    className="py-2.5 px-1 rounded-xl bg-[#250e14] active:scale-90 border border-[#D4AF37]/20 flex flex-col items-center gap-1"
                  >
                    <span className="text-2xl leading-none">{r.icon}</span>
                    <span className="text-[10px] font-semibold text-[#E6D5C8]">{r.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Danmaku Wish Sender */}
            <div className="p-4 rounded-2xl bg-[#190a0e] border border-white/10 space-y-2.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                CHẠY CHỮ LỜI CHÚC TRÊN TV
              </div>
              <form onSubmit={handleSendWish} className="flex gap-2">
                <input
                  type="text"
                  value={wishText}
                  onChange={(e) => setWishText(e.target.value)}
                  placeholder="Nhập lời chúc Tết hoặc cổ vũ ca sĩ..."
                  className="flex-1 px-3 py-2.5 rounded-xl bg-[#0d0507] border border-white/15 text-xs text-white focus:border-[#F3D06B] focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2.5 rounded-xl bg-[#D4AF37] text-[#1A090D] font-bold active:scale-95"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_WISHES.map((w) => (
                  <button
                    key={w}
                    onClick={() => sendWs({ type: 'danmaku', text: w, sender: myName.trim() || 'Khách', color: '#F3D06B' })}
                    className="px-2.5 py-1 rounded-lg bg-white/6 active:scale-95 text-[11px] text-[#E6D5C8]"
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            {/* TV Soundboard */}
            <div className="p-4 rounded-2xl bg-[#190a0e] border border-white/10 space-y-2.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                HIỆU ỨNG ÂM THANH LOA TV
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'drum', label: '🥁 Trống Lân' },
                  { id: 'firework', label: '🧨 Pháo Nổ' },
                  { id: 'applause', label: '👏 Vỗ Tay Rần Rần' },
                  { id: 'fanfare', label: '🎺 Kèn Chúc Mừng' },
                  { id: 'laugh', label: '😆 Cười Hả Hê' }
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => sendSfx(s.id)}
                    className="py-2.5 px-3 rounded-xl bg-[#250e14] active:scale-95 border border-white/10 text-xs font-bold text-[#FAF5EB]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'bot' && (
          <div className="space-y-4">
            {/* Siri Tết Q&A Card (Triggers 3D Bé Lân on TV!) */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#132f25] to-[#1a0a0e] border border-emerald-400/40 space-y-2.5">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-300 font-bold">
                🎙️ HỎI TRỢ LÝ 3D SIRI TẾT (TRẢ LỜI TRÊN TV)
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  askSiri(siriQuestion);
                  setSiriQuestion('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={siriQuestion}
                  onChange={(e) => setSiriQuestion(e.target.value)}
                  placeholder='VD: Đường ra ao tôm? Mật khẩu Wi-Fi?'
                  className="flex-1 px-3 py-2 rounded-xl bg-[#0d0507] border border-emerald-400/30 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={siriLoading}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 text-[#052016] text-xs font-extrabold disabled:opacity-50"
                >
                  {siriLoading ? '...' : 'Hỏi'}
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => askSiri('Mật khẩu Wi-Fi là gì?')}
                  className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-bold text-emerald-100"
                >
                  📶 Wi-Fi
                </button>
                {(room?.tetConfig?.houseGuides || []).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => askSiri(g.title)}
                    className="px-2.5 py-1 rounded-full bg-white/10 border border-[#D4AF37]/30 text-[11px] font-bold text-[#FAF5EB]"
                  >
                    {g.icon} {g.title}
                  </button>
                ))}
              </div>
              {siriAnswer && (
                <div className="p-2.5 rounded-xl bg-black/45 border border-emerald-400/30 text-xs text-emerald-100 leading-relaxed">
                  {siriAnswer}
                </div>
              )}
            </div>

            {/* Lucky Draw + Quick Triggers */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#2a0e14] to-[#17080c] border border-[#D4AF37]/40 space-y-2.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                TƯƠNG TÁC MC BOT &amp; LÌ XÌ
              </div>
              <button
                onClick={() => {
                  sendControl({ action: 'luckyDraw', sender: myName.trim() || 'Khách Xuân' });
                  showToast('🧧 Đã rút quẻ lì xì trên màn hình TV!');
                }}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#B91C1C] to-[#991B1B] border border-[#F3D06B]/50 text-white text-xs font-extrabold flex items-center justify-center gap-2 active:scale-95"
              >
                <Gift className="w-4 h-4 text-[#F3D06B]" />
                <span>🧧 Rút Quẻ Lì Xì Đầu Năm</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => sendControl({ action: 'botTrigger', trigger: 'praise' })}
                  className="py-2.5 rounded-xl bg-white/10 text-xs font-bold active:scale-95"
                >
                  👏 Khen ca sĩ
                </button>
                <button
                  onClick={() => sendControl({ action: 'botTrigger', trigger: 'roast' })}
                  className="py-2.5 rounded-xl bg-white/10 text-xs font-bold active:scale-95"
                >
                  😈 Khịa nhẹ
                </button>
              </div>
              <form onSubmit={handleSendBotChat} className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={botChatInput}
                  onChange={(e) => setBotChatInput(e.target.value)}
                  placeholder="Nhắn hỏi hoặc trêu MC Bot..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[#0d0507] border border-white/15 text-xs text-white"
                />
                <button type="submit" className="px-3.5 py-2 rounded-xl bg-[#D4AF37] text-[#1A090D] text-xs font-extrabold">
                  Gửi
                </button>
              </form>
            </div>

            {/* Bot Personality Picker */}
            <div className="p-4 rounded-2xl bg-[#190a0e] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                  CHỌN TÍNH CÁCH MC BOT
                </span>
                <button
                  onClick={() => sendControl({ action: 'setBot', voiceEnabled: !botConfig.voiceEnabled })}
                  className="text-xs flex items-center gap-1 text-[#E6D5C8]"
                >
                  {botConfig.voiceEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-red-400" />}
                  <span>{botConfig.voiceEnabled ? 'Đọc TV: Bật' : 'Đọc TV: Tắt'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {Object.values(BOT_PERSONALITIES).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => sendControl({ action: 'setBot', personality: p.id })}
                    className={`p-2.5 rounded-xl border text-left ${
                      botConfig.personality === p.id
                        ? 'bg-[#2a1015] border-[#D4AF37]'
                        : 'bg-[#12070a] border-white/10'
                    }`}
                  >
                    <div className="text-xs font-bold text-white">{p.name}</div>
                    <div className="text-[10px] text-[#C9B3A5] mt-0.5 line-clamp-1">{p.role}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Leaderboard */}
            <div className="p-4 rounded-2xl bg-[#190a0e] border border-white/10 space-y-2.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold flex items-center gap-1.5">
                <Trophy className="w-4 h-4" />
                <span>BẢNG VÀNG GIỌNG CA TẾT</span>
              </div>
              {leaderboard.length === 0 ? (
                <div className="text-xs text-[#A38A7C] text-center py-4">Chưa có điểm nào được ghi nhận.</div>
              ) : (
                leaderboard.slice(0, 10).map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="p-2.5 rounded-xl bg-[#12070a] border border-white/8 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        #{idx + 1} · {formatSingerDisplay(entry.singerName, entry.coSingerName)}
                      </div>
                      <div className="text-[11px] text-[#C9B3A5] truncate">{entry.songTitle}</div>
                    </div>
                    <div className="font-mono tabular-nums text-lg font-black text-[#F3D06B] shrink-0">
                      {entry.totalScore}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        {activeTab === 'tet' && (
          <div className="space-y-4">
            {/* Sub-tab Switcher: Bầu Cua | Album Ảnh | Wi-Fi & TV */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#190a0e] border border-[#D4AF37]/25">
              {[
                { id: 'baucua', label: '🎲 Bầu Cua' },
                { id: 'photos', label: `📷 Ảnh Tết (${room?.photos?.length || 0})` },
                { id: 'wifi', label: '📶 Wi-Fi & TV' }
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setTetSubTab(s.id as any);
                    if (s.id === 'wifi' && !wifiFormInit && room?.tetConfig) {
                      setWifiSsidInput(room.tetConfig.wifiSsid || '');
                      setWifiPassInput(room.tetConfig.wifiPassword || '');
                      setFamilyNameInput(room.tetConfig.familyName || '');
                      setWifiFormInit(true);
                    }
                  }}
                  className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                    tetSubTab === s.id
                      ? 'bg-[#D4AF37] text-[#1A090D]'
                      : 'text-[#C9B3A5] hover:bg-white/5'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Sub-tab 1: Bầu Cua Tôm Cá */}
            {tetSubTab === 'baucua' && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#2d0c12] to-[#17070a] border border-[#D4AF37]/35 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-[#F3D06B]">LỘC XU CỦA BẠN ({myName || 'Khách Xuân'})</div>
                    <div className="text-2xl font-mono font-black text-white tabular-nums">
                      {room?.bauCua?.scores?.[myName.trim() || 'Khách Xuân'] ?? 1000} Xu
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {[50, 100, 200].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setBetAmount(amt)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-black ${
                          betAmount === amt
                            ? 'bg-[#D4AF37] text-[#1A090D]'
                            : 'bg-white/10 text-[#E6D5C8]'
                        }`}
                      >
                        +{amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {BAU_CUA_OPTIONS.map((opt) => {
                    const myBets = (room?.bauCua?.bets || [])
                      .filter((b) => b.face === opt.id && b.playerName === (myName.trim() || 'Khách Xuân'))
                      .reduce((s, b) => s + b.amount, 0);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={async () => {
                          await fetch('/api/tet/baucua/bet', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              playerName: myName.trim() || 'Khách Xuân',
                              face: opt.id,
                              amount: betAmount
                            })
                          });
                          showToast(`Đã đặt +${betAmount} Xu vào ${opt.emoji} ${opt.label}`);
                        }}
                        className="p-3 rounded-2xl bg-[#220b10] active:scale-95 border border-[#D4AF37]/30 flex flex-col items-center gap-1"
                      >
                        <span className="text-3xl leading-none">{opt.emoji}</span>
                        <span className="text-xs font-extrabold text-white">{opt.label}</span>
                        <span className="text-[10px] font-mono text-[#F3D06B]">
                          {myBets > 0 ? `Đã đặt: ${myBets}` : `+${betAmount} Xu`}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch('/api/tet/mode', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ mode: 'baucua' })
                      });
                      await fetch('/api/tet/baucua/roll', { method: 'POST' });
                      showToast('🎲 Đã xóc & mở bát trên TV!');
                    }}
                    className="flex-1 py-3 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B5891E] text-[#1A090D] font-black text-sm flex items-center justify-center gap-2"
                  >
                    <Dices className="w-4 h-4" />
                    Xóc &amp; Mở Bát Trên TV
                  </button>
                </div>
              </div>
            )}

            {/* Sub-tab 2: Album Ảnh Tết (Downloadable!) */}
            {tetSubTab === 'photos' && (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#190a0e] border border-[#D4AF37]/25 flex items-center justify-between gap-2">
                  <div className="text-xs text-[#E6D5C8]">
                    Ảnh chụp trên Camera TV sẽ hiện ngay tại đây để cả nhà tải về máy!
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch('/api/tet/mode', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ mode: 'camera' })
                      });
                      showToast('📷 Đã mở Camera Chụp Ảnh trên TV!');
                    }}
                    className="px-3 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold shrink-0 flex items-center gap-1"
                  >
                    <Camera className="w-3.5 h-3.5" /> Mở Camera TV
                  </button>
                </div>

                {!room?.photos?.length ? (
                  <div className="text-center py-8 text-xs text-[#A38A7C]">
                    Chưa có tấm ảnh Tết nào. Bấm "Mở Camera TV" để chụp ảnh kỷ niệm nhé!
                  </div>
                ) : (
                  <div className="space-y-3">
                    {room.photos.map((p) => (
                      <div key={p.id} className="rounded-2xl overflow-hidden bg-[#190a0e] border border-[#D4AF37]/25">
                        <img src={p.url} alt={p.caption} className="w-full aspect-video object-cover" />
                        <div className="p-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{p.caption}</div>
                            <div className="text-[10px] text-[#A38A7C]">
                              {new Date(p.createdAt).toLocaleString('vi-VN')}
                            </div>
                          </div>
                          <a
                            href={p.url}
                            download={p.filename}
                            className="px-3 py-1.5 rounded-xl bg-[#D4AF37] text-[#1A090D] text-xs font-extrabold flex items-center gap-1 shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" /> Tải ảnh
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Sub-tab 3: Wi-Fi QR Info + Remote TV Mode Switcher + Host Config */}
            {tetSubTab === 'wifi' && (
              <div className="space-y-3.5">
                {/* Switch TV Mode Remotely */}
                <div className="p-3.5 rounded-2xl bg-[#190a0e] border border-[#D4AF37]/25 space-y-2.5">
                  <div className="text-xs font-extrabold text-[#F3D06B] flex items-center gap-1.5">
                    <Tv className="w-4 h-4" /> CHUYỂN MÀN HÌNH TV
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'lobby', label: '🏮 Sảnh & Wi-Fi' },
                      { id: 'karaoke', label: '🎤 Karaoke' },
                      { id: 'baucua', label: '🎲 Bầu Cua' },
                      { id: 'camera', label: '📷 Camera Lễ Tân' }
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={async () => {
                          await fetch('/api/tet/mode', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ mode: m.id })
                          });
                          showToast(`Đã chuyển TV sang ${m.label}`);
                        }}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border ${
                          room?.tvMode === m.id
                            ? 'bg-[#D4AF37] text-[#1A090D] border-[#D4AF37]'
                            : 'bg-[#250e14] text-white border-white/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch('/api/tet/greet', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ force: true, guestName: myName.trim() || undefined })
                      });
                      showToast('👋 Bot TV đã chào khách!');
                    }}
                    className="w-full py-2.5 rounded-xl bg-emerald-700/80 text-white text-xs font-extrabold"
                  >
                    👋 Kích Hoạt Bot Chào Khách Trên TV Ngay
                  </button>
                </div>

                {/* Current Wi-Fi QR Card */}
                {room?.tetConfig?.wifiSsid && (
                  <div className="p-3.5 rounded-2xl bg-[#190a0e] border border-emerald-400/35 flex items-center gap-3">
                    {room.wifiQrDataUrl && (
                      <img src={room.wifiQrDataUrl} alt="Wi-Fi QR" className="w-20 h-20 rounded-xl bg-[#fff9eb] p-1 shrink-0" />
                    )}
                    <div className="min-w-0 text-xs space-y-1">
                      <div className="font-extrabold text-emerald-300 flex items-center gap-1">
                        <Wifi className="w-3.5 h-3.5" /> WI-FI NHÀ GIA CHỦ
                      </div>
                      <div className="text-white font-bold truncate">Tên: {room.tetConfig.wifiSsid}</div>
                      <div className="font-mono text-[#F3D06B] truncate">
                        Pass: {room.tetConfig.wifiEncryption === 'nopass' ? '(Không mật khẩu)' : room.tetConfig.wifiPassword}
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Configure Wi-Fi & Family Name from Phone */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await fetch('/api/tet/config', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        familyName: familyNameInput,
                        wifiSsid: wifiSsidInput,
                        wifiPassword: wifiPassInput
                      })
                    });
                    showToast('✅ Đã cập nhật QR Wi-Fi & Tên Gia Chủ trên TV!');
                  }}
                  className="p-3.5 rounded-2xl bg-[#190a0e] border border-white/10 space-y-2.5 text-xs"
                >
                  <div className="font-extrabold text-[#F3D06B]">⚙️ CÀI ĐẶT WI-FI &amp; TÊN NHÀ (TỪ ĐIỆN THOẠI)</div>
                  <input
                    type="text"
                    value={familyNameInput}
                    onChange={(e) => setFamilyNameInput(e.target.value)}
                    placeholder="Tên gia chủ (VD: Gia Đình Chú Huy)"
                    className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white"
                  />
                  <input
                    type="text"
                    value={wifiSsidInput}
                    onChange={(e) => setWifiSsidInput(e.target.value)}
                    placeholder="Tên Wi-Fi (SSID)"
                    className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white"
                  />
                  <input
                    type="text"
                    value={wifiPassInput}
                    onChange={(e) => setWifiPassInput(e.target.value)}
                    placeholder="Mật khẩu Wi-Fi"
                    className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-[#D4AF37] text-[#1A090D] font-black"
                  >
                    💾 Lưu &amp; Hiện Mã QR Wi-Fi Lên TV
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

      </main>

      {/* Bottom Mobile Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#16080c]/95 backdrop-blur-lg border-t border-[#D4AF37]/25 grid grid-cols-5 px-1 py-2">
        {[
          { id: 'songs', label: 'Chọn bài', icon: Music },
          { id: 'queue', label: `Hàng (${queue.length})`, icon: ListMusic },
          { id: 'party', label: 'Tương tác', icon: Sparkles },
          { id: 'tet', label: 'Chơi Tết', icon: Dices },
          { id: 'bot', label: 'MC Bot', icon: Bot }
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[11px] font-bold ${
                active ? 'text-[#F3D06B]' : 'text-[#A38A7C]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
