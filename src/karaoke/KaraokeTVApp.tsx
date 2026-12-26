import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Mic, MicOff, Sparkles, Trophy, ListMusic, Bot, QrCode,
  SkipForward, Award, Volume2, VolumeX, Play, Pause, RotateCcw,
  Maximize2, Minimize2, Tv, Flame, Search, ArrowUp, Trash2,
  PanelRightClose, PanelRightOpen, Gift, User, Users, Check,
  Home, Camera, Dices, Settings, Wifi
} from 'lucide-react';
import {
  BOT_PERSONALITIES,
  TET_KARAOKE_CATALOG,
  BotPersonality,
  KaraokeSongPreset,
  ScoreResult,
  formatSingerDisplay
} from './karaokeCatalog';
import { startMicCapture, playPartySfx, speakVietnamese, PartySfxType } from './audioEngine';
import { TetStageCanvas, TetCanvasHandle } from './TetStageCanvas';
import { TetWelcomeLobby, TetHostConfigView, AssistantReplyView, HouseGuideItemView } from './TetWelcomeLobby';
import { TetCameraLobby, TetPhotoItemView } from './TetCameraLobby';
import { TetBauCuaBoard, BauCuaStateView } from './TetBauCuaBoard';
import type { MascotState } from './Tet3DAvatarScene';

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
  tvMode: 'lobby' | 'karaoke' | 'baucua' | 'camera';
  tetConfig: TetHostConfigView;
  wifiQrDataUrl: string;
  photos: TetPhotoItemView[];
  bauCua: BauCuaStateView;
  currentSong: CurrentSong | null;
  queue: QueueItem[];
  leaderboard: ScoreResult[];
  lastScore: ScoreResult | null;
  botConfig: {
    personality: BotPersonality;
    voiceEnabled: boolean;
    autoComment: boolean;
  };
  liveMetrics: {
    energy: number;
    pitchHz: number;
    combo: number;
    maxCombo: number;
    crowdHype: number;
    micSource: 'none' | 'tv' | 'phone';
    micOwner: string;
  };
  connectedGuests: number;
}

interface DanmakuItem {
  id: string;
  text: string;
  sender: string;
  color: string;
  lane: number;
}

interface BotToast {
  name: string;
  role: string;
  badge: string;
  text: string;
  mood: string;
  timestamp: number;
}

interface LuckyDrawToast {
  sender: string;
  fortune: string;
  amount: string;
  timestamp: number;
}

const QUICK_SINGER_PRESETS = ['Cả Nhà', 'Anh Hai', 'Chị Ba', 'Chú Tư', 'Cô Năm', 'Bé Na'];

export default function KaraokeTVApp() {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [tvUrl, setTvUrl] = useState<string>('');
  const [remoteUrl, setRemoteUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [dockTab, setDockTab] = useState<'queue' | 'catalog' | 'leaderboard' | 'bot'>('queue');
  const [dockOpen, setDockOpen] = useState<boolean>(true);
  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  const [showHostSettings, setShowHostSettings] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [lastGreetingBanner, setLastGreetingBanner] = useState<string | null>(null);
  const [assistantState, setAssistantState] = useState<MascotState>('idle');
  const [lastAssistantReply, setLastAssistantReply] = useState<AssistantReplyView | null>(null);
  const [siriListening, setSiriListening] = useState<boolean>(false);
  const siriRecRef = useRef<any>(null);
  const assistantTimerRef = useRef<number | null>(null);
  const [hostForm, setHostForm] = useState<TetHostConfigView>({
    familyName: 'Gia Đình Chúc Mừng Năm Mới',
    welcomeMessage: 'Kính chúc quý khách An Khang Thịnh Vượng — Vạn Sự Như Ý!',
    wifiSsid: '',
    wifiPassword: '',
    wifiEncryption: 'WPA',
    cameraGreetingEnabled: true,
    cameraCooldownSec: 25,
    houseGuides: []
  });
  const [savingHostForm, setSavingHostForm] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // TV Mic state
  const [tvMicOn, setTvMicOn] = useState<boolean>(false);
  const [tvMicError, setTvMicError] = useState<string>('');
  const stopMicRef = useRef<(() => void) | null>(null);

  // Live audio HUD
  const [liveEnergy, setLiveEnergy] = useState<number>(0);
  const [livePitch, setLivePitch] = useState<number>(0);
  const [liveCombo, setLiveCombo] = useState<number>(0);
  const [micOwnerLabel, setMicOwnerLabel] = useState<string>('');

  // Effects & Toasts
  const canvasRef = useRef<TetCanvasHandle | null>(null);
  const [danmakuList, setDanmakuList] = useState<DanmakuItem[]>([]);
  const [botToast, setBotToast] = useState<BotToast | null>(null);
  const [luckyToast, setLuckyToast] = useState<LuckyDrawToast | null>(null);
  const botHideTimerRef = useRef<number | null>(null);
  const luckyHideTimerRef = useRef<number | null>(null);

  // Scoring ceremony animation
  const [displayedScore, setDisplayedScore] = useState<number>(0);
  const [scoreCountdown, setScoreCountdown] = useState<number>(12);

  // TV-side Song Search & Singer Picker
  const [tvSingerName, setTvSingerName] = useState<string>('Cả Nhà');
  const [tvCoSinger, setTvCoSinger] = useState<string>('');
  const [catalogCat, setCatalogCat] = useState<'all' | 'tet' | 'bolero' | 'nhac-tre' | 'remix'>('tet');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<Array<{ videoId: string; title: string; artist: string; durationLabel?: string }>>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [addedFeedback, setAddedFeedback] = useState<string>('');

  const wsRef = useRef<WebSocket | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentSongIdRef = useRef<string>('');
  const songStartedAtRef = useRef<number>(0);

  const sendIframeCmd = useCallback((func: string, args: any[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    win.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), '*');
  }, []);

  // Load initial state + QR
  useEffect(() => {
    fetch('/api/karaoke/state')
      .then((r) => r.json())
      .then((data) => {
        if (data.state) setRoom(data.state);
        if (data.tvUrl) setTvUrl(data.tvUrl);
        if (data.remoteUrl) setRemoteUrl(data.remoteUrl);
        if (data.qrDataUrl) setQrDataUrl(data.qrDataUrl);
      })
      .catch(() => {});
  }, []);

  // Connect WebSocket /ws/karaoke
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
        ws.send(JSON.stringify({ type: 'register', role: 'tv', name: 'TV Stage' }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'karaoke_state' && msg.state) {
            setRoom(msg.state);
            const cur = msg.state.currentSong;
            if (cur && cur.id !== currentSongIdRef.current) {
              currentSongIdRef.current = cur.id;
              songStartedAtRef.current = Date.now();
            } else if (!cur) {
              currentSongIdRef.current = '';
            }
          } else if (msg.type === 'reaction') {
            canvasRef.current?.spawnReaction(msg.kind, msg.kind === 'fireworks' ? 5 : 4);
            if (msg.kind === 'fireworks') playPartySfx('firework');
          } else if (msg.type === 'danmaku') {
            const item: DanmakuItem = {
              id: msg.id || String(Date.now() + Math.random()),
              text: msg.text,
              sender: msg.sender || 'Khách',
              color: msg.color || '#F3D06B',
              lane: Math.floor(Math.random() * 4)
            };
            setDanmakuList((prev) => [...prev.slice(-14), item]);
            window.setTimeout(() => {
              setDanmakuList((prev) => prev.filter((x) => x.id !== item.id));
            }, 9200);
          } else if (msg.type === 'sfx') {
            playPartySfx(msg.sound as PartySfxType);
            if (msg.sound === 'firework') canvasRef.current?.spawnFireworkBurst(2);
            if (msg.sound === 'applause') canvasRef.current?.spawnReaction('clap', 6);
            if (msg.sound === 'drum') canvasRef.current?.spawnReaction('lixi', 5);
          } else if (msg.type === 'bot_message') {
            setBotToast({
              name: msg.bot?.name || 'MC Tết Bot',
              role: msg.bot?.role || 'MC Sân Khấu',
              badge: msg.bot?.badge || 'BOT',
              text: msg.text,
              mood: msg.mood || 'hype',
              timestamp: Date.now()
            });
            if (botHideTimerRef.current) window.clearTimeout(botHideTimerRef.current);
            botHideTimerRef.current = window.setTimeout(() => setBotToast(null), 8500);
            if (msg.speak) {
              speakVietnamese(msg.text);
            }
          } else if (msg.type === 'lucky_draw' && msg.draw) {
            setLuckyToast(msg.draw);
            canvasRef.current?.spawnFireworkBurst(2);
            canvasRef.current?.spawnReaction('lixi', 8);
            playPartySfx('fanfare');
            if (luckyHideTimerRef.current) window.clearTimeout(luckyHideTimerRef.current);
            luckyHideTimerRef.current = window.setTimeout(() => setLuckyToast(null), 8000);
          } else if (msg.type === 'audio_telemetry') {
            setLiveEnergy(msg.energy || 0);
            setLivePitch(msg.pitchHz || 0);
            setLiveCombo(msg.combo || 0);
            setMicOwnerLabel(msg.source === 'phone' ? `Mic điện thoại (${msg.owner || 'Khách'})` : 'Mic TV / PC');
          } else if (msg.type === 'score_ceremony' && msg.score) {
            playPartySfx('fanfare');
            canvasRef.current?.spawnFireworkBurst(5);
            canvasRef.current?.spawnReaction('lixi', 10);
          } else if (msg.type === 'guest_arrived' && msg.message) {
            setLastGreetingBanner(msg.message);
            setAssistantState('celebrating');
            if (assistantTimerRef.current) window.clearTimeout(assistantTimerRef.current);
            assistantTimerRef.current = window.setTimeout(() => setAssistantState('idle'), 5500);
            canvasRef.current?.spawnFireworkBurst(3);
            canvasRef.current?.spawnReaction('lixi', 8);
            playPartySfx('fanfare');
            window.setTimeout(() => setLastGreetingBanner(null), 12000);
          } else if (msg.type === 'assistant_reply' && msg.answer) {
            setLastAssistantReply({
              question: msg.question || '',
              sender: msg.sender || 'Khách',
              answer: msg.answer,
              intent: msg.intent || 'chat',
              timestamp: msg.timestamp || Date.now()
            });
            setAssistantState('speaking');
            if (assistantTimerRef.current) window.clearTimeout(assistantTimerRef.current);
            assistantTimerRef.current = window.setTimeout(() => setAssistantState('idle'), 6000);
            canvasRef.current?.spawnReaction('blossom', 6);
            if (msg.speak) {
              speakVietnamese(msg.answer);
            }
          } else if (msg.type === 'player_cmd') {
            if (msg.cmd === 'play') sendIframeCmd('playVideo');
            if (msg.cmd === 'pause') sendIframeCmd('pauseVideo');
            if (msg.cmd === 'replay') {
              sendIframeCmd('seekTo', [0, true]);
              sendIframeCmd('playVideo');
            }
          }
        } catch {}
      };

      ws.onclose = () => {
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
    };
  }, [sendIframeCmd]);

  // Listen to YouTube IFrame player end event (state === 0)
  useEffect(() => {
    const onMsg = (evt: MessageEvent) => {
      if (!evt.origin.includes('youtube.com') || typeof evt.data !== 'string') return;
      try {
        const data = JSON.parse(evt.data);
        const stateVal = data.event === 'onStateChange' ? data.info : data.info?.playerState;
        if (stateVal === 0 && Date.now() - songStartedAtRef.current > 4000) {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'song_ended' }));
          }
        }
      } catch {}
    };
    window.addEventListener('message', onMsg);
    const bridgePing = window.setInterval(() => {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
      }
    }, 1500);
    return () => {
      window.removeEventListener('message', onMsg);
      window.clearInterval(bridgePing);
    };
  }, []);

  // Animate score roll-up & 12s auto-next countdown during Scoring Ceremony
  const activeScore = room?.currentSong?.status === 'scoring' ? room.lastScore : null;
  useEffect(() => {
    if (!activeScore) {
      setDisplayedScore(0);
      setScoreCountdown(12);
      return;
    }

    let current = 0;
    const target = activeScore.totalScore;
    const stepTimer = window.setInterval(() => {
      current += Math.max(1, Math.ceil((target - current) / 6));
      if (current >= target) {
        setDisplayedScore(target);
        window.clearInterval(stepTimer);
      } else {
        setDisplayedScore(current);
      }
    }, 45);

    setScoreCountdown(12);
    const cdTimer = window.setInterval(() => {
      setScoreCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(cdTimer);
          fetch('/api/karaoke/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'next' })
          }).catch(() => {});
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(stepTimer);
      window.clearInterval(cdTimer);
    };
  }, [activeScore]);

  const sendControl = useCallback(async (payload: Record<string, any>) => {
    try {
      await fetch('/api/karaoke/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {}
  }, []);

  const toggleTvMic = useCallback(async () => {
    if (tvMicOn) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setTvMicOn(false);
      setLiveEnergy(0);
      setLivePitch(0);
      return;
    }
    setTvMicError('');
    try {
      const stopFn = await startMicCapture((telemetry) => {
        setLiveEnergy(telemetry.energy);
        setLivePitch(telemetry.pitchHz);
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'audio_telemetry',
              ...telemetry,
              source: 'tv',
              owner: 'TV Mic'
            })
          );
        }
      });
      stopMicRef.current = stopFn;
      setTvMicOn(true);
      setMicOwnerLabel('Mic TV / PC');
    } catch (err: any) {
      setTvMicError(err?.message || 'Không mở được micro trên TV — hãy dùng Mic trên điện thoại (quét QR).');
    }
  }, [tvMicOn]);

  useEffect(() => {
    return () => {
      stopMicRef.current?.();
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  }, []);

  // Google TV Remote / Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'h' || e.key === 'H') {
        setDockOpen((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        toggleTvMic();
      } else if (e.key === 'n' || e.key === 'N') {
        sendControl({ action: 'next' });
      } else if (e.key === 's' || e.key === 'S') {
        if (room?.currentSong?.status === 'playing') {
          sendControl({ action: 'finishAndScore' });
        }
      } else if (e.key === 'Escape') {
        if (showQrModal) setShowQrModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleFullscreen, toggleTvMic, sendControl, room?.currentSong?.status, showQrModal]);

  const handleQueueSong = async (song: { videoId: string; title: string; artist: string }, priority = false) => {
    const singer = tvSingerName.trim() || 'Cả Nhà';
    await fetch('/api/karaoke/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoId: song.videoId,
        title: song.title,
        artist: song.artist,
        singerName: singer,
        coSingerName: tvCoSinger.trim() || undefined,
        requestedBy: 'TV Stage',
        priority
      })
    }).catch(() => {});
    setAddedFeedback(`Đã xếp "${song.title}" cho ${formatSingerDisplay(singer, tvCoSinger)}`);
    window.setTimeout(() => setAddedFeedback(''), 2500);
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
      const r = await fetch(`/api/karaoke/search?q=${encodeURIComponent(q)}`);
      const d = await r.json();
      setSearchResults(Array.isArray(d.results) ? d.results : []);
    } catch {
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleQueueAction = async (id: string, action: 'top' | 'playNow' | 'delete') => {
    if (action === 'delete') {
      await fetch(`/api/karaoke/queue/${id}`, { method: 'DELETE' }).catch(() => {});
    } else {
      await fetch(`/api/karaoke/queue/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      }).catch(() => {});
    }
  };

  const currentSong = room?.currentSong || null;
  const queue = room?.queue || [];
  const leaderboard = room?.leaderboard || [];
  const botConfig = room?.botConfig || { personality: 'tao-quan' as BotPersonality, voiceEnabled: true, autoComment: true };
  const botProfile = BOT_PERSONALITIES[botConfig.personality];
  const tvMode = room?.tvMode || 'lobby';
  const tetConfig: TetHostConfigView = room?.tetConfig || hostForm;
  const wifiQrDataUrl = room?.wifiQrDataUrl || '';
  const photos = room?.photos || [];
  const bauCua: BauCuaStateView = room?.bauCua || {
    roundNumber: 1,
    status: 'betting',
    lastDice: ['bau', 'cua', 'tom'],
    bets: [],
    scores: {},
    history: [],
    lastWinners: []
  };

  const refreshState = useCallback(async () => {
    try {
      const r = await fetch('/api/karaoke/state');
      const d = await r.json();
      if (d?.state) setRoom(d.state);
    } catch {}
  }, []);

  const switchTvMode = useCallback(async (mode: 'lobby' | 'karaoke' | 'baucua' | 'camera') => {
    setRoom((prev) => (prev ? { ...prev, tvMode: mode } : prev));
    await fetch('/api/tet/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode })
    }).catch(() => {});
  }, []);

  const triggerCameraGreet = useCallback(async (force = false, guestName?: string) => {
    await fetch('/api/tet/greet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force, guestName })
    }).catch(() => {});
  }, []);

  const askSiriAssistant = useCallback(async (question: string, sender = 'Khách Trên TV') => {
    const q = question.trim();
    if (!q) return;
    setAssistantState('speaking');
    await fetch('/api/tet/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, sender })
    }).catch(() => {});
  }, []);

  const toggleSiriVoice = useCallback(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      askSiriAssistant('Chúc Tết và hướng dẫn dùng app đi!', 'Khách Trước TV');
      return;
    }
    if (siriListening) {
      try {
        siriRecRef.current?.stop();
      } catch {}
      setSiriListening(false);
      setAssistantState('idle');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'vi-VN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (event: any) => {
        const text = (event.results?.[0]?.[0]?.transcript || '').trim();
        if (text) {
          askSiriAssistant(text, 'Khách Nói Với TV');
        }
      };
      rec.onerror = () => {
        setSiriListening(false);
        setAssistantState('idle');
      };
      rec.onend = () => {
        setSiriListening(false);
      };
      siriRecRef.current = rec;
      setSiriListening(true);
      setAssistantState('listening');
      rec.start();
    } catch {
      setSiriListening(false);
      setAssistantState('idle');
    }
  }, [askSiriAssistant, siriListening]);

  const handleVoiceCommand = useCallback(
    async (transcript: string) => {
      await askSiriAssistant(transcript, 'Khách Trước Camera');
    },
    [askSiriAssistant]
  );

  const openHostSettingsModal = useCallback(() => {
    setHostForm({
      ...tetConfig,
      houseGuides: (tetConfig.houseGuides || []).map((g) => ({ ...g }))
    });
    setShowHostSettings(true);
  }, [tetConfig]);

  const updateGuideField = (idx: number, field: keyof HouseGuideItemView, val: string) => {
    setHostForm((prev) => {
      const list = [...(prev.houseGuides || [])];
      list[idx] = { ...list[idx], [field]: val };
      return { ...prev, houseGuides: list };
    });
  };

  const addNewGuideRow = () => {
    setHostForm((prev) => ({
      ...prev,
      houseGuides: [
        ...(prev.houseGuides || []),
        { id: `guide-${Date.now()}`, icon: '📍', title: 'Địa điểm mới', keywords: 'tu khoa 1, tu khoa 2', answer: 'Nhập hướng dẫn chỉ đường tại đây...' }
      ]
    }));
  };

  const removeGuideRow = (idx: number) => {
    setHostForm((prev) => ({
      ...prev,
      houseGuides: (prev.houseGuides || []).filter((_, i) => i !== idx)
    }));
  };

  const saveHostSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHostForm(true);
    try {
      const r = await fetch('/api/tet/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hostForm)
      });
      const d = await r.json();
      if (d?.state) setRoom(d.state);
      setShowHostSettings(false);
    } finally {
      setSavingHostForm(false);
    }
  };

  const displayedCatalog: Array<{ videoId: string; title: string; artist: string; durationLabel?: string }> =
    searchResults.length > 0
      ? searchResults
      : catalogCat === 'all'
        ? TET_KARAOKE_CATALOG
        : TET_KARAOKE_CATALOG.filter((s: KaraokeSongPreset) => s.category === catalogCat);

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#100709] text-[#FAF5EB] flex flex-col select-none relative">
      {/* Subtle Imperial Lacquer Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(circle at 18% 12%, rgba(185, 28, 28, 0.22), transparent 44%), radial-gradient(circle at 86% 88%, rgba(212, 175, 55, 0.14), transparent 42%)'
        }}
      />

      {/* 60fps Canvas Fireworks & Floating Reactions */}
      <TetStageCanvas ref={canvasRef} />

      {/* Horizontal Danmaku Wishes Layer */}
      <div className="fixed inset-x-0 top-20 z-30 pointer-events-none overflow-hidden h-44">
        {danmakuList.map((d) => (
          <div
            key={d.id}
            style={{
              top: `${d.lane * 40}px`,
              color: d.color,
              animation: 'tetDanmaku 9s linear forwards'
            }}
            className="absolute right-0 whitespace-nowrap px-4 py-1.5 rounded-full bg-[#1a090d]/85 border border-[#D4AF37]/30 backdrop-blur-md shadow-lg text-base font-semibold tracking-tight flex items-center gap-2"
          >
            <span className="text-xs font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#D4AF37]/20 text-[#F3D06B]">
              {d.sender}
            </span>
            <span>{d.text}</span>
          </div>
        ))}
      </div>

      <style>{`
        @keyframes tetDanmaku {
          0% { transform: translateX(100%); opacity: 0.95; }
          92% { opacity: 0.95; }
          100% { transform: translateX(calc(-100vw - 120%)); opacity: 0; }
        }
      `}</style>

      {/* Top Broadcast Header Bar (Google TV 10-foot UI) */}
      <header className="relative z-20 h-16 shrink-0 px-5 border-b border-[#D4AF37]/20 bg-[#14080b]/95 backdrop-blur-md flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#B91C1C] to-[#7F1D1D] border border-[#D4AF37]/50 flex items-center justify-center shadow-lg shadow-red-950/60 shrink-0">
            <Sparkles className="w-5 h-5 text-[#F3D06B]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-[#FFF8E7] truncate">
                SÂN KHẤU KARAOKE TẾT
              </h1>
              <span className="text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#F3D06B] border border-[#D4AF37]/30">
                GOOGLE TV READY
              </span>
            </div>
            <div className="text-xs text-[#C9B3A5] flex items-center gap-2 truncate">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400" />
              <span>MC: <strong className="text-[#F3D06B]">{botProfile.name}</strong></span>
              <span>·</span>
              <span className="font-mono tabular-nums">{room?.connectedGuests || 0} điện thoại đang kết nối</span>
            </div>
          </div>
        </div>

        {/* Center 4-Mode Tết Party Switcher (D-Pad Ready) */}
        <nav className="flex items-center gap-1.5 bg-[#1d0b10] p-1 rounded-2xl border border-[#D4AF37]/25 shrink-0">
          {[
            { id: 'lobby', label: 'Sảnh & Wi-Fi', icon: Home },
            { id: 'karaoke', label: 'Karaoke', icon: Mic },
            { id: 'baucua', label: 'Bầu Cua', icon: Dices },
            { id: 'camera', label: 'Camera & Ảnh', icon: Camera }
          ].map((m) => {
            const Icon = m.icon;
            const active = tvMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => switchTvMode(m.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none ${
                  active
                    ? 'bg-gradient-to-r from-[#D4AF37] to-[#B5891E] text-[#1A090D] shadow'
                    : 'text-[#E6D5C8] hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{m.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Utility Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={openHostSettingsModal}
            className="px-3 py-2 rounded-xl bg-[#1d0c10] hover:bg-[#2a1117] border border-[#D4AF37]/30 text-[#F3D06B] text-xs font-bold flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
            title="Cài đặt Wi-Fi QR & Tên Gia Chủ"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden 2xl:inline">Wi-Fi & Nhà</span>
          </button>

          <button
            onClick={toggleTvMic}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none ${
              tvMicOn
                ? 'bg-emerald-900/60 border-emerald-400/50 text-emerald-200'
                : 'bg-[#1d0c10] hover:bg-[#2a1117] border-white/10 text-[#E6D5C8]'
            }`}
            title="Bật/Tắt Micro trên TV để chấm điểm (Phím M)"
          >
            {tvMicOn ? <Mic className="w-4 h-4 text-emerald-400" /> : <MicOff className="w-4 h-4 text-[#C9B3A5]" />}
            <span className="hidden xl:inline">{tvMicOn ? 'Mic TV: BẬT' : 'Mic TV'}</span>
          </button>

          {currentSong && currentSong.status !== 'scoring' && (
            <>
              <button
                onClick={() => sendControl({ action: 'finishAndScore' })}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B5891E] hover:brightness-110 text-[#1A090D] text-xs font-extrabold flex items-center gap-1.5 shadow-lg focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
                title="Kết thúc & Chấm điểm ngay (Phím S)"
              >
                <Award className="w-4 h-4" />
                <span>Chấm điểm</span>
              </button>
              <button
                onClick={() => sendControl({ action: 'next' })}
                className="px-3 py-2 rounded-xl bg-[#1d0c10] hover:bg-[#2a1117] border border-white/10 text-[#FAF5EB] text-xs font-semibold flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                title="Qua bài tiếp theo (Phím N)"
              >
                <SkipForward className="w-4 h-4 text-[#F3D06B]" />
                <span className="hidden xl:inline">Bài tiếp</span>
              </button>
            </>
          )}

          <button
            onClick={() => setShowQrModal(true)}
            className="px-3 py-2 rounded-xl bg-[#991B1B] hover:bg-[#B91C1C] border border-[#D4AF37]/40 text-[#FFF8E7] text-xs font-bold flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
          >
            <QrCode className="w-4 h-4 text-[#F3D06B]" />
            <span className="hidden sm:inline">QR / Google TV</span>
          </button>

          <button
            onClick={() => setDockOpen((v) => !v)}
            className="p-2 rounded-xl bg-[#1d0c10] hover:bg-[#2a1117] border border-white/10 text-[#E6D5C8] focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
            title="Ẩn/Hiện thanh bên (Phím H)"
          >
            {dockOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>

          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-[#1d0c10] hover:bg-[#2a1117] border border-white/10 text-[#E6D5C8] focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
            title="Toàn màn hình (Phím F)"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4 text-[#F3D06B]" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Stage Area (Switches cleanly between Lobby / Camera / Bầu Cua / Karaoke) */}
      {tvMode === 'lobby' && (
        <div className="relative z-10 flex-1 flex min-h-0">
          <TetWelcomeLobby
            tetConfig={tetConfig}
            wifiQrDataUrl={wifiQrDataUrl}
            remoteQrDataUrl={qrDataUrl}
            remoteUrl={remoteUrl}
            connectedGuests={room?.connectedGuests || 0}
            queueCount={queue.length}
            photosCount={photos.length}
            cameraActive={cameraActive}
            lastGreetingBanner={lastGreetingBanner}
            assistantState={assistantState}
            lastAssistantReply={lastAssistantReply}
            siriListening={siriListening}
            onAskSiri={askSiriAssistant}
            onToggleSiriVoice={toggleSiriVoice}
            onSelectMode={switchTvMode}
            onLuckyDraw={() => sendControl({ action: 'luckyDraw', sender: tetConfig.familyName })}
            onTestGreet={() => triggerCameraGreet(true)}
            onOpenSettings={openHostSettingsModal}
          />
        </div>
      )}

      {tvMode === 'camera' && (
        <div className="relative z-10 flex-1 flex min-h-0">
          <TetCameraLobby
            familyName={tetConfig.familyName}
            wifiSsid={tetConfig.wifiSsid}
            wifiQrDataUrl={wifiQrDataUrl}
            cameraGreetingEnabled={tetConfig.cameraGreetingEnabled}
            photos={photos}
            onCameraActiveChange={setCameraActive}
            onTriggerGreet={triggerCameraGreet}
            onVoiceCommand={handleVoiceCommand}
            onPhotoUploaded={refreshState}
          />
        </div>
      )}

      {tvMode === 'baucua' && (
        <div className="relative z-10 flex-1 flex min-h-0">
          <TetBauCuaBoard bauCua={bauCua} onRefresh={refreshState} />
        </div>
      )}

      {/* Main Stage + Right Dock (Karaoke Mode) */}
      <div className={`relative z-10 flex-1 min-h-0 ${tvMode === 'karaoke' ? 'flex' : 'hidden'}`}>
        {/* Left/Center Video Stage */}
        <section className="flex-1 relative flex flex-col min-w-0 bg-[#090405]">
          {currentSong ? (
            <div className="relative flex-1 w-full h-full">
              <iframe
                ref={iframeRef}
                key={currentSong.id}
                src={`https://www.youtube.com/embed/${currentSong.videoId}?autoplay=1&controls=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                title={currentSong.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="w-full h-full border-0"
              />

              {/* Live Vocal Scoring & Combo HUD (Bottom Right of Video) */}
              <div className="absolute bottom-5 right-5 z-20 pointer-events-none flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#12070a]/88 border border-[#D4AF37]/30 backdrop-blur-md shadow-2xl">
                <div className="flex items-end gap-1 h-8">
                  {Array.from({ length: 10 }).map((_, idx) => {
                    const threshold = (idx + 1) * 10;
                    const active = liveEnergy >= threshold;
                    const barColor = idx >= 7 ? 'bg-[#F3D06B]' : idx >= 4 ? 'bg-[#F59E0B]' : 'bg-[#10B981]';
                    return (
                      <div
                        key={idx}
                        style={{ height: `${Math.max(20, (idx + 1) * 10)}%` }}
                        className={`w-1.5 rounded-full transition-all duration-100 ${active ? barColor : 'bg-white/15'}`}
                      />
                    );
                  })}
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#C9B3A5]">
                    {micOwnerLabel || 'Đang chờ Mic'}
                  </div>
                  <div className="flex items-center justify-end gap-2 font-mono tabular-nums text-xs font-bold">
                    <span className="text-[#F3D06B]">{livePitch > 0 ? `${livePitch} Hz` : '-- Hz'}</span>
                    {liveCombo >= 3 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#B91C1C] text-[#FFF8E7] text-[10px]">
                        x{liveCombo} COMBO
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Ambient Imperial Tết Lobby when Queue is Empty */
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center relative overflow-hidden">
              <div className="max-w-3xl w-full space-y-6">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#D4AF37]/12 border border-[#D4AF37]/35 text-[#F3D06B] text-xs font-mono uppercase tracking-widest">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>XUÂN 2027 · HÁT HAY CHẤM ĐIỂM · XẾP BÀI THEO TÊN NGƯỜI</span>
                </div>

                <h2 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#FFF8E7] leading-tight">
                  Quét Mã QR Để Chọn Bài &amp; Lên Sân Khấu
                </h2>

                <p className="text-base text-[#C9B3A5] max-w-2xl mx-auto">
                  Mỗi khách dùng điện thoại quét mã QR để đặt tên người hát, xếp bài vào hàng đợi, bắn pháo hoa lì xì, trêu MC Bot hoặc dùng điện thoại làm micro chấm điểm không dây.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 text-left">
                  {/* Large QR Card */}
                  <div className="p-5 rounded-3xl bg-[#180a0e]/90 border border-[#D4AF37]/30 flex items-center gap-5 shadow-2xl">
                    <div className="bg-[#FFF9EB] p-2.5 rounded-2xl shrink-0 shadow-lg">
                      {qrDataUrl ? (
                        <img src={qrDataUrl} alt="QR Remote" className="w-32 h-32 object-contain" />
                      ) : (
                        <div className="w-32 h-32 flex items-center justify-center text-xs text-slate-600">Đang tạo QR...</div>
                      )}
                    </div>
                    <div className="space-y-2 min-w-0">
                      <div className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                        ĐIỆN THOẠI KHÁCH MỜI
                      </div>
                      <div className="text-sm font-bold text-[#FFF8E7]">
                        Quét QR chọn bài &amp; đặt tên người hát
                      </div>
                      <div className="text-[11px] font-mono text-emerald-300 bg-black/40 px-2.5 py-1.5 rounded-lg border border-white/10 truncate">
                        {remoteUrl || 'http://<IP>:8547/karaoke/remote'}
                      </div>
                    </div>
                  </div>

                  {/* Quick Start Featured Tết Songs on TV (D-Pad friendly) */}
                  <div className="p-5 rounded-3xl bg-[#180a0e]/90 border border-white/10 flex flex-col justify-between gap-3 shadow-2xl">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                        KHAI XUÂN NHANH TRÊN TV
                      </span>
                      <span className="text-xs text-[#C9B3A5]">Ca sĩ: <strong className="text-white">{tvSingerName}</strong></span>
                    </div>
                    <div className="space-y-2">
                      {TET_KARAOKE_CATALOG.slice(0, 3).map((song) => (
                        <button
                          key={song.videoId}
                          onClick={() => handleQueueSong(song)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#240e14] hover:bg-[#33131b] border border-[#D4AF37]/20 text-left flex items-center justify-between gap-2 transition-all focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#FFF8E7] truncate">{song.title}</div>
                            <div className="text-[11px] text-[#C9B3A5] truncate">{song.artist}</div>
                          </div>
                          <Play className="w-4 h-4 text-[#F3D06B] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {tvMicError && (
                  <div className="text-xs text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded-xl px-4 py-2 inline-block">
                    {tvMicError}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MC Bot Live Commentary Bubble (Bottom-Left) */}
          {botToast && (
            <div className="absolute bottom-5 left-5 z-30 max-w-md px-4 py-3.5 rounded-2xl bg-[#190a0e]/95 border border-[#D4AF37]/45 backdrop-blur-xl shadow-2xl flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#9A7418] text-[#1A090D] flex items-center justify-center shrink-0 font-black">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-extrabold text-[#F3D06B]">{botToast.name}</span>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#B91C1C]/70 text-[#FFF8E7]">
                    {botToast.badge}
                  </span>
                </div>
                <p className="text-sm text-[#FAF5EB] leading-snug">{botToast.text}</p>
              </div>
            </div>
          )}

          {/* Lucky Lì Xì Draw Toast (Top Center) */}
          {luckyToast && (
            <div className="absolute top-6 left-1/2 -translate-x-1/2 z-30 max-w-lg w-[90%] px-5 py-4 rounded-2xl bg-gradient-to-r from-[#7F1D1D]/95 via-[#991B1B]/95 to-[#7F1D1D]/95 border-2 border-[#F3D06B] shadow-2xl text-center space-y-1.5">
              <div className="text-xs font-mono uppercase tracking-widest text-[#F3D06B] font-bold">
                🧧 RÚT QUẺ LÌ XÌ ĐẦU NĂM · {luckyToast.sender}
              </div>
              <div className="text-base font-bold text-white">{luckyToast.fortune}</div>
              <div className="text-xs font-mono text-[#FDE68A]">Gợi ý lì xì may mắn: {luckyToast.amount}</div>
            </div>
          )}
        </section>

        {/* Right Broadcast Dock (Queue by Singer / Catalog / Leaderboard / Bot) */}
        {dockOpen && (
          <aside className="w-[360px] xl:w-[400px] shrink-0 border-l border-[#D4AF37]/20 bg-[#14080b]/95 flex flex-col min-h-0">
            {/* Dock Navigation Tabs */}
            <div className="grid grid-cols-4 border-b border-[#D4AF37]/15 p-2 gap-1.5">
              {[
                { id: 'queue', label: `Hàng đợi (${queue.length})`, icon: ListMusic },
                { id: 'catalog', label: 'Chọn bài', icon: Search },
                { id: 'leaderboard', label: 'Bảng Vàng', icon: Trophy },
                { id: 'bot', label: 'MC Bot', icon: Bot }
              ].map((tab) => {
                const Icon = tab.icon;
                const active = dockTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setDockTab(tab.id as any)}
                    className={`py-2 px-1 rounded-xl text-[11px] font-bold flex flex-col items-center gap-1 transition-all focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none ${
                      active
                        ? 'bg-[#B91C1C]/85 text-[#FFF8E7] border border-[#D4AF37]/40'
                        : 'bg-transparent hover:bg-white/5 text-[#C9B3A5] border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="truncate max-w-full">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Dock Content Area */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {dockTab === 'queue' && (
                <>
                  {/* Compact QR Reminder */}
                  <div className="p-3 rounded-2xl bg-[#1d0b10] border border-[#D4AF37]/25 flex items-center gap-3">
                    {qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt="QR"
                        onClick={() => setShowQrModal(true)}
                        className="w-16 h-16 rounded-xl bg-[#FFF9EB] p-1 cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0 text-xs space-y-1">
                      <div className="font-bold text-[#F3D06B]">Quét QR xếp bài theo tên</div>
                      <div className="text-[11px] text-[#C9B3A5] leading-snug">
                        Mọi người tự chọn bài, ghi tên mình, bắn pháo hoa &amp; tương tác MC Bot.
                      </div>
                    </div>
                  </div>

                  {/* Currently Singing Card */}
                  {currentSong && (
                    <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#2c0e14] to-[#1a090d] border border-[#D4AF37]/45 space-y-2">
                      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#F3D06B]">
                        <span>ĐANG TRÌNH DIỄN</span>
                        <span className="flex items-center gap-1">
                          <Flame className="w-3 h-3" /> Hype: {room?.liveMetrics.crowdHype || 0}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-lg bg-[#D4AF37] text-[#1A090D] text-xs font-extrabold">
                          {formatSingerDisplay(currentSong.singerName, currentSong.coSingerName)}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white leading-snug">{currentSong.title}</div>
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          onClick={() => sendControl({ action: currentSong.status === 'paused' ? 'play' : 'pause' })}
                          className="flex-1 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-center gap-1 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                        >
                          {currentSong.status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                          <span>{currentSong.status === 'paused' ? 'Tiếp tục' : 'Tạm dừng'}</span>
                        </button>
                        <button
                          onClick={() => sendControl({ action: 'replay' })}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                          title="Hát lại"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => sendControl({ action: 'finishAndScore' })}
                          className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#1A090D] text-xs font-extrabold focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
                        >
                          Chấm điểm
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Upcoming Queue List with Singer Names */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#C9B3A5] flex items-center justify-between px-1">
                      <span>HÀNG ĐỢI TIẾP THEO</span>
                      <span className="tabular-nums">{queue.length} bài</span>
                    </div>
                    {queue.length === 0 ? (
                      <div className="p-6 rounded-2xl bg-[#1a0a0e]/60 border border-white/5 text-center text-xs text-[#A38A7C]">
                        Chưa có bài nào trong hàng đợi. Quét QR hoặc sang tab &quot;Chọn bài&quot; để thêm nhé!
                      </div>
                    ) : (
                      queue.map((item, idx) => (
                        <div
                          key={item.id}
                          className={`p-3 rounded-2xl border transition-all space-y-1.5 ${
                            item.priority
                              ? 'bg-[#281014] border-[#D4AF37]/45'
                              : 'bg-[#1a0a0e] border-white/8'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono tabular-nums text-xs font-bold text-[#F3D06B]">#{idx + 1}</span>
                              <span className="px-2 py-0.5 rounded-md bg-[#991B1B]/80 text-[#FFF8E7] text-xs font-bold truncate">
                                {formatSingerDisplay(item.singerName, item.coSingerName)}
                              </span>
                              {item.priority && (
                                <span className="text-[10px] font-mono text-[#F3D06B]">🧧 ƯU TIÊN</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {idx > 0 && (
                                <button
                                  onClick={() => handleQueueAction(item.id, 'top')}
                                  className="p-1 rounded-md bg-white/5 hover:bg-white/15 text-[#F3D06B] focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                                  title="Đưa lên đầu hàng đợi"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                onClick={() => handleQueueAction(item.id, 'playNow')}
                                className="p-1 rounded-md bg-white/5 hover:bg-emerald-600/40 text-emerald-300 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                                title="Hát ngay bài này"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleQueueAction(item.id, 'delete')}
                                className="p-1 rounded-md bg-white/5 hover:bg-red-600/40 text-red-300 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                                title="Xóa khỏi hàng đợi"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="text-xs font-semibold text-[#FAF5EB] line-clamp-2">{item.title}</div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {dockTab === 'catalog' && (
                <div className="space-y-3">
                  {/* Singer Name Assignment Box */}
                  <div className="p-3 rounded-2xl bg-[#1d0b10] border border-[#D4AF37]/30 space-y-2">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#F3D06B] font-bold flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      <span>ĐẶT TÊN NGƯỜI HÁT</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={tvSingerName}
                        onChange={(e) => setTvSingerName(e.target.value)}
                        placeholder="Tên người hát..."
                        className="px-2.5 py-1.5 rounded-lg bg-[#0d0507] border border-white/15 text-xs text-white focus:border-[#F3D06B] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={tvCoSinger}
                        onChange={(e) => setTvCoSinger(e.target.value)}
                        placeholder="Song ca (tùy chọn)"
                        className="px-2.5 py-1.5 rounded-lg bg-[#0d0507] border border-white/15 text-xs text-white focus:border-[#F3D06B] focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {QUICK_SINGER_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setTvSingerName(preset)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all ${
                            tvSingerName === preset
                              ? 'bg-[#D4AF37] text-[#1A090D] border-[#D4AF37]'
                              : 'bg-white/5 text-[#E6D5C8] border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* YouTube Karaoke Search */}
                  <form onSubmit={handleSearch} className="flex gap-1.5">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm bài Karaoke YouTube hoặc dán link..."
                      className="flex-1 px-3 py-2 rounded-xl bg-[#0d0507] border border-white/15 text-xs text-white placeholder-[#8D7366] focus:border-[#F3D06B] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isSearching}
                      className="px-3 py-2 rounded-xl bg-[#B91C1C] hover:bg-[#DC2626] text-white text-xs font-bold shrink-0"
                    >
                      {isSearching ? '...' : 'Tìm'}
                    </button>
                  </form>

                  {addedFeedback && (
                    <div className="px-3 py-2 rounded-xl bg-emerald-950/70 border border-emerald-400/40 text-emerald-200 text-xs flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{addedFeedback}</span>
                    </div>
                  )}

                  {/* Category Pills */}
                  {searchResults.length === 0 && (
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {[
                        { id: 'tet', label: 'Nhạc Tết' },
                        { id: 'bolero', label: 'Bolero' },
                        { id: 'nhac-tre', label: 'Nhạc Trẻ' },
                        { id: 'remix', label: 'Remix' },
                        { id: 'all', label: 'Tất cả' }
                      ].map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setCatalogCat(c.id as any)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                            catalogCat === c.id
                              ? 'bg-[#D4AF37] text-[#1A090D]'
                              : 'bg-white/5 text-[#C9B3A5] hover:bg-white/10'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.length > 0 && (
                    <button
                      onClick={() => { setSearchResults([]); setSearchQuery(''); }}
                      className="text-[11px] text-[#F3D06B] hover:underline"
                    >
                      ← Quay lại danh sách bài Tết tuyển chọn
                    </button>
                  )}

                  {/* Song List */}
                  <div className="space-y-2">
                    {displayedCatalog.map((song) => (
                      <div
                        key={song.videoId}
                        className="p-2.5 rounded-xl bg-[#1a0a0e] border border-white/8 hover:border-[#D4AF37]/35 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#FAF5EB] line-clamp-1">{song.title}</div>
                          <div className="text-[11px] text-[#A38A7C] truncate">
                            {song.artist} {song.durationLabel ? `· ${song.durationLabel}` : ''}
                          </div>
                        </div>
                        <button
                          onClick={() => handleQueueSong(song, false)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#991B1B] hover:bg-[#B91C1C] text-white text-[11px] font-bold shrink-0 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
                        >
                          + Xếp bài
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {dockTab === 'leaderboard' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                      BẢNG VÀNG GIỌNG CA TẾT
                    </span>
                    {leaderboard.length > 0 && (
                      <button
                        onClick={() => sendControl({ action: 'clearLeaderboard' })}
                        className="text-[10px] text-red-300 hover:underline"
                      >
                        Xóa bảng
                      </button>
                    )}
                  </div>
                  {leaderboard.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#1a0a0e]/60 border border-white/5 text-center text-xs text-[#A38A7C]">
                      Chưa có điểm số nào. Hãy hát hết bài hoặc bấm &quot;Chấm điểm&quot; để lên Bảng Vàng!
                    </div>
                  ) : (
                    leaderboard.slice(0, 15).map((entry, idx) => (
                      <div
                        key={`${entry.timestamp}-${idx}`}
                        className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                          idx === 0
                            ? 'bg-gradient-to-r from-[#2f1a09] to-[#1a0a0e] border-[#D4AF37]/60'
                            : 'bg-[#1a0a0e] border-white/8'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-black text-sm shrink-0 ${
                              idx === 0
                                ? 'bg-[#D4AF37] text-[#1A090D]'
                                : idx === 1
                                  ? 'bg-slate-300 text-slate-900'
                                  : idx === 2
                                    ? 'bg-amber-700 text-amber-100'
                                    : 'bg-white/10 text-[#C9B3A5]'
                            }`}
                          >
                            {idx + 1}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-white truncate">
                              {formatSingerDisplay(entry.singerName, entry.coSingerName)}
                            </div>
                            <div className="text-[11px] text-[#C9B3A5] truncate">{entry.songTitle}</div>
                            <div className="text-[10px] text-[#F3D06B]">{entry.rankTitle}</div>
                          </div>
                        </div>
                        <div className="font-mono tabular-nums text-2xl font-black text-[#F3D06B] shrink-0">
                          {entry.totalScore}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {dockTab === 'bot' && (
                <div className="space-y-3">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#F3D06B] font-bold">
                    TÍNH CÁCH MC BOT TẾT
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {Object.values(BOT_PERSONALITIES).map((p) => {
                      const active = botConfig.personality === p.id;
                      return (
                        <button
                          key={p.id}
                          onClick={() => sendControl({ action: 'setBot', personality: p.id })}
                          className={`p-3 rounded-2xl border text-left transition-all focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none ${
                            active
                              ? 'bg-[#2a1015] border-[#D4AF37]/60'
                              : 'bg-[#1a0a0e] border-white/8 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold text-white">{p.name}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#D4AF37]/20 text-[#F3D06B]">
                              {p.badge}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#C9B3A5] mt-0.5">{p.tagline}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Voice Toggle */}
                  <button
                    onClick={() => sendControl({ action: 'setBot', voiceEnabled: !botConfig.voiceEnabled })}
                    className="w-full py-2.5 px-3 rounded-xl bg-[#1d0b10] border border-white/10 text-xs font-bold flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      {botConfig.voiceEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-red-400" />}
                      <span>Giọng đọc MC Bot (Tiếng Việt)</span>
                    </span>
                    <span className={botConfig.voiceEnabled ? 'text-emerald-400' : 'text-red-400'}>
                      {botConfig.voiceEnabled ? 'BẬT' : 'TẮT'}
                    </span>
                  </button>

                  {/* Interactive Bot Triggers & Soundboard */}
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#C9B3A5]">TƯƠNG TÁC NHANH</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => sendControl({ action: 'luckyDraw', sender: tvSingerName || 'Cả Nhà' })}
                        className="py-2.5 px-3 rounded-xl bg-[#991B1B] hover:bg-[#B91C1C] text-xs font-bold text-white flex items-center justify-center gap-1.5 col-span-2"
                      >
                        <Gift className="w-4 h-4 text-[#F3D06B]" />
                        <span>🧧 Rút Quẻ Lì Xì Đầu Năm</span>
                      </button>
                      <button
                        onClick={() => sendControl({ action: 'botTrigger', trigger: 'praise' })}
                        className="py-2 px-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold"
                      >
                        👏 Khen ca sĩ
                      </button>
                      <button
                        onClick={() => sendControl({ action: 'botTrigger', trigger: 'roast' })}
                        className="py-2 px-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold"
                      >
                        😈 Khịa nhẹ
                      </button>
                      <button
                        onClick={() => { playPartySfx('drum'); canvasRef.current?.spawnReaction('lixi', 5); }}
                        className="py-2 px-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold"
                      >
                        🥁 Trống Lân
                      </button>
                      <button
                        onClick={() => { playPartySfx('firework'); canvasRef.current?.spawnFireworkBurst(3); }}
                        className="py-2 px-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold"
                      >
                        🎆 Pháo Hoa
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* FULL-SCREEN SCORING CEREMONY MODAL (Chấm Điểm Cuối Bài) */}
      {activeScore && (
        <div className="fixed inset-0 z-50 bg-[#0d0406]/92 backdrop-blur-xl flex items-center justify-center p-6">
          <div className="max-w-2xl w-full rounded-3xl bg-gradient-to-b from-[#1f0b10] to-[#120609] border-2 border-[#D4AF37]/65 p-8 shadow-2xl text-center space-y-6">
            <div className="space-y-1">
              <div className="text-xs font-mono uppercase tracking-[0.22em] text-[#F3D06B] font-bold">
                KẾT QUẢ CHẤM ĐIỂM · {botProfile.name.toUpperCase()}
              </div>
              <h2 className="text-3xl font-extrabold text-white">
                {formatSingerDisplay(activeScore.singerName, activeScore.coSingerName)}
              </h2>
              <p className="text-sm text-[#C9B3A5]">{activeScore.songTitle}</p>
            </div>

            {/* Big Tabular Score */}
            <div className="flex flex-col items-center">
              <div className="font-mono tabular-nums text-8xl font-black text-transparent bg-clip-text bg-gradient-to-b from-[#FFF3C4] via-[#F3D06B] to-[#B5891E] drop-shadow-2xl leading-none">
                {displayedScore}
              </div>
              <div className="mt-3 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#B91C1C] border border-[#F3D06B]/60 text-[#FFF8E7] text-sm font-extrabold tracking-wide">
                <Trophy className="w-4 h-4 text-[#F3D06B]" />
                <span>{activeScore.rankTitle}</span>
              </div>
            </div>

            {/* 4-Axis Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
              {[
                { label: 'Cao độ', val: activeScore.breakdown.pitch },
                { label: 'Nhịp điệu', val: activeScore.breakdown.rhythm },
                { label: 'Truyền cảm', val: activeScore.breakdown.expression },
                { label: 'Độ cháy', val: activeScore.breakdown.hype }
              ].map((m) => (
                <div key={m.label} className="p-3 rounded-2xl bg-black/35 border border-white/10">
                  <div className="text-[11px] text-[#C9B3A5]">{m.label}</div>
                  <div className="font-mono tabular-nums text-xl font-black text-[#F3D06B] mt-0.5">{m.val}</div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 mt-1.5 overflow-hidden">
                    <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${m.val}%` }} />
                  </div>
                </div>
              ))}
            </div>

            {/* Bot Witty Commentary & Lucky Lì Xì */}
            <div className="p-4 rounded-2xl bg-[#260d13] border border-[#D4AF37]/30 text-sm text-[#FAF5EB] leading-relaxed">
              &ldquo;{activeScore.botComment}&rdquo;
            </div>
            <div className="text-xs font-medium text-[#FDE68A] bg-[#D4AF37]/10 border border-[#D4AF37]/25 rounded-xl py-2 px-4">
              🧧 {activeScore.luckyLixi}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                onClick={() => sendControl({ action: 'replay' })}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-bold flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-[#F3D06B] focus-visible:outline-none"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Hát lại</span>
              </button>
              <button
                onClick={() => sendControl({ action: 'next' })}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B5891E] text-[#1A090D] text-sm font-extrabold flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                <SkipForward className="w-4 h-4" />
                <span>
                  {queue.length > 0
                    ? `Bài tiếp (${queue[0].singerName}) · ${scoreCountdown}s`
                    : `Về sảnh chờ · ${scoreCountdown}s`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Host Wi-Fi QR & Family Greeting Settings Modal */}
      {showHostSettings && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowHostSettings(false)}
        >
          <form
            onSubmit={saveHostSettings}
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-3xl bg-[#180a0e] border border-[#D4AF37]/50 p-6 space-y-4 shadow-2xl select-text"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#F3D06B] font-extrabold text-sm uppercase tracking-wider">
                <Wifi className="w-5 h-5" />
                <span>Cài Đặt QR Wi-Fi &amp; Lời Chào Tết</span>
              </div>
              <button
                type="button"
                onClick={() => setShowHostSettings(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-bold text-[#F3D06B] mb-1">🏮 Tên Gia Chủ / Tiêu Đề Sảnh Tết</label>
                <input
                  type="text"
                  value={hostForm.familyName}
                  onChange={(e) => setHostForm({ ...hostForm, familyName: e.target.value })}
                  placeholder="VD: Gia Đình Chú Huy Chúc Mừng Năm Mới"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-[#D4AF37]/30 text-white focus:outline-none focus:border-[#F3D06B]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#F3D06B] mb-1">✨ Lời Chào Khách Tới Nhà</label>
                <textarea
                  rows={2}
                  value={hostForm.welcomeMessage}
                  onChange={(e) => setHostForm({ ...hostForm, welcomeMessage: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-[#D4AF37]/30 text-white text-xs focus:outline-none focus:border-[#F3D06B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-emerald-300 mb-1">📶 Tên Wi-Fi (SSID)</label>
                  <input
                    type="text"
                    value={hostForm.wifiSsid}
                    onChange={(e) => setHostForm({ ...hostForm, wifiSsid: e.target.value })}
                    placeholder="VD: Nha_Chu_Huy_5G"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-emerald-400/35 text-white focus:outline-none focus:border-emerald-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-emerald-300 mb-1">🔑 Mật Khẩu Wi-Fi</label>
                  <input
                    type="text"
                    value={hostForm.wifiPassword}
                    onChange={(e) => setHostForm({ ...hostForm, wifiPassword: e.target.value })}
                    placeholder="Nhập mật khẩu Wi-Fi"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-emerald-400/35 text-white focus:outline-none focus:border-emerald-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#C9B3A5] mb-1">Bảo mật Wi-Fi</label>
                  <select
                    value={hostForm.wifiEncryption}
                    onChange={(e) => setHostForm({ ...hostForm, wifiEncryption: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs"
                  >
                    <option value="WPA">WPA / WPA2 / WPA3 (Phổ biến)</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">Không mật khẩu</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#C9B3A5] mb-1">Thời gian nghỉ giữa 2 lần Camera chào (giây)</label>
                  <input
                    type="number"
                    min={8}
                    max={180}
                    value={hostForm.cameraCooldownSec}
                    onChange={(e) => setHostForm({ ...hostForm, cameraCooldownSec: Number(e.target.value) || 25 })}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#E6D5C8] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={hostForm.cameraGreetingEnabled}
                  onChange={(e) => setHostForm({ ...hostForm, cameraGreetingEnabled: e.target.checked })}
                  className="accent-[#F3D06B] w-4 h-4"
                />
                Tự động phát pháo hoa &amp; giọng nói MC Bot chào khi Camera thấy khách bước vào
              </label>

              {/* Custom House Guides Editor (Siri Tết Q&A) */}
              <div className="pt-3 border-t border-[#D4AF37]/25 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-extrabold text-[#F3D06B]">
                    🗺️ Hướng Dẫn Nhà Cho Siri Tết (Ao tôm, WC, Chỗ để xe...)
                  </div>
                  <button
                    type="button"
                    onClick={addNewGuideRow}
                    className="px-2.5 py-1 rounded-lg bg-[#D4AF37]/20 hover:bg-[#D4AF37]/30 border border-[#D4AF37]/40 text-[#F3D06B] text-[11px] font-bold"
                  >
                    + Thêm hướng dẫn
                  </button>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {(hostForm.houseGuides || []).map((g, idx) => (
                    <div key={g.id || idx} className="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={g.icon}
                          onChange={(e) => updateGuideField(idx, 'icon', e.target.value)}
                          className="w-10 text-center px-1 py-1 rounded-lg bg-black/60 border border-white/15 text-sm"
                          title="Emoji"
                        />
                        <input
                          type="text"
                          value={g.title}
                          onChange={(e) => updateGuideField(idx, 'title', e.target.value)}
                          placeholder="Tiêu đề (VD: Đường ra ao tôm)"
                          className="flex-1 px-2.5 py-1 rounded-lg bg-black/60 border border-white/15 text-xs text-white font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => removeGuideRow(idx)}
                          className="p-1.5 rounded-lg bg-red-500/20 text-red-200 hover:bg-red-500/35"
                          title="Xóa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={g.keywords}
                        onChange={(e) => updateGuideField(idx, 'keywords', e.target.value)}
                        placeholder="Từ khóa (cách nhau dấu phẩy: ao tom, ao ca, vuon)"
                        className="w-full px-2.5 py-1 rounded-lg bg-black/60 border border-white/10 text-[11px] text-[#FDE68A]"
                      />
                      <textarea
                        rows={2}
                        value={g.answer}
                        onChange={(e) => updateGuideField(idx, 'answer', e.target.value)}
                        placeholder="Câu trả lời Siri Tết sẽ đọc..."
                        className="w-full px-2.5 py-1 rounded-lg bg-black/60 border border-white/10 text-[11px] text-white"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowHostSettings(false)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingHostForm}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B5891E] text-[#1A090D] text-xs font-extrabold disabled:opacity-50"
              >
                {savingHostForm ? 'Đang lưu...' : '💾 Lưu & Tạo Mã QR Wi-Fi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR & Google TV Connection Guide Modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="max-w-lg w-full rounded-3xl bg-[#180a0e] border border-[#D4AF37]/50 p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#F3D06B] font-extrabold text-sm uppercase tracking-wider">
                <Tv className="w-5 h-5" />
                <span>Kết Nối Điện Thoại &amp; Mở Trên Google TV</span>
              </div>
              <button
                onClick={() => setShowQrModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5">
              <div className="bg-[#FFF9EB] p-3 rounded-2xl shrink-0">
                {qrDataUrl && <img src={qrDataUrl} alt="QR Remote" className="w-44 h-44 object-contain" />}
              </div>
              <div className="space-y-2.5 text-xs text-[#E6D5C8]">
                <div className="font-bold text-white text-sm">1. Khách mời dùng điện thoại:</div>
                <p>Mở Camera quét mã QR bên cạnh để đặt tên, xếp bài Karaoke, bắn pháo hoa, rút quẻ lì xì và bật Mic Không Dây.</p>
                <div className="font-mono text-emerald-300 bg-black/50 p-2 rounded-lg border border-white/10 break-all select-all">
                  {remoteUrl}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#240d13] border border-[#D4AF37]/30 space-y-2 text-xs">
              <div className="font-bold text-[#F3D06B] flex items-center gap-1.5">
                <Tv className="w-4 h-4" />
                <span>2. Cách mở trực tiếp trên Google TV / Android TV:</span>
              </div>
              <p className="text-[#E6D5C8] leading-relaxed">
                Mở trình duyệt trên Google TV (như <strong>TV Bro</strong>, <strong>Chrome</strong> hoặc <strong>Downloader</strong>) cùng mạng Wi-Fi và nhập đúng địa chỉ sau:
              </p>
              <div className="font-mono text-sm font-bold text-[#F3D06B] bg-black/50 px-3 py-2 rounded-lg border border-[#D4AF37]/30 select-all">
                {tvUrl}
              </div>
              <p className="text-[11px] text-[#C9B3A5]">
                Hỗ trợ điều khiển Remote D-Pad trên Google TV (Phím mũi tên, OK, M bật Mic, S chấm điểm, N bài tiếp, F toàn màn hình).
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
