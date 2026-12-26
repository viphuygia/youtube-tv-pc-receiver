import React from 'react';
import type { BauCuaFace } from './TetBauCuaBoard';

const FACE_META: Record<BauCuaFace, { emoji: string; label: string }> = {
  bau: { emoji: '🍐', label: 'Bầu' },
  cua: { emoji: '🦀', label: 'Cua' },
  tom: { emoji: '🦐', label: 'Tôm' },
  ca: { emoji: '🐟', label: 'Cá' },
  ga: { emoji: '🐓', label: 'Gà' },
  nai: { emoji: '🦌', label: 'Nai' }
};

// Cube orientation showing each face toward viewer (+Z)
const FACE_ROTATION: Record<BauCuaFace, { x: number; y: number }> = {
  bau: { x: 0, y: 0 },       // front (+Z)
  cua: { x: 0, y: 180 },     // back (-Z)
  tom: { x: 0, y: -90 },     // right (+X)
  ca: { x: 0, y: 90 },       // left (-X)
  ga: { x: -90, y: 0 },      // top (+Y)
  nai: { x: 90, y: 0 }       // bottom (-Y)
};

interface Props {
  dice: BauCuaFace[];
  shaking: boolean;
}

export const Tet3DBauCuaDice: React.FC<Props> = ({ dice, shaking }) => {
  const safeDice: BauCuaFace[] = dice?.length === 3 ? dice : ['bau', 'cua', 'tom'];
  const half = 34; // 68px cube / 2

  return (
    <div className="flex items-center gap-4 px-5 py-3 rounded-2xl bg-black/50 border-2 border-[#f2c14e]/60 shadow-inner">
      <style>{`
        @keyframes tetDiceTumbleA {
          0%   { transform: rotateX(0deg) rotateY(0deg) rotateZ(0deg) translateY(0); }
          25%  { transform: rotateX(190deg) rotateY(140deg) rotateZ(70deg) translateY(-10px); }
          50%  { transform: rotateX(390deg) rotateY(320deg) rotateZ(180deg) translateY(4px); }
          75%  { transform: rotateX(560deg) rotateY(480deg) rotateZ(290deg) translateY(-8px); }
          100% { transform: rotateX(720deg) rotateY(720deg) rotateZ(360deg) translateY(0); }
        }
        @keyframes tetDiceTumbleB {
          0%   { transform: rotateX(30deg) rotateY(20deg) rotateZ(0deg) translateY(0); }
          30%  { transform: rotateX(-200deg) rotateY(220deg) rotateZ(120deg) translateY(-12px); }
          65%  { transform: rotateX(-440deg) rotateY(460deg) rotateZ(240deg) translateY(2px); }
          100% { transform: rotateX(-720deg) rotateY(720deg) rotateZ(360deg) translateY(0); }
        }
        @keyframes tetDiceTumbleC {
          0%   { transform: rotateX(10deg) rotateY(-10deg) rotateZ(0deg) translateY(0); }
          35%  { transform: rotateX(260deg) rotateY(-190deg) rotateZ(-90deg) translateY(-10px); }
          70%  { transform: rotateX(520deg) rotateY(-420deg) rotateZ(-220deg) translateY(3px); }
          100% { transform: rotateX(720deg) rotateY(-720deg) rotateZ(-360deg) translateY(0); }
        }
      `}</style>
      {safeDice.map((targetFace, idx) => {
        const rot = FACE_ROTATION[targetFace] || FACE_ROTATION.bau;
        const animName = idx === 0 ? 'tetDiceTumbleA' : idx === 1 ? 'tetDiceTumbleB' : 'tetDiceTumbleC';

        const cubeFaces: { id: BauCuaFace; transform: string }[] = [
          { id: 'bau', transform: `rotateY(0deg) translateZ(${half}px)` },
          { id: 'cua', transform: `rotateY(180deg) translateZ(${half}px)` },
          { id: 'tom', transform: `rotateY(90deg) translateZ(${half}px)` },
          { id: 'ca', transform: `rotateY(-90deg) translateZ(${half}px)` },
          { id: 'ga', transform: `rotateX(90deg) translateZ(${half}px)` },
          { id: 'nai', transform: `rotateX(-90deg) translateZ(${half}px)` }
        ];

        return (
          <div
            key={idx}
            className="w-[68px] h-[68px] shrink-0"
            style={{ perspective: '900px' }}
          >
            <div
              className="relative w-full h-full"
              style={{
                transformStyle: 'preserve-3d',
                transition: shaking ? 'none' : 'transform 0.9s cubic-bezier(0.18, 0.89, 0.32, 1.28)',
                transform: shaking ? undefined : `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`,
                animation: shaking ? `${animName} 0.72s linear infinite` : 'none'
              }}
            >
              {cubeFaces.map((cf) => {
                const meta = FACE_META[cf.id];
                return (
                  <div
                    key={cf.id}
                    className="absolute inset-0 rounded-2xl bg-gradient-to-br from-[#fffaf0] via-[#fff2d6] to-[#fde4b1] border-2 border-[#d49d28] shadow-inner flex flex-col items-center justify-center backface-hidden"
                    style={{
                      transform: cf.transform,
                      backfaceVisibility: 'hidden'
                    }}
                  >
                    <span className="text-3xl leading-none drop-shadow-sm">{meta.emoji}</span>
                    <span className="text-[10px] font-black text-[#4a0b12] mt-0.5 tracking-tight">{meta.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
