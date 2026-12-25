import React, { useState } from 'react';
import { Dices, RotateCcw, Trophy, Sparkles } from 'lucide-react';
import { playPartySfx } from './audioEngine';

export type BauCuaFace = 'bau' | 'cua' | 'tom' | 'ca' | 'ga' | 'nai';

export interface BauCuaBetView {
  id: string;
  playerName: string;
  face: BauCuaFace;
  amount: number;
}

export interface BauCuaStateView {
  roundNumber: number;
  status: 'betting' | 'rolling' | 'revealed';
  lastDice: BauCuaFace[];
  bets: BauCuaBetView[];
  scores: Record<string, number>;
  history: BauCuaFace[][];
  lastWinners: { playerName: string; delta: number }[];
}

const FACES: { id: BauCuaFace; emoji: string; label: string; bg: string }[] = [
  { id: 'bau', emoji: '🍐', label: 'Bầu', bg: 'from-emerald-900/80 to-emerald-950/90' },
  { id: 'cua', emoji: '🦀', label: 'Cua', bg: 'from-rose-900/80 to-rose-950/90' },
  { id: 'tom', emoji: '🦐', label: 'Tôm', bg: 'from-orange-900/80 to-orange-950/90' },
  { id: 'ca', emoji: '🐟', label: 'Cá', bg: 'from-sky-900/80 to-sky-950/90' },
  { id: 'ga', emoji: '🐓', label: 'Gà', bg: 'from-amber-900/80 to-amber-950/90' },
  { id: 'nai', emoji: '🦌', label: 'Nai', bg: 'from-purple-900/80 to-purple-950/90' }
];

const FACE_MAP = Object.fromEntries(FACES.map((f) => [f.id, f])) as Record<BauCuaFace, (typeof FACES)[number]>;

interface Props {
  bauCua: BauCuaStateView;
  onRefresh: () => void;
}

export const TetBauCuaBoard: React.FC<Props> = ({ bauCua, onRefresh }) => {
  const [shaking, setShaking] = useState(false);

  const handleRoll = async () => {
    if (shaking) return;
    setShaking(true);
    playPartySfx('drum');
    await new Promise((r) => setTimeout(r, 1100));
    await fetch('/api/tet/baucua/roll', { method: 'POST' });
    playPartySfx('fanfare');
    setShaking(false);
    onRefresh();
  };

  const handleNewRound = async () => {
    await fetch('/api/tet/baucua/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearScores: false })
    });
    onRefresh();
  };

  const handleQuickTvBet = async (face: BauCuaFace) => {
    await fetch('/api/tet/baucua/bet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName: 'Gia Chủ TV', face, amount: 100 })
    });
    onRefresh();
  };

  const sortedScores = Object.entries(bauCua.scores || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-5 p-5 overflow-hidden">
      {/* Left 8 cols: 6-Mascot Board + Dice Bowl */}
      <div className="xl:col-span-8 flex flex-col gap-4 min-h-0">
        {/* Top Dice Reveal & Controls */}
        <div className="rounded-3xl border border-[#f2c14e]/40 bg-gradient-to-r from-[#3a0a12] via-[#26070c] to-[#3a0a12] px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-xl">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#f2c14e] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Ván #{bauCua.roundNumber} • Trò Chơi Lộc Xu Vui Xuân (Không Ăn Tiền)
            </div>
            <h2 className="text-2xl font-black text-[#fff8e7] mt-0.5">🎲 Bầu Cua Tôm Cá Tết</h2>
          </div>

          {/* 3 Dice Bowl */}
          <div className={`flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-black/45 border-2 border-[#f2c14e]/60 ${shaking ? 'animate-bounce' : ''}`}>
            {(bauCua.lastDice || ['bau', 'cua', 'tom']).map((face, idx) => {
              const info = FACE_MAP[face] || FACES[0];
              return (
                <div
                  key={idx}
                  className="w-16 h-16 rounded-2xl bg-[#fff8e7] border-2 border-[#f2c14e] flex flex-col items-center justify-center shadow-lg"
                >
                  <span className="text-3xl leading-none">{shaking ? '❓' : info.emoji}</span>
                  <span className="text-[10px] font-black text-[#3b0a12] mt-0.5">
                    {shaking ? 'Xóc...' : info.label}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={shaking}
              onClick={handleRoll}
              className="px-5 py-3 rounded-2xl bg-gradient-to-r from-[#f2c14e] to-[#e09f24] text-[#24060a] font-black text-base flex items-center gap-2 hover:brightness-110 focus:outline-none focus:ring-4 focus:ring-white disabled:opacity-50"
            >
              <Dices className="w-5 h-5" />
              {shaking ? 'Đang Xóc Đĩa...' : 'Xóc & Mở Bát!'}
            </button>
            <button
              type="button"
              onClick={handleNewRound}
              className="p-3 rounded-2xl bg-white/10 hover:bg-white/20 text-[#fff8e7]"
              title="Ván mới"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 6-Mascot Interactive Grid */}
        <div className="flex-1 min-h-0 grid grid-cols-3 gap-4">
          {FACES.map((f) => {
            const betsHere = (bauCua.bets || []).filter((b) => b.face === f.id);
            const totalHere = betsHere.reduce((acc, b) => acc + b.amount, 0);
            const hitCount =
              bauCua.status === 'revealed'
                ? (bauCua.lastDice || []).filter((d) => d === f.id).length
                : 0;

            return (
              <button
                key={f.id}
                type="button"
                onClick={() => handleQuickTvBet(f.id)}
                className={`relative rounded-3xl p-4 bg-gradient-to-br ${f.bg} border-2 transition-all flex flex-col items-center justify-between text-center focus:outline-none focus:ring-4 focus:ring-[#f2c14e] ${
                  hitCount > 0
                    ? 'border-[#f2c14e] shadow-[0_0_35px_rgba(242,193,78,0.45)] scale-[1.02]'
                    : 'border-[#f2c14e]/30 hover:border-[#f2c14e]/75'
                }`}
              >
                {hitCount > 0 && (
                  <div className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-[#f2c14e] text-[#24060a] text-xs font-black">
                    x{hitCount} TRÚNG!
                  </div>
                )}
                <div className="text-6xl xl:text-7xl drop-shadow-md mt-1">{f.emoji}</div>
                <div className="text-xl font-black text-[#fff8e7]">{f.label}</div>

                <div className="w-full mt-2 pt-2 border-t border-white/15">
                  {betsHere.length === 0 ? (
                    <div className="text-[11px] text-white/50">Bấm hoặc đặt trên điện thoại (+100 Xu)</div>
                  ) : (
                    <div className="space-y-1">
                      <div className="text-xs font-black text-[#f2c14e]">Tổng: {totalHere} Lộc Xu</div>
                      <div className="flex flex-wrap justify-center gap-1 max-h-12 overflow-hidden">
                        {betsHere.map((b) => (
                          <span
                            key={b.id}
                            className="px-2 py-0.5 rounded-full bg-black/45 text-[10px] font-bold text-[#fff8e7]"
                          >
                            {b.playerName}: {b.amount}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right 4 cols: Winners + Lộc Xu Leaderboard + History */}
      <div className="xl:col-span-4 rounded-3xl border border-[#f2c14e]/30 bg-[#1c060a]/95 p-4 flex flex-col gap-4 min-h-0">
        {bauCua.lastWinners?.length > 0 && (
          <div className="rounded-2xl bg-[#f2c14e]/15 border border-[#f2c14e]/45 p-3.5">
            <div className="text-xs font-black uppercase text-[#f2c14e] mb-2">🎉 Kết Quả Ván Vừa Rồi</div>
            <div className="space-y-1.5">
              {bauCua.lastWinners.slice(0, 5).map((w) => (
                <div key={w.playerName} className="flex items-center justify-between text-sm">
                  <span className="font-bold text-[#fff8e7]">{w.playerName}</span>
                  <span className={`font-mono font-black ${w.delta >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {w.delta >= 0 ? `+${w.delta}` : w.delta} Xu
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex items-center gap-2 mb-2.5">
            <Trophy className="w-5 h-5 text-[#f2c14e]" />
            <h3 className="text-base font-black text-[#fff8e7]">Bảng Đại Gia Lộc Xu</h3>
          </div>
          {sortedScores.length === 0 ? (
            <div className="text-xs text-[#f7e1b5]/65 py-6 text-center">
              Mở điện thoại vào mục 🎲 Bầu Cua để đặt Lộc Xu miễn phí (mỗi người được tặng 1.000 Lộc Xu đầu xuân!).
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto pr-1">
              {sortedScores.map(([name, score], idx) => (
                <div
                  key={name}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#f2c14e]/20 text-[#f2c14e] font-black text-xs flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="font-bold text-sm text-[#fff8e7]">{name}</span>
                  </div>
                  <span className="font-mono font-black text-sm text-[#f2c14e] tabular-nums">{score} Xu</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent History */}
        {bauCua.history?.length > 0 && (
          <div className="pt-3 border-t border-white/10">
            <div className="text-[11px] font-bold uppercase text-[#f7e1b5]/65 mb-2">Lịch Sử Mở Bát</div>
            <div className="flex flex-wrap gap-1.5">
              {bauCua.history.slice(0, 6).map((row, idx) => (
                <div
                  key={idx}
                  className="px-2.5 py-1 rounded-lg bg-black/40 border border-white/10 text-sm tracking-widest"
                >
                  {row.map((f) => FACE_MAP[f]?.emoji || '🎲').join('')}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
