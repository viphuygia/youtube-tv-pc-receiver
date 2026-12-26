import type express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import QRCode from 'qrcode';
import {
  BOT_PERSONALITIES,
  TET_KARAOKE_CATALOG,
  LUCKY_LIXI_FORTUNES,
  BotPersonality,
  ScoreResult,
  buildScoreResult,
  getIntroAnnouncement,
  getLiveHypeComment,
  getBotChatReply,
  formatSingerDisplay
} from './src/karaoke/karaokeCatalog.ts';

export interface KaraokeQueueItem {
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

export interface KaraokeCurrentSong extends KaraokeQueueItem {
  status: 'playing' | 'paused' | 'scoring';
  startedAt: number;
}

export type TvMode = 'lobby' | 'karaoke' | 'baucua' | 'camera';
export type BauCuaFace = 'bau' | 'cua' | 'tom' | 'ca' | 'ga' | 'nai';

export interface HouseGuideItem {
  id: string;
  title: string;
  icon: string;
  keywords: string;
  answer: string;
}

export const DEFAULT_HOUSE_GUIDES: HouseGuideItem[] = [
  {
    id: 'ao-tom',
    title: 'Đường ra ao tôm',
    icon: '🦐',
    keywords: 'ao tom, ao ca, vuon, sau nha, cau ca, tham quan',
    answer:
      'Đi thẳng hết hành lang phòng khách, rẽ phải qua cửa bếp rồi đi thêm khoảng 20 mét là tới ao tôm mát rượi ạ! Nhớ mang dép tổ ong cho đỡ trơn nhé!'
  },
  {
    id: 'toilet',
    title: 'Nhà vệ sinh',
    icon: '🚻',
    keywords: 've sinh, toilet, wc, rua tay, nha tam',
    answer: 'Nhà vệ sinh nằm ở cuối hành lang bên tay trái, ngay cạnh cầu thang nhé quý khách!'
  },
  {
    id: 'do-an',
    title: 'Bánh mứt & Nước uống',
    icon: '🍻',
    keywords: 'an, uong, tra, bia, nuoc ngot, banh tet, mut, tu lanh',
    answer:
      'Bánh mứt và trà nóng có sẵn trên bàn phòng khách, còn bia và nước ngọt ướp lạnh nằm trong tủ lạnh góc bếp — cứ tự nhiên như ở nhà nhé!'
  },
  {
    id: 'de-xe',
    title: 'Chỗ để xe',
    icon: '🛵',
    keywords: 'de xe, bai xe, xe may, oto, cong',
    answer:
      'Xe máy cứ chạy thẳng vào sân có mái che bên hông nhà, còn ô tô đậu dọc đường trước cổng rất rộng rãi và an toàn ạ!'
  },
  {
    id: 'li-xi',
    title: 'Rút quẻ Lì xì',
    icon: '🧧',
    keywords: 'li xi, mung tuoi, qua tet',
    answer:
      "Muốn nhận lộc đầu năm cứ nói 'Rút quẻ lì xì' hoặc quét mã QR trên TV để hái lộc ngay nhé!"
  }
];

function normalizeVi(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface TetHostConfig {
  familyName: string;
  welcomeMessage: string;
  wifiSsid: string;
  wifiPassword: string;
  wifiEncryption: 'WPA' | 'WEP' | 'nopass';
  cameraGreetingEnabled: boolean;
  cameraCooldownSec: number;
  houseGuides: HouseGuideItem[];
}

export interface TetPhotoItem {
  id: string;
  filename: string;
  url: string;
  caption: string;
  takenBy: string;
  createdAt: number;
}

export interface BauCuaBet {
  id: string;
  playerName: string;
  face: BauCuaFace;
  amount: number;
}

export interface BauCuaState {
  roundNumber: number;
  status: 'betting' | 'rolling' | 'revealed';
  lastDice: BauCuaFace[];
  bets: BauCuaBet[];
  scores: Record<string, number>;
  history: BauCuaFace[][];
  lastWinners: { playerName: string; delta: number }[];
}

export interface KaraokeRoomState {
  tvMode: TvMode;
  tetConfig: TetHostConfig;
  wifiQrDataUrl: string;
  photos: TetPhotoItem[];
  bauCua: BauCuaState;
  currentSong: KaraokeCurrentSong | null;
  queue: KaraokeQueueItem[];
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
    activeSamples: number;
    totalSamples: number;
    pitchSum: number;
    rhythmSum: number;
    crowdHype: number;
    micSource: 'none' | 'tv' | 'phone';
    micOwner: string;
  };
  connectedGuests: number;
}

function extractYouTubeVideoId(input: string): string {
  const trimmed = (input || '').trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/);
  return m?.[1] || '';
}

export function attachKaraokeServer(params: {
  app: express.Express;
  baseDir: string;
  port: number;
  getLocalIp: () => string;
}): { karaokeWss: WebSocketServer } {
  const { app, baseDir, port, getLocalIp } = params;
  const storePath = path.join(baseDir, '.yt-karaoke-store.json');
  const photosDir = path.join(baseDir, '.tet-photos');
  try {
    if (!fs.existsSync(photosDir)) fs.mkdirSync(photosDir, { recursive: true });
  } catch {}
  const karaokeWss = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();
  const guestSockets = new Map<WebSocket, { name: string; role: 'tv' | 'remote' }>();

  let lastBotAutoCommentAt = 0;
  let lastComboMilestone = 0;
  let lastCrowdMilestone = 0;
  let lastCameraGreetingAt = 0;

  const BAU_CUA_FACES: BauCuaFace[] = ['bau', 'cua', 'tom', 'ca', 'ga', 'nai'];
  const BAU_CUA_LABELS: Record<BauCuaFace, string> = {
    bau: '🍐 Bầu',
    cua: '🦀 Cua',
    tom: '🦐 Tôm',
    ca: '🐟 Cá',
    ga: '🐓 Gà',
    nai: '🦌 Nai'
  };

  function escapeWifiField(val: string): string {
    return (val || '').replace(/([\\;,:"])/g, '\\$1');
  }

  async function rebuildWifiQr() {
    const ssid = roomState.tetConfig.wifiSsid.trim();
    if (!ssid) {
      roomState.wifiQrDataUrl = '';
      return;
    }
    const enc = roomState.tetConfig.wifiEncryption || 'WPA';
    const pass = enc === 'nopass' ? '' : roomState.tetConfig.wifiPassword;
    const wifiString = `WIFI:T:${enc};S:${escapeWifiField(ssid)};P:${escapeWifiField(pass)};;`;
    try {
      roomState.wifiQrDataUrl = await QRCode.toDataURL(wifiString, {
        width: 280,
        margin: 1,
        color: { dark: '#1a0608', light: '#fff9eb' }
      });
    } catch {
      roomState.wifiQrDataUrl = '';
    }
  }

  const createEmptyMetrics = (): KaraokeRoomState['liveMetrics'] => ({
    energy: 0,
    pitchHz: 0,
    combo: 0,
    maxCombo: 0,
    activeSamples: 0,
    totalSamples: 0,
    pitchSum: 0,
    rhythmSum: 0,
    crowdHype: 0,
    micSource: 'none',
    micOwner: ''
  });

  const roomState: KaraokeRoomState = {
    tvMode: 'lobby',
    tetConfig: {
      familyName: 'Gia Đình Chúc Mừng Năm Mới',
      welcomeMessage: 'Kính chúc quý khách An Khang Thịnh Vượng — Vạn Sự Như Ý! Quét mã QR bên cạnh để vào Wi-Fi và chọn bài Karaoke nhé!',
      wifiSsid: '',
      wifiPassword: '',
      wifiEncryption: 'WPA',
      cameraGreetingEnabled: true,
      cameraCooldownSec: 25,
      houseGuides: DEFAULT_HOUSE_GUIDES.map((g) => ({ ...g }))
    },
    wifiQrDataUrl: '',
    photos: [],
    bauCua: {
      roundNumber: 1,
      status: 'betting',
      lastDice: ['bau', 'cua', 'tom'],
      bets: [],
      scores: {},
      history: [],
      lastWinners: []
    },
    currentSong: null,
    queue: [],
    leaderboard: [],
    lastScore: null,
    botConfig: {
      personality: 'tao-quan',
      voiceEnabled: true,
      autoComment: true
    },
    liveMetrics: createEmptyMetrics(),
    connectedGuests: 0
  };

  // Load persisted leaderboard, bot config, queue, tetConfig, photos & bauCua scores
  try {
    if (fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      if (Array.isArray(parsed?.leaderboard)) roomState.leaderboard = parsed.leaderboard.slice(0, 50);
      if (Array.isArray(parsed?.queue)) roomState.queue = parsed.queue.slice(0, 100);
      if (parsed?.botConfig && typeof parsed.botConfig === 'object') {
        roomState.botConfig = {
          personality: BOT_PERSONALITIES[parsed.botConfig.personality as BotPersonality]
            ? parsed.botConfig.personality
            : 'tao-quan',
          voiceEnabled: parsed.botConfig.voiceEnabled !== false,
          autoComment: parsed.botConfig.autoComment !== false
        };
      }
      if (parsed?.tetConfig && typeof parsed.tetConfig === 'object') {
        roomState.tetConfig = {
          familyName: typeof parsed.tetConfig.familyName === 'string' && parsed.tetConfig.familyName.trim()
            ? parsed.tetConfig.familyName.trim().slice(0, 60)
            : roomState.tetConfig.familyName,
          welcomeMessage: typeof parsed.tetConfig.welcomeMessage === 'string' && parsed.tetConfig.welcomeMessage.trim()
            ? parsed.tetConfig.welcomeMessage.trim().slice(0, 220)
            : roomState.tetConfig.welcomeMessage,
          wifiSsid: typeof parsed.tetConfig.wifiSsid === 'string' ? parsed.tetConfig.wifiSsid.slice(0, 64) : '',
          wifiPassword: typeof parsed.tetConfig.wifiPassword === 'string' ? parsed.tetConfig.wifiPassword.slice(0, 64) : '',
          wifiEncryption: ['WPA', 'WEP', 'nopass'].includes(parsed.tetConfig.wifiEncryption) ? parsed.tetConfig.wifiEncryption : 'WPA',
          cameraGreetingEnabled: parsed.tetConfig.cameraGreetingEnabled !== false,
          cameraCooldownSec: Math.min(180, Math.max(8, Number(parsed.tetConfig.cameraCooldownSec) || 25)),
          houseGuides: Array.isArray(parsed.tetConfig.houseGuides) && parsed.tetConfig.houseGuides.length > 0
            ? parsed.tetConfig.houseGuides
                .filter((g: any) => g && typeof g.title === 'string' && typeof g.answer === 'string')
                .slice(0, 20)
                .map((g: any, idx: number) => ({
                  id: typeof g.id === 'string' && g.id.trim() ? g.id.trim().slice(0, 40) : `guide-${idx}`,
                  title: g.title.trim().slice(0, 60),
                  icon: typeof g.icon === 'string' && g.icon.trim() ? g.icon.trim().slice(0, 8) : '📍',
                  keywords: typeof g.keywords === 'string' ? g.keywords.slice(0, 180) : '',
                  answer: g.answer.trim().slice(0, 320)
                }))
            : DEFAULT_HOUSE_GUIDES.map((g) => ({ ...g }))
        };
      }
      if (Array.isArray(parsed?.photos)) {
        roomState.photos = parsed.photos
          .filter((p: any) => p?.filename && fs.existsSync(path.join(photosDir, path.basename(p.filename))))
          .slice(0, 30);
      }
      if (parsed?.bauCuaScores && typeof parsed.bauCuaScores === 'object') {
        roomState.bauCua.scores = parsed.bauCuaScores;
      }
    }
  } catch {}
  rebuildWifiQr().catch(() => {});

  function saveStore() {
    try {
      fs.writeFileSync(
        storePath,
        JSON.stringify(
          {
            leaderboard: roomState.leaderboard.slice(0, 50),
            queue: roomState.queue.slice(0, 100),
            botConfig: roomState.botConfig,
            tetConfig: roomState.tetConfig,
            photos: roomState.photos.slice(0, 30),
            bauCuaScores: roomState.bauCua.scores
          },
          null,
          2
        ),
        'utf8'
      );
    } catch {}
  }

  function broadcast(payload: any) {
    const raw = JSON.stringify(payload);
    clients.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(raw);
        } catch {}
      }
    });
  }

  function countRemotes() {
    let n = 0;
    guestSockets.forEach((info, ws) => {
      if (ws.readyState === WebSocket.OPEN && info.role === 'remote') n++;
    });
    roomState.connectedGuests = n;
  }

  function broadcastState() {
    countRemotes();
    broadcast({
      type: 'karaoke_state',
      state: roomState
    });
  }

  function emitBotMessage(text: string, mood: 'intro' | 'hype' | 'score' | 'chat' | 'lucky' = 'hype', speak = true) {
    const profile = BOT_PERSONALITIES[roomState.botConfig.personality];
    broadcast({
      type: 'bot_message',
      bot: {
        id: profile.id,
        name: profile.name,
        role: profile.role,
        badge: profile.badge
      },
      text,
      mood,
      speak: speak && roomState.botConfig.voiceEnabled,
      timestamp: Date.now()
    });
  }

  function startSongItem(item: KaraokeQueueItem) {
    roomState.tvMode = 'karaoke';
    roomState.lastScore = null;
    roomState.liveMetrics = createEmptyMetrics();
    lastComboMilestone = 0;
    lastCrowdMilestone = 0;
    roomState.currentSong = {
      ...item,
      status: 'playing',
      startedAt: Date.now()
    };
    saveStore();
    broadcastState();
    const intro = getIntroAnnouncement(
      roomState.botConfig.personality,
      item.singerName,
      item.title,
      item.coSingerName
    );
    emitBotMessage(intro, 'intro', true);
  }

  function playNextInQueue() {
    if (roomState.queue.length === 0) {
      roomState.currentSong = null;
      roomState.liveMetrics = createEmptyMetrics();
      saveStore();
      broadcastState();
      return false;
    }
    const next = roomState.queue.shift()!;
    startSongItem(next);
    return true;
  }

  function finishCurrentSongAndScore(overrideMetrics?: { pitch?: number; rhythm?: number; expression?: number }) {
    const song = roomState.currentSong;
    if (!song) return null;

    const m = roomState.liveMetrics;
    const hasAudioData = m.activeSamples >= 6;
    const activeRatio = m.totalSamples > 0 ? m.activeSamples / m.totalSamples : 0;

    // Combine real mic telemetry (when available) with lively festive baseline so TVs without a mic still feel fun
    const avgPitch = hasAudioData
      ? Math.min(100, 68 + (m.pitchSum / m.activeSamples) * 0.32 + Math.min(8, m.maxCombo * 0.25))
      : 78 + Math.floor(Math.random() * 19);
    const avgRhythm = hasAudioData
      ? Math.min(100, 66 + (m.rhythmSum / m.activeSamples) * 0.3 + Math.min(10, activeRatio * 20))
      : 76 + Math.floor(Math.random() * 21);
    const expression = hasAudioData
      ? Math.min(100, 70 + Math.min(18, m.maxCombo * 0.5) + Math.min(12, activeRatio * 24))
      : 80 + Math.floor(Math.random() * 18);
    const hype = Math.min(100, 72 + Math.min(28, m.crowdHype * 3.5));

    const result = buildScoreResult({
      personality: roomState.botConfig.personality,
      singerName: song.singerName,
      coSingerName: song.coSingerName,
      songTitle: song.title,
      videoId: song.videoId,
      pitch: overrideMetrics?.pitch ?? avgPitch,
      rhythm: overrideMetrics?.rhythm ?? avgRhythm,
      expression: overrideMetrics?.expression ?? expression,
      hype
    });

    roomState.currentSong = { ...song, status: 'scoring' };
    roomState.lastScore = result;
    roomState.leaderboard.push(result);
    roomState.leaderboard.sort((a, b) => b.totalScore - a.totalScore || b.timestamp - a.timestamp);
    roomState.leaderboard = roomState.leaderboard.slice(0, 50);
    saveStore();
    broadcastState();
    broadcast({ type: 'score_ceremony', score: result });
    emitBotMessage(result.botComment, 'score', true);
    return result;
  }

  // WebSocket handling for /ws/karaoke
  karaokeWss.on('connection', (ws: WebSocket) => {
    clients.add(ws);
    guestSockets.set(ws, { name: 'Khách', role: 'remote' });
    countRemotes();

    ws.send(JSON.stringify({ type: 'karaoke_state', state: roomState }));

    ws.on('message', (raw: Buffer | string) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'register') {
          const role = msg.role === 'tv' ? 'tv' : 'remote';
          const name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 32) : 'Khách';
          guestSockets.set(ws, { name, role });
          broadcastState();
          return;
        }

        if (msg.type === 'reaction') {
          const kind = typeof msg.kind === 'string' ? msg.kind : 'fireworks';
          const sender = typeof msg.sender === 'string' && msg.sender.trim() ? msg.sender.trim().slice(0, 28) : 'Khách';
          roomState.liveMetrics.crowdHype = Math.min(30, roomState.liveMetrics.crowdHype + 1);
          broadcast({
            type: 'reaction',
            kind,
            sender,
            timestamp: Date.now()
          });
          if (
            roomState.currentSong?.status === 'playing' &&
            roomState.botConfig.autoComment &&
            roomState.liveMetrics.crowdHype >= lastCrowdMilestone + 6 &&
            Date.now() - lastBotAutoCommentAt > 9000
          ) {
            lastCrowdMilestone = roomState.liveMetrics.crowdHype;
            lastBotAutoCommentAt = Date.now();
            emitBotMessage(
              getLiveHypeComment(roomState.botConfig.personality, formatSingerDisplay(roomState.currentSong.singerName, roomState.currentSong.coSingerName), 'crowd'),
              'hype',
              true
            );
          }
          return;
        }

        if (msg.type === 'danmaku') {
          const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 120) : '';
          if (!text) return;
          const sender = typeof msg.sender === 'string' && msg.sender.trim() ? msg.sender.trim().slice(0, 28) : 'Khách';
          const color = typeof msg.color === 'string' ? msg.color : '#F3D06B';
          roomState.liveMetrics.crowdHype = Math.min(30, roomState.liveMetrics.crowdHype + 1);
          broadcast({
            type: 'danmaku',
            id: randomUUID(),
            text,
            sender,
            color,
            timestamp: Date.now()
          });
          return;
        }

        if (msg.type === 'sfx') {
          const sound = typeof msg.sound === 'string' ? msg.sound : 'applause';
          const sender = typeof msg.sender === 'string' && msg.sender.trim() ? msg.sender.trim().slice(0, 28) : 'Khách';
          roomState.liveMetrics.crowdHype = Math.min(30, roomState.liveMetrics.crowdHype + 1);
          broadcast({
            type: 'sfx',
            sound,
            sender,
            timestamp: Date.now()
          });
          return;
        }

        if (msg.type === 'audio_telemetry') {
          if (!roomState.currentSong || roomState.currentSong.status !== 'playing') return;
          const energy = Math.max(0, Math.min(100, Number(msg.energy) || 0));
          const pitchHz = Math.max(0, Math.min(1400, Number(msg.pitchHz) || 0));
          const pitchStability = Math.max(0, Math.min(100, Number(msg.pitchStability) || 0));
          const source = msg.source === 'phone' ? 'phone' : 'tv';
          const owner = typeof msg.owner === 'string' ? msg.owner.slice(0, 28) : '';

          const m = roomState.liveMetrics;
          m.energy = energy;
          m.pitchHz = pitchHz;
          m.micSource = source;
          if (owner) m.micOwner = owner;
          m.totalSamples++;

          if (energy >= 12) {
            m.activeSamples++;
            m.combo++;
            if (m.combo > m.maxCombo) m.maxCombo = m.combo;
            m.pitchSum += pitchStability > 0 ? pitchStability : Math.min(100, 65 + energy * 0.35);
            m.rhythmSum += Math.min(100, 70 + Math.min(30, energy * 0.45));

            if (
              roomState.botConfig.autoComment &&
              m.combo >= lastComboMilestone + 18 &&
              Date.now() - lastBotAutoCommentAt > 11000
            ) {
              lastComboMilestone = m.combo;
              lastBotAutoCommentAt = Date.now();
              emitBotMessage(
                getLiveHypeComment(
                  roomState.botConfig.personality,
                  formatSingerDisplay(roomState.currentSong.singerName, roomState.currentSong.coSingerName),
                  'combo'
                ),
                'hype',
                true
              );
            }
          } else {
            m.combo = Math.max(0, m.combo - 2);
          }

          broadcast({
            type: 'audio_telemetry',
            energy,
            pitchHz,
            combo: m.combo,
            maxCombo: m.maxCombo,
            source,
            owner: m.micOwner
          });
          return;
        }

        if (msg.type === 'song_ended') {
          if (roomState.currentSong && roomState.currentSong.status === 'playing') {
            finishCurrentSongAndScore();
          }
          return;
        }
      } catch {}
    });

    ws.on('close', () => {
      clients.delete(ws);
      guestSockets.delete(ws);
      broadcastState();
    });
  });

  // ==========================================
  // REST API ENDPOINTS (/api/karaoke/*)
  // ==========================================

  app.get('/api/karaoke/state', async (_req, res) => {
    const localIp = getLocalIp();
    const tvUrl = `http://${localIp}:${port}/karaoke`;
    const remoteUrl = `http://${localIp}:${port}/karaoke/remote`;
    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(remoteUrl, {
        width: 260,
        margin: 1,
        color: { dark: '#1c0a0d', light: '#fff9eb' }
      });
    } catch {}
    countRemotes();
    return res.json({
      localIp,
      port,
      tvUrl,
      remoteUrl,
      qrDataUrl,
      state: roomState,
      catalog: TET_KARAOKE_CATALOG,
      personalities: Object.values(BOT_PERSONALITIES)
    });
  });

  // Live YouTube Karaoke Search (Zero API Key — parses ytInitialData with curated fallback)
  app.get('/api/karaoke/search', async (req, res) => {
    const rawQuery = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    if (!rawQuery) {
      return res.json({ results: TET_KARAOKE_CATALOG.slice(0, 12), source: 'catalog' });
    }

    // Direct YouTube URL / Video ID shortcut
    const directId = extractYouTubeVideoId(rawQuery);
    if (directId) {
      let title = `Karaoke Video (${directId})`;
      try {
        const oRes = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${directId}&format=json`, {
          signal: AbortSignal.timeout(4000)
        });
        if (oRes.ok) {
          const oJson = (await oRes.json()) as any;
          if (oJson?.title) title = oJson.title;
        }
      } catch {}
      return res.json({
        results: [
          {
            videoId: directId,
            title,
            artist: 'Link YouTube trực tiếp',
            durationLabel: '',
            thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`
          }
        ],
        source: 'direct'
      });
    }

    const searchQuery = /karaoke/i.test(rawQuery) ? rawQuery : `${rawQuery} karaoke`;
    try {
      const ytRes = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
        {
          signal: AbortSignal.timeout(8000),
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
          }
        }
      );
      if (ytRes.ok) {
        const html = await ytRes.text();
        const marker = 'var ytInitialData = ';
        const idx = html.indexOf(marker);
        if (idx !== -1) {
          const endIdx = html.indexOf(';</script>', idx);
          if (endIdx !== -1) {
            const jsonStr = html.slice(idx + marker.length, endIdx);
            const data = JSON.parse(jsonStr);
            const sections =
              data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
            const results: any[] = [];
            for (const sec of sections) {
              const items = sec?.itemSectionRenderer?.contents || [];
              for (const item of items) {
                const vr = item?.videoRenderer;
                if (!vr?.videoId) continue;
                const title = vr.title?.runs?.map((r: any) => r.text).join('') || 'YouTube Karaoke';
                const artist = vr.ownerText?.runs?.[0]?.text || 'YouTube';
                const durationLabel = vr.lengthText?.simpleText || '';
                results.push({
                  videoId: vr.videoId,
                  title,
                  artist,
                  durationLabel,
                  thumbnail: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`
                });
                if (results.length >= 12) break;
              }
              if (results.length >= 12) break;
            }
            if (results.length > 0) {
              return res.json({ results, source: 'youtube' });
            }
          }
        }
      }
    } catch {}

    // Graceful fallback: filter curated catalog
    const lower = rawQuery.toLowerCase();
    const filtered = TET_KARAOKE_CATALOG.filter(
      (s) => s.title.toLowerCase().includes(lower) || s.artist.toLowerCase().includes(lower)
    ).map((s) => ({
      ...s,
      thumbnail: `https://i.ytimg.com/vi/${s.videoId}/hqdefault.jpg`
    }));
    return res.json({ results: filtered, source: 'catalog-fallback' });
  });

  // Add song to queue with Singer Name
  app.post('/api/karaoke/queue', async (req, res) => {
    const body = req.body || {};
    const videoId = extractYouTubeVideoId(body.videoId || body.url || '');
    if (!videoId) {
      return res.status(400).json({ success: false, error: 'Thiếu videoId hoặc link YouTube hợp lệ.' });
    }

    let title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : '';
    if (!title) {
      try {
        const oRes = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`, {
          signal: AbortSignal.timeout(3500)
        });
        if (oRes.ok) {
          const oJson = (await oRes.json()) as any;
          if (oJson?.title) title = oJson.title;
        }
      } catch {}
    }
    if (!title) title = `Karaoke (${videoId})`;

    const singerName =
      typeof body.singerName === 'string' && body.singerName.trim()
        ? body.singerName.trim().slice(0, 36)
        : 'Khách Mời Xuân';
    const coSingerName =
      typeof body.coSingerName === 'string' && body.coSingerName.trim()
        ? body.coSingerName.trim().slice(0, 36)
        : '';
    const artist = typeof body.artist === 'string' && body.artist.trim() ? body.artist.trim().slice(0, 60) : 'YouTube Karaoke';
    const requestedBy =
      typeof body.requestedBy === 'string' && body.requestedBy.trim() ? body.requestedBy.trim().slice(0, 32) : singerName;
    const priority = Boolean(body.priority);

    const newItem: KaraokeQueueItem = {
      id: randomUUID(),
      videoId,
      title,
      artist,
      singerName,
      coSingerName: coSingerName || undefined,
      requestedBy,
      priority,
      addedAt: Date.now()
    };

    if (!roomState.currentSong) {
      startSongItem(newItem);
    } else {
      if (priority) {
        roomState.queue.unshift(newItem);
      } else {
        roomState.queue.push(newItem);
      }
      saveStore();
      broadcastState();
      if (priority) {
        emitBotMessage(
          `🧧 Lì xì ưu tiên! Bài "${title}" của ${formatSingerDisplay(singerName, coSingerName)} vừa được đẩy lên vị trí #1 hàng đợi!`,
          'hype',
          false
        );
      }
    }

    return res.json({ success: true, item: newItem, state: roomState });
  });

  // Update singer name OR reorder queued song (up / down / top)
  app.patch('/api/karaoke/queue/:id', (req, res) => {
    const id = req.params.id;
    const body = req.body || {};

    // Allow editing singer name on currently playing song too
    if (roomState.currentSong && roomState.currentSong.id === id) {
      if (typeof body.singerName === 'string' && body.singerName.trim()) {
        roomState.currentSong.singerName = body.singerName.trim().slice(0, 36);
      }
      if (typeof body.coSingerName === 'string') {
        roomState.currentSong.coSingerName = body.coSingerName.trim().slice(0, 36) || undefined;
      }
      broadcastState();
      return res.json({ success: true, state: roomState });
    }

    const idx = roomState.queue.findIndex((q) => q.id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy bài trong hàng đợi.' });
    }

    const item = roomState.queue[idx];
    if (typeof body.singerName === 'string' && body.singerName.trim()) {
      item.singerName = body.singerName.trim().slice(0, 36);
    }
    if (typeof body.coSingerName === 'string') {
      item.coSingerName = body.coSingerName.trim().slice(0, 36) || undefined;
    }

    if (body.action === 'top' && idx > 0) {
      roomState.queue.splice(idx, 1);
      item.priority = true;
      roomState.queue.unshift(item);
    } else if (body.action === 'up' && idx > 0) {
      [roomState.queue[idx - 1], roomState.queue[idx]] = [roomState.queue[idx], roomState.queue[idx - 1]];
    } else if (body.action === 'down' && idx < roomState.queue.length - 1) {
      [roomState.queue[idx + 1], roomState.queue[idx]] = [roomState.queue[idx], roomState.queue[idx + 1]];
    } else if (body.action === 'playNow') {
      roomState.queue.splice(idx, 1);
      startSongItem(item);
      return res.json({ success: true, state: roomState });
    }

    saveStore();
    broadcastState();
    return res.json({ success: true, item, state: roomState });
  });

  app.delete('/api/karaoke/queue/:id', (req, res) => {
    const id = req.params.id;
    const before = roomState.queue.length;
    roomState.queue = roomState.queue.filter((q) => q.id !== id);
    if (roomState.queue.length === before) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy bài.' });
    }
    saveStore();
    broadcastState();
    return res.json({ success: true, state: roomState });
  });

  // Playback, Scoring & Bot controls
  app.post('/api/karaoke/control', (req, res) => {
    const body = req.body || {};
    const action = body.action;

    if (action === 'play' && roomState.currentSong) {
      roomState.currentSong.status = 'playing';
      broadcast({ type: 'player_cmd', cmd: 'play' });
      broadcastState();
      return res.json({ success: true, state: roomState });
    }

    if (action === 'pause' && roomState.currentSong) {
      roomState.currentSong.status = 'paused';
      broadcast({ type: 'player_cmd', cmd: 'pause' });
      broadcastState();
      return res.json({ success: true, state: roomState });
    }

    if (action === 'replay' && roomState.currentSong) {
      const cur = roomState.currentSong;
      startSongItem({
        id: cur.id,
        videoId: cur.videoId,
        title: cur.title,
        artist: cur.artist,
        singerName: cur.singerName,
        coSingerName: cur.coSingerName,
        requestedBy: cur.requestedBy,
        priority: cur.priority,
        addedAt: Date.now()
      });
      broadcast({ type: 'player_cmd', cmd: 'replay' });
      return res.json({ success: true, state: roomState });
    }

    if (action === 'finishAndScore') {
      const score = finishCurrentSongAndScore(body.metrics);
      return res.json({ success: Boolean(score), score, state: roomState });
    }

    if (action === 'next' || action === 'closeScore') {
      const startedNext = playNextInQueue();
      return res.json({ success: true, startedNext, state: roomState });
    }

    if (action === 'setBot') {
      if (body.personality && BOT_PERSONALITIES[body.personality as BotPersonality]) {
        roomState.botConfig.personality = body.personality;
      }
      if (typeof body.voiceEnabled === 'boolean') {
        roomState.botConfig.voiceEnabled = body.voiceEnabled;
      }
      if (typeof body.autoComment === 'boolean') {
        roomState.botConfig.autoComment = body.autoComment;
      }
      saveStore();
      broadcastState();
      const prof = BOT_PERSONALITIES[roomState.botConfig.personality];
      emitBotMessage(`Xin chào cả nhà! ${prof.name} (${prof.role}) đã lên sóng phục vụ sân khấu Tết!`, 'chat', true);
      return res.json({ success: true, state: roomState });
    }

    if (action === 'botTrigger') {
      const trigger = body.trigger === 'roast' ? 'roast' : body.trigger === 'quiet' ? 'quiet' : 'praise';
      const who = roomState.currentSong
        ? formatSingerDisplay(roomState.currentSong.singerName, roomState.currentSong.coSingerName)
        : 'Cả nhà';
      const text = getLiveHypeComment(roomState.botConfig.personality, who, trigger);
      emitBotMessage(text, 'hype', true);
      return res.json({ success: true, text });
    }

    if (action === 'botChat') {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 140) : '';
      const sender = typeof body.sender === 'string' && body.sender.trim() ? body.sender.trim().slice(0, 28) : 'Khách';
      if (!text) return res.status(400).json({ success: false, error: 'Tin nhắn trống' });
      const currentSinger = roomState.currentSong
        ? formatSingerDisplay(roomState.currentSong.singerName, roomState.currentSong.coSingerName)
        : undefined;
      const reply = getBotChatReply(roomState.botConfig.personality, sender, text, currentSinger);
      emitBotMessage(reply, 'chat', true);
      return res.json({ success: true, reply });
    }

    if (action === 'luckyDraw') {
      const sender = typeof body.sender === 'string' && body.sender.trim() ? body.sender.trim().slice(0, 28) : 'Khách Xuân';
      const fortune = LUCKY_LIXI_FORTUNES[Math.floor(Math.random() * LUCKY_LIXI_FORTUNES.length)];
      const amountChoices = ['68.000đ Lộc Phát', '88.000đ Phát Tài', '99.000đ Đại Cát', '168.000đ Nhất Lộc Phát', '200.000đ Phú Quý', '1 Nụ Hôn Gió Đầu Xuân'];
      const amount = amountChoices[Math.floor(Math.random() * amountChoices.length)];
      const payload = {
        sender,
        fortune,
        amount,
        timestamp: Date.now()
      };
      broadcast({ type: 'lucky_draw', draw: payload });
      emitBotMessage(`🧧 ${sender} vừa rút được ${fortune} (Gợi ý lì xì: ${amount})`, 'lucky', true);
      return res.json({ success: true, draw: payload });
    }

    if (action === 'clearLeaderboard') {
      roomState.leaderboard = [];
      saveStore();
      broadcastState();
      return res.json({ success: true, state: roomState });
    }

    return res.status(400).json({ success: false, error: 'Unknown control action' });
  });

  // ==========================================
  // TẾT PARTY HUB APIs (Wi-Fi QR, Mode Switch, Camera Greeter, Photo Booth, Bầu Cua)
  // ==========================================

  // Get & update Host / Wi-Fi QR configuration
  app.get('/api/tet/config', async (_req, res) => {
    if (roomState.tetConfig.wifiSsid && !roomState.wifiQrDataUrl) {
      await rebuildWifiQr();
    }
    return res.json({
      success: true,
      tetConfig: roomState.tetConfig,
      wifiQrDataUrl: roomState.wifiQrDataUrl
    });
  });

  app.post('/api/tet/config', async (req, res) => {
    const body = req.body || {};
    if (typeof body.familyName === 'string') {
      roomState.tetConfig.familyName = body.familyName.trim().slice(0, 60) || 'Gia Đình Chúc Mừng Năm Mới';
    }
    if (typeof body.welcomeMessage === 'string') {
      roomState.tetConfig.welcomeMessage = body.welcomeMessage.trim().slice(0, 220) || roomState.tetConfig.welcomeMessage;
    }
    if (typeof body.wifiSsid === 'string') {
      roomState.tetConfig.wifiSsid = body.wifiSsid.trim().slice(0, 64);
    }
    if (typeof body.wifiPassword === 'string') {
      roomState.tetConfig.wifiPassword = body.wifiPassword.slice(0, 64);
    }
    if (['WPA', 'WEP', 'nopass'].includes(body.wifiEncryption)) {
      roomState.tetConfig.wifiEncryption = body.wifiEncryption;
    }
    if (typeof body.cameraGreetingEnabled === 'boolean') {
      roomState.tetConfig.cameraGreetingEnabled = body.cameraGreetingEnabled;
    }
    if (body.cameraCooldownSec !== undefined) {
      roomState.tetConfig.cameraCooldownSec = Math.min(180, Math.max(8, Number(body.cameraCooldownSec) || 25));
    }
    if (Array.isArray(body.houseGuides)) {
      roomState.tetConfig.houseGuides = body.houseGuides
        .filter((g: any) => g && typeof g.title === 'string' && g.title.trim() && typeof g.answer === 'string' && g.answer.trim())
        .slice(0, 20)
        .map((g: any, idx: number) => ({
          id: typeof g.id === 'string' && g.id.trim() ? g.id.trim().slice(0, 40) : `guide-${Date.now()}-${idx}`,
          title: g.title.trim().slice(0, 60),
          icon: typeof g.icon === 'string' && g.icon.trim() ? g.icon.trim().slice(0, 8) : '📍',
          keywords: typeof g.keywords === 'string' ? g.keywords.slice(0, 180) : '',
          answer: g.answer.trim().slice(0, 320)
        }));
    }
    await rebuildWifiQr();
    saveStore();
    broadcastState();
    return res.json({
      success: true,
      tetConfig: roomState.tetConfig,
      wifiQrDataUrl: roomState.wifiQrDataUrl,
      state: roomState
    });
  });

  // Siri Tết Voice / Text Concierge Assistant
  app.post('/api/tet/ask', (req, res) => {
    const rawQuestion = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 200) : '';
    const sender = typeof req.body?.sender === 'string' && req.body.sender.trim() ? req.body.sender.trim().slice(0, 32) : 'Quý Khách';
    if (!rawQuestion) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập hoặc nói câu hỏi.' });
    }

    const qNorm = normalizeVi(rawQuestion);
    let intent: 'wifi' | 'guide' | 'action' | 'time' | 'chat' = 'chat';
    let answer = '';
    let matchedGuide: HouseGuideItem | null = null;
    let action: string | null = null;
    let wifi: { ssid: string; password: string; encryption: string } | null = null;

    // 1. Wi-Fi Intent
    if (
      qNorm.includes('wifi') ||
      qNorm.includes('wi fi') ||
      qNorm.includes('mat khau') ||
      qNorm.includes('password') ||
      qNorm.includes('mang internet') ||
      qNorm.includes('vao mang')
    ) {
      intent = 'wifi';
      action = 'show_wifi';
      const { wifiSsid, wifiPassword, wifiEncryption } = roomState.tetConfig;
      if (wifiSsid.trim()) {
        wifi = { ssid: wifiSsid, password: wifiPassword, encryption: wifiEncryption };
        if (wifiEncryption === 'nopass') {
          answer = `Wi-Fi nhà mình tên là "${wifiSsid}" và đang mở không cần mật khẩu ạ! Quý khách cũng có thể giơ Camera quét mã QR trên Sảnh TV để tự động kết nối nhé!`;
        } else {
          answer = `Tên Wi-Fi là "${wifiSsid}", mật khẩu là "${wifiPassword || '(trống)'}" ạ! Mời quý khách giơ Camera quét mã QR ngay trên TV cho nhanh khỏi cần gõ nha!`;
        }
      } else {
        answer = 'Gia chủ chưa nhập tên Wi-Fi trong phần Cài Đặt ạ! Chủ nhà hãy bấm nút "Cài đặt Wi-Fi" trên TV hoặc trên điện thoại để tạo mã QR Wi-Fi cho cả nhà quét nhé!';
      }
    }

    // 2. Custom House Guide Intent (best-match scoring so specific phrases like "vuon ga" beat generic "vuon")
    if (!answer) {
      const guides = roomState.tetConfig.houseGuides || DEFAULT_HOUSE_GUIDES;
      let bestGuide: HouseGuideItem | null = null;
      let bestScore = 0;
      for (const guide of guides) {
        const titleNorm = normalizeVi(guide.title);
        const kws = (guide.keywords || '')
          .split(',')
          .map((k) => normalizeVi(k))
          .filter(Boolean);
        let score = 0;
        if (titleNorm.length >= 3 && qNorm.includes(titleNorm)) {
          score = Math.max(score, titleNorm.length + 10);
        }
        for (const kw of kws) {
          if (kw.length >= 2 && qNorm.includes(kw)) {
            score = Math.max(score, kw.length);
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestGuide = guide;
        }
      }
      if (bestGuide) {
        intent = 'guide';
        matchedGuide = bestGuide;
        answer = `${bestGuide.icon} ${bestGuide.title}: ${bestGuide.answer}`;
      }
    }

    // 3. Action Intents (Karaoke, Bầu Cua, Camera, Lì xì, Giờ/Ngày)
    if (!answer) {
      if (qNorm.includes('karaoke') || qNorm.includes('hat ')) {
        intent = 'action';
        action = 'mode_karaoke';
        roomState.tvMode = 'karaoke';
        answer = 'Đã mở Sân Khấu Karaoke Tết rồi ạ! Mời quý khách quét mã QR chọn bài và ghi tên ca sĩ nhé!';
        broadcastState();
      } else if (qNorm.includes('bau cua')) {
        intent = 'action';
        action = 'mode_baucua';
        roomState.tvMode = 'baucua';
        answer = 'Mở bàn Bầu Cua Tôm Cá ngay đây ạ! Cả nhà mở điện thoại đặt Lộc Xu rồi mình xóc đĩa nha!';
        broadcastState();
      } else if (qNorm.includes('chup anh') || qNorm.includes('chup hinh') || qNorm.includes('camera') || qNorm.includes('cuoi len')) {
        intent = 'action';
        action = 'mode_camera';
        roomState.tvMode = 'camera';
        answer = 'Đã bật Camera Lễ Tân & Photobooth Tết! Cả nhà đứng vào khung hình tươi cười để chụp ảnh kỷ niệm nhé!';
        broadcastState();
      } else if (qNorm.includes('rut que') || qNorm.includes('hai loc') || qNorm.includes('xem que')) {
        intent = 'action';
        action = 'lucky_draw';
        const fortune = LUCKY_LIXI_FORTUNES[Math.floor(Math.random() * LUCKY_LIXI_FORTUNES.length)];
        const amountChoices = ['68.000đ Lộc Phát', '88.000đ Phát Tài', '99.000đ Đại Cát', '168.000đ Nhất Lộc Phát', '200.000đ Phú Quý'];
        const amount = amountChoices[Math.floor(Math.random() * amountChoices.length)];
        const drawPayload = { sender, fortune, amount, timestamp: Date.now() };
        broadcast({ type: 'lucky_draw', draw: drawPayload });
        answer = `🧧 ${sender} vừa rút được quẻ: ${fortune} (Gợi ý lì xì: ${amount})`;
      } else if (qNorm.includes('may gio') || qNorm.includes('ngay may') || qNorm.includes('hom nay thu')) {
        intent = 'time';
        const now = new Date();
        const tStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
        const dStr = now.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
        answer = `Bây giờ là ${tStr}, ${dStr} ạ! Chúc ${sender} một ngày xuân thật vui vẻ và nhiều tài lộc!`;
      } else {
        intent = 'chat';
        const currentSinger = roomState.currentSong
          ? formatSingerDisplay(roomState.currentSong.singerName, roomState.currentSong.coSingerName)
          : undefined;
        answer = getBotChatReply(roomState.botConfig.personality, sender, rawQuestion, currentSinger);
      }
    }

    const payload = {
      type: 'assistant_reply',
      question: rawQuestion,
      sender,
      answer,
      intent,
      matchedGuide,
      action,
      wifi,
      speak: roomState.botConfig.voiceEnabled,
      timestamp: Date.now()
    };

    broadcast(payload);
    emitBotMessage(answer, intent === 'action' ? 'lucky' : 'chat', false);

    return res.json({
      success: true,
      question: rawQuestion,
      answer,
      intent,
      matchedGuide,
      action,
      wifi,
      state: roomState
    });
  });

  // Switch active TV screen mode (lobby | karaoke | baucua | camera)
  app.post('/api/tet/mode', (req, res) => {
    const mode = req.body?.mode as TvMode;
    if (!['lobby', 'karaoke', 'baucua', 'camera'].includes(mode)) {
      return res.status(400).json({ success: false, error: 'Chế độ TV không hợp lệ' });
    }
    roomState.tvMode = mode;
    broadcastState();
    return res.json({ success: true, tvMode: mode, state: roomState });
  });

  // Trigger Camera Arrival Greeting (with cooldown guard)
  app.post('/api/tet/greet', (req, res) => {
    const force = Boolean(req.body?.force);
    const guestName = typeof req.body?.guestName === 'string' && req.body.guestName.trim()
      ? req.body.guestName.trim().slice(0, 32)
      : '';
    const now = Date.now();
    const cooldownMs = (roomState.tetConfig.cameraCooldownSec || 25) * 1000;
    if (!force && now - lastCameraGreetingAt < cooldownMs) {
      return res.json({ success: true, skipped: true, reason: 'cooldown' });
    }
    lastCameraGreetingAt = now;

    const greetings = [
      `🧧 Chào mừng ${guestName || 'khách quý'} xông đất ${roomState.tetConfig.familyName}! Chúc năm mới An Khang Thịnh Vượng, quét mã Wi-Fi trên màn hình và làm ngay một bài Karaoke mở hàng nhé!`,
      `🏮 Ôi có khách quý ${guestName ? guestName + ' ' : ''}tới chơi Tết! Mời vào nhà uống trà, ăn mứt, quét mã QR kết nối Wi-Fi và rút quẻ lì xì đầu xuân ngay nào!`,
      `✨ Kính chào ${guestName || 'quý khách'} đến chung vui cùng ${roomState.tetConfig.familyName}! Chúc một năm mới Phát Tài Phát Lộc, tiền vào như nước — đừng quên chụp tấm ảnh Tết kỷ niệm nhé!`,
      `🎆 Xuân về rộn rã! ${roomState.tetConfig.familyName} hân hoan chào đón ${guestName || 'vị khách đặc biệt'}! Mã QR Wi-Fi và bảng chọn bài Karaoke đã sẵn sàng trên TV rồi ạ!`
    ];
    const message = greetings[Math.floor(Math.random() * greetings.length)];

    broadcast({ type: 'reaction', kind: 'firework', sender: 'Lễ Tân AI Tết', timestamp: now });
    broadcast({ type: 'reaction', kind: 'lixi', sender: 'Lễ Tân AI Tết', timestamp: now });
    broadcast({ type: 'guest_arrived', message, guestName: guestName || 'Khách Quý', timestamp: now });
    emitBotMessage(message, 'intro', true);

    return res.json({ success: true, skipped: false, message });
  });

  // Tết Photo Booth Gallery
  app.get('/api/tet/photos', (_req, res) => {
    return res.json({ success: true, photos: roomState.photos });
  });

  app.get('/api/tet/photos/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!/^tet-\d+-[a-z0-9-]+\.jpg$/i.test(safeName)) {
      return res.status(400).send('Invalid filename');
    }
    const filePath = path.join(photosDir, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).send('Not found');
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(filePath);
  });

  app.post('/api/tet/photos', (req, res) => {
    const dataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ success: false, error: 'Định dạng ảnh không hợp lệ (cần JPEG/PNG base64).' });
    }
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 4 * 1024 * 1024) {
      return res.status(413).json({ success: false, error: 'Ảnh vượt quá giới hạn 4MB.' });
    }

    const id = randomUUID().slice(0, 8);
    const filename = `tet-${Date.now()}-${id}.jpg`;
    const filePath = path.join(photosDir, filename);
    fs.writeFileSync(filePath, buf);

    const caption =
      typeof req.body?.caption === 'string' && req.body.caption.trim()
        ? req.body.caption.trim().slice(0, 80)
        : `Kỷ niệm Tết — ${roomState.tetConfig.familyName}`;
    const takenBy =
      typeof req.body?.takenBy === 'string' && req.body.takenBy.trim()
        ? req.body.takenBy.trim().slice(0, 32)
        : 'Camera TV';

    const photo: TetPhotoItem = {
      id,
      filename,
      url: `/api/tet/photos/${filename}`,
      caption,
      takenBy,
      createdAt: Date.now()
    };

    roomState.photos.unshift(photo);
    // Prune older than 30 photos
    while (roomState.photos.length > 30) {
      const removed = roomState.photos.pop();
      if (removed) {
        try {
          fs.unlinkSync(path.join(photosDir, path.basename(removed.filename)));
        } catch {}
      }
    }

    saveStore();
    broadcastState();
    broadcast({ type: 'reaction', kind: 'firework', sender: takenBy, timestamp: Date.now() });
    emitBotMessage(`📸 Tách! Tấm ảnh Tết siêu đẹp vừa được lưu vào Album Gia Đình — mọi người mở điện thoại để tải ảnh về ngay nhé!`, 'hype', true);

    return res.json({ success: true, photo, state: roomState });
  });

  app.delete('/api/tet/photos/:id', (req, res) => {
    const idx = roomState.photos.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ success: false, error: 'Không tìm thấy ảnh' });
    const [removed] = roomState.photos.splice(idx, 1);
    try {
      fs.unlinkSync(path.join(photosDir, path.basename(removed.filename)));
    } catch {}
    saveStore();
    broadcastState();
    return res.json({ success: true, state: roomState });
  });

  // Bầu Cua Tôm Cá Party Game (Virtual Lộc Xu — 100% Vui Vẻ)
  app.post('/api/tet/baucua/bet', (req, res) => {
    const face = req.body?.face as BauCuaFace;
    if (!BAU_CUA_FACES.includes(face)) {
      return res.status(400).json({ success: false, error: 'Linh vật Bầu Cua không hợp lệ' });
    }
    const playerName =
      typeof req.body?.playerName === 'string' && req.body.playerName.trim()
        ? req.body.playerName.trim().slice(0, 28)
        : 'Khách Xuân';
    const amount = Math.min(500, Math.max(10, Number(req.body?.amount) || 50));

    if (roomState.bauCua.status === 'revealed') {
      roomState.bauCua.status = 'betting';
      roomState.bauCua.bets = [];
      roomState.bauCua.lastWinners = [];
    }
    if (roomState.bauCua.scores[playerName] === undefined) {
      roomState.bauCua.scores[playerName] = 1000;
    }

    const existing = roomState.bauCua.bets.find((b) => b.playerName === playerName && b.face === face);
    if (existing) {
      existing.amount += amount;
    } else {
      roomState.bauCua.bets.push({
        id: randomUUID().slice(0, 8),
        playerName,
        face,
        amount
      });
    }

    broadcastState();
    return res.json({ success: true, bauCua: roomState.bauCua });
  });

  app.post('/api/tet/baucua/roll', (_req, res) => {
    const dice: BauCuaFace[] = [
      BAU_CUA_FACES[Math.floor(Math.random() * 6)],
      BAU_CUA_FACES[Math.floor(Math.random() * 6)],
      BAU_CUA_FACES[Math.floor(Math.random() * 6)]
    ];

    const counts: Record<BauCuaFace, number> = { bau: 0, cua: 0, tom: 0, ca: 0, ga: 0, nai: 0 };
    dice.forEach((f) => { counts[f] += 1; });

    const playerDeltas: Record<string, number> = {};
    for (const bet of roomState.bauCua.bets) {
      if (roomState.bauCua.scores[bet.playerName] === undefined) {
        roomState.bauCua.scores[bet.playerName] = 1000;
      }
      const hits = counts[bet.face];
      const delta = hits > 0 ? bet.amount * hits : -bet.amount;
      roomState.bauCua.scores[bet.playerName] = Math.max(0, roomState.bauCua.scores[bet.playerName] + delta);
      playerDeltas[bet.playerName] = (playerDeltas[bet.playerName] || 0) + delta;
    }

    const winners = Object.entries(playerDeltas)
      .map(([playerName, delta]) => ({ playerName, delta }))
      .sort((a, b) => b.delta - a.delta);

    roomState.bauCua.lastDice = dice;
    roomState.bauCua.status = 'revealed';
    roomState.bauCua.roundNumber += 1;
    roomState.bauCua.history.unshift(dice);
    if (roomState.bauCua.history.length > 10) roomState.bauCua.history.pop();
    roomState.bauCua.lastWinners = winners;

    saveStore();
    broadcastState();
    broadcast({ type: 'sfx', sound: 'drum', sender: 'Bầu Cua Tết', timestamp: Date.now() });
    broadcast({ type: 'reaction', kind: 'firework', sender: 'Bầu Cua Tết', timestamp: Date.now() });

    const diceText = dice.map((d) => BAU_CUA_LABELS[d]).join(' • ');
    const topWinner = winners.find((w) => w.delta > 0);
    const botText = topWinner
      ? `🎲 Mở bát Bầu Cua! Kết quả: ${diceText}! Chúc mừng ${topWinner.playerName} hốt đậm +${topWinner.delta} Lộc Xu đầu xuân!`
      : `🎲 Mở bát Bầu Cua! Kết quả ván này là: ${diceText}! Mời cả nhà đặt Lộc Xu cho ván tiếp theo nhé!`;
    emitBotMessage(botText, 'lucky', true);

    return res.json({ success: true, dice, winners, bauCua: roomState.bauCua });
  });

  app.post('/api/tet/baucua/reset', (req, res) => {
    roomState.bauCua.status = 'betting';
    roomState.bauCua.bets = [];
    roomState.bauCua.lastWinners = [];
    if (req.body?.clearScores) {
      roomState.bauCua.scores = {};
      roomState.bauCua.history = [];
      roomState.bauCua.roundNumber = 1;
      saveStore();
    }
    broadcastState();
    return res.json({ success: true, bauCua: roomState.bauCua });
  });

  return { karaokeWss };
}
