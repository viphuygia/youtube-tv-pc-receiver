export interface MicTelemetry {
  energy: number;         // 0 - 100
  pitchHz: number;        // Hz (0 when silent)
  pitchStability: number; // 0 - 100
}

export type PartySfxType = 'drum' | 'firework' | 'applause' | 'fanfare' | 'laugh';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

// Fast autocorrelation fundamental frequency estimator (human vocal range 75Hz - 950Hz)
function detectPitch(buf: Float32Array, sampleRate: number): number {
  const size = buf.length;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    rms += buf[i] * buf[i];
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.015) return 0;

  const minLag = Math.floor(sampleRate / 950);
  const maxLag = Math.min(size - 1, Math.floor(sampleRate / 75));
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < size - lag; i += 2) {
      corr += buf[i] * buf[i + lag];
    }
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0) return 0;
  return Math.round(sampleRate / bestLag);
}

export async function startMicCapture(onTelemetry: (data: MicTelemetry) => void): Promise<() => void> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Trình duyệt không hỗ trợ micro (cần HTTPS hoặc localhost).');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  const ctx = getAudioContext();
  if (!ctx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Không khởi tạo được Web AudioContext.');
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);

  const timeBuf = new Float32Array(analyser.fftSize);
  let lastPitch = 0;
  let stopped = false;

  const timer = window.setInterval(() => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(timeBuf);

    let sumSq = 0;
    for (let i = 0; i < timeBuf.length; i++) {
      sumSq += timeBuf[i] * timeBuf[i];
    }
    const rms = Math.sqrt(sumSq / timeBuf.length);
    const energy = Math.max(0, Math.min(100, Math.round(rms * 380)));
    const pitchHz = energy >= 10 ? detectPitch(timeBuf, ctx.sampleRate) : 0;

    let pitchStability = 0;
    if (pitchHz > 0) {
      if (lastPitch > 0) {
        const diffRatio = Math.abs(pitchHz - lastPitch) / Math.max(80, lastPitch);
        pitchStability = Math.max(58, Math.min(100, Math.round(100 - diffRatio * 140)));
      } else {
        pitchStability = 82;
      }
      lastPitch = pitchHz;
    }

    onTelemetry({ energy, pitchHz, pitchStability });
  }, 220);

  return () => {
    stopped = true;
    window.clearInterval(timer);
    try { source.disconnect(); } catch {}
    stream.getTracks().forEach((t) => t.stop());
  };
}

export function playPartySfx(sound: PartySfxType) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  if (sound === 'fanfare') {
    // Festive Imperial Gold major fanfare arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.001, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.2, now + i * 0.09 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.58);
    });
    return;
  }

  if (sound === 'drum') {
    // Lion Dance Tết Drum pattern (Tùng - Tùng - Tùng - Cắc!)
    const beats = [0, 0.16, 0.32, 0.44, 0.6];
    beats.forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === beats.length - 1 ? 150 : 120, now + offset);
      osc.frequency.exponentialRampToValueAtTime(42, now + offset + 0.18);
      gain.gain.setValueAtTime(0.32, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.24);
    });
    return;
  }

  if (sound === 'firework') {
    // Rising whistle + crackle pop
    const whistle = ctx.createOscillator();
    const wGain = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(420, now);
    whistle.frequency.exponentialRampToValueAtTime(1650, now + 0.32);
    wGain.gain.setValueAtTime(0.08, now);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    whistle.connect(wGain);
    wGain.connect(ctx.destination);
    whistle.start(now);
    whistle.stop(now + 0.35);

    // Burst noise
    const bufLen = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.14));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.28, now + 0.33);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now + 0.33);
    return;
  }

  if (sound === 'applause') {
    // Warm multi-clap swell
    for (let c = 0; c < 10; c++) {
      const start = now + c * 0.075 + Math.random() * 0.025;
      const bufLen = Math.floor(ctx.sampleRate * 0.09);
      const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.025));
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1100 + Math.random() * 700;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.09);
      src.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.start(start);
    }
    return;
  }

  if (sound === 'laugh') {
    // Playful comical descending staccato
    const notes = [620, 560, 500, 440, 390];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      g.gain.setValueAtTime(0.08, now + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.075);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.08);
    });
  }
}

export function speakVietnamese(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    utter.rate = 1.05;
    utter.pitch = 1.02;
    const voices = window.speechSynthesis.getVoices();
    const viVoice = voices.find((v) => v.lang.toLowerCase().startsWith('vi'));
    if (viVoice) utter.voice = viVoice;
    window.speechSynthesis.speak(utter);
  } catch {}
}
