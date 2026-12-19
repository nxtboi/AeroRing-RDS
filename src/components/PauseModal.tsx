import React from 'react';
import { Play, RotateCcw, Sliders, Home } from 'lucide-react';

interface PauseModalProps {
  isPractice?: boolean;
  onResume: () => void;
  onRestart: () => void;
  onOpenWorkshop: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  isPractice = false,
  onResume,
  onRestart,
  onOpenWorkshop,
  onTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(6, 9, 15, 0.65)' }}
      role="dialog"
      aria-label="Match Paused"
    >
      <div
        className="w-full max-w-xs rounded-lg border border-white/15 p-6 space-y-3 shadow-2xl"
        style={{ backgroundColor: 'rgba(13, 18, 28, 0.96)' }}
      >
        <h2 className="font-display text-2xl font-bold text-white text-center mb-4">
          Paused
        </h2>

        <button
          type="button"
          onClick={onResume}
          className="flex items-center justify-center gap-2 w-full py-2.5 rounded bg-sky-500 hover:bg-sky-400 text-[#04101a] font-display font-bold text-sm cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>{isPractice ? 'Resume Practice' : 'Resume Match'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenWorkshop}
          className="flex items-center justify-center gap-2 w-full py-2.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-semibold text-white cursor-pointer"
        >
          <Sliders className="w-4 h-4 text-sky-400" />
          <span>Tune PID, Parts &amp; Wind</span>
        </button>

        <button
          type="button"
          onClick={onRestart}
          className="flex items-center justify-center gap-2 w-full py-2.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-semibold text-white cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>{isPractice ? 'Restart Practice' : 'Restart Match'}</span>
        </button>

        <button
          type="button"
          onClick={onTitle}
          className="flex items-center justify-center gap-2 w-full py-2.5 rounded border border-white/10 text-sm text-slate-300 hover:bg-white/5 cursor-pointer"
        >
          <Home className="w-4 h-4" />
          <span>Return to Title</span>
        </button>
      </div>
    </div>
  );
};
