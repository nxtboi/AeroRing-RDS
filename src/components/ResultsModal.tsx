import React from 'react';
import { Play, Sliders, Home } from 'lucide-react';
import type { MatchStats } from '../game/types';

interface ResultsModalProps {
  stats: MatchStats;
  onNextSet: () => void;
  onPlayAgain: () => void;
  onOpenWorkshop: () => void;
  onTitle: () => void;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({
  stats,
  onNextSet,
  onPlayAgain,
  onOpenWorkshop,
  onTitle,
}) => {
  const seriesContinues = stats.matchWinner === null;
  const heading = seriesContinues
    ? stats.blueScore > stats.amberScore
      ? 'Blue Takes Set'
      : stats.blueScore < stats.amberScore
        ? 'Amber Takes Set'
        : 'Set Tied'
    : stats.matchWinner === 'blue'
      ? 'Blue Wins Match'
      : stats.matchWinner === 'amber'
        ? 'Amber Wins Match'
        : 'Draw';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(6, 9, 15, 0.72)' }}
      role="dialog"
      aria-label="Match Results"
    >
      <div
        className="w-full max-w-sm rounded-lg border border-white/15 p-6 space-y-5 shadow-2xl text-center"
        style={{ backgroundColor: 'rgba(13, 18, 28, 0.96)' }}
      >
        <div>
          <div className="text-xs text-slate-400 uppercase tracking-widest font-mono-num">
            {seriesContinues ? `Set ${stats.setNumber} Complete` : 'Match Complete'}
          </div>
          <h2 className="font-display text-3xl font-extrabold text-white mt-1">{heading}</h2>
          <div className="text-xs text-slate-300 mt-1.5 font-mono-num">
            Sets Won: <span className="text-sky-400 font-semibold">{stats.blueSets}</span> –{' '}
            <span className="text-amber-400 font-semibold">{stats.amberSets}</span>
          </div>
        </div>

        <div className="flex items-center justify-center gap-6 py-3 border-y border-white/10">
          <div>
            <div className="text-[11px] font-semibold text-sky-400 uppercase">Blue</div>
            <div className="font-display text-4xl font-bold text-white font-mono-num">
              {stats.blueScore}
            </div>
          </div>
          <div className="text-slate-500 font-display text-xl">-</div>
          <div>
            <div className="text-[11px] font-semibold text-amber-400 uppercase">Amber</div>
            <div className="font-display text-4xl font-bold text-white font-mono-num">
              {stats.amberScore}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Goals</div>
            <div className="font-mono-num text-lg font-bold text-white">{stats.playerGoals}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Contacts</div>
            <div className="font-mono-num text-lg font-bold text-white">{stats.playerHits}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Top Speed</div>
            <div className="font-mono-num text-lg font-bold text-sky-400">
              {Math.round(stats.maxSpeedKmh)}
            </div>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          {seriesContinues ? (
            <>
              <button
                type="button"
                data-start="true"
                onClick={onNextSet}
                className="flex items-center justify-center gap-2 w-full py-3 rounded bg-sky-500 hover:bg-sky-400 text-[#04101a] font-display font-bold text-sm cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Next Set (Set {stats.setNumber + 1})</span>
              </button>
              <button
                type="button"
                onClick={onPlayAgain}
                className="flex items-center justify-center gap-2 w-full py-2 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                <span>Restart Series</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="flex items-center justify-center gap-2 w-full py-3 rounded bg-sky-500 hover:bg-sky-400 text-[#04101a] font-display font-bold text-sm cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Play Again</span>
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenWorkshop}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-sky-400" />
              <span>Tune Drone</span>
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Title</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
