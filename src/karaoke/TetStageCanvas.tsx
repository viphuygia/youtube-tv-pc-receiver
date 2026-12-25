import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';

export interface TetCanvasHandle {
  spawnReaction: (kind: string, count?: number) => void;
  spawnFireworkBurst: (bursts?: number) => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  color: string;
  size: number;
}

interface FloatingGlyph {
  x: number;
  y: number;
  vy: number;
  driftPhase: number;
  driftSpeed: number;
  glyph: string;
  size: number;
  alpha: number;
}

const REACTION_GLYPHS: Record<string, string> = {
  lixi: '🧧',
  blossom: '🌸',
  clap: '👏',
  fire: '🔥',
  heart: '❤️',
  laugh: '😂',
  fireworks: '🎆'
};

const FIREWORK_PALETTE = ['#F3D06B', '#F59E0B', '#FB7185', '#E11D48', '#FDE68A', '#34D399'];

export const TetStageCanvas = forwardRef<TetCanvasHandle>((_, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparksRef = useRef<Spark[]>([]);
  const glyphsRef = useRef<FloatingGlyph[]>([]);

  const addBurst = (cx: number, cy: number) => {
    const color = FIREWORK_PALETTE[Math.floor(Math.random() * FIREWORK_PALETTE.length)];
    for (let i = 0; i < 34; i++) {
      const angle = (Math.PI * 2 * i) / 34 + (Math.random() - 0.5) * 0.18;
      const speed = 1.6 + Math.random() * 4.4;
      sparksRef.current.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        alpha: 1,
        decay: 0.014 + Math.random() * 0.014,
        color: Math.random() > 0.25 ? color : '#FFF7D6',
        size: 2 + Math.random() * 2.5
      });
    }
  };

  useImperativeHandle(ref, () => ({
    spawnFireworkBurst(bursts = 3) {
      const canvas = canvasRef.current;
      const w = canvas ? canvas.width : window.innerWidth;
      const h = canvas ? canvas.height : window.innerHeight;
      for (let b = 0; b < bursts; b++) {
        setTimeout(() => {
          addBurst(w * (0.18 + Math.random() * 0.64), h * (0.16 + Math.random() * 0.36));
        }, b * 220);
      }
    },
    spawnReaction(kind: string, count = 4) {
      const canvas = canvasRef.current;
      const w = canvas ? canvas.width : window.innerWidth;
      const h = canvas ? canvas.height : window.innerHeight;
      if (kind === 'fireworks') {
        addBurst(w * (0.2 + Math.random() * 0.6), h * (0.18 + Math.random() * 0.35));
      }
      const glyph = REACTION_GLYPHS[kind] || '✨';
      for (let i = 0; i < count; i++) {
        glyphsRef.current.push({
          x: w * (0.12 + Math.random() * 0.76),
          y: h * (0.78 + Math.random() * 0.16),
          vy: 1.5 + Math.random() * 1.9,
          driftPhase: Math.random() * Math.PI * 2,
          driftSpeed: 0.03 + Math.random() * 0.03,
          glyph,
          size: 28 + Math.floor(Math.random() * 16),
          alpha: 1
        });
      }
    }
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    const loop = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Render firework sparks
      const sparks = sparksRef.current;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.055; // gravity
        s.vx *= 0.985;
        s.alpha -= s.decay;
        if (s.alpha <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, s.alpha);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Render floating Tết glyphs
      const glyphs = glyphsRef.current;
      for (let i = glyphs.length - 1; i >= 0; i--) {
        const g = glyphs[i];
        g.y -= g.vy;
        g.driftPhase += g.driftSpeed;
        g.x += Math.sin(g.driftPhase) * 1.1;
        g.alpha -= 0.0065;
        if (g.alpha <= 0 || g.y < -60) {
          glyphs.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, g.alpha);
        ctx.font = `${g.size}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
        ctx.fillText(g.glyph, g.x, g.y);
      }

      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-40 pointer-events-none"
      aria-hidden="true"
    />
  );
});

TetStageCanvas.displayName = 'TetStageCanvas';
