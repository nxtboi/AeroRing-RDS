import React from 'react';
import { Sliders, Users, Play, Target } from 'lucide-react';
import type { MatchSettings } from '../game/types';

interface TitleScreenProps {
  onStart: () => void;
  onStartPractice: () => void;
  onOpenWorkshop: (tab?: 'parts' | 'pid' | 'wind' | 'controls') => void;
  onOpenMultiplayer: () => void;
  matchSettings: MatchSettings;
  transmitterConnected: boolean;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStart,
  onStartPractice,
  onOpenWorkshop,
  onOpenMultiplayer,
  matchSettings,
  transmitterConnected,
}) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-10">
      {/* Top gradient scrim only where title sits for crisp legibility over sunlit stadium */}
      <div
        className="pointer-events-none fixed inset-y-0 left-0 w-full max-w-xl"
        style={{
          background:
            'linear-gradient(90deg, rgba(8, 12, 20, 0.78) 0%, rgba(8, 12, 20, 0.42) 58%, rgba(8, 12, 20, 0) 100%)',
        }}
      />

      {/* Top Left Emblem & Asymmetric Hero Lockup */}
      <div className="relative z-10 max-w-md mt-8 md:mt-16 pointer-events-auto">
        {/* Custom inline SVG AeroRing Drone Soccer emblem */}
        <svg
          viewBox="0 0 360 88"
          className="w-full max-w-[330px] h-auto mb-3"
          role="img"
          aria-label="AeroRing 4K Drone Soccer"
        >
          <g transform="translate(4,8)">
            <circle cx="36" cy="36" r="30" fill="none" stroke="#0f172a" strokeWidth="10" />
            <circle cx="36" cy="36" r="30" fill="none" stroke="#38bdf8" strokeWidth="5" />
            <circle cx="36" cy="36" r="18" fill="none" stroke="#f59e0b" strokeWidth="3.5" strokeDasharray="18 8" />
            <line x1="15" y1="15" x2="57" y2="57" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
            <line x1="57" y1="15" x2="15" y2="57" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
            <circle cx="15" cy="15" r="5" fill="#0ea5e9" stroke="#0f172a" strokeWidth="2" />
            <circle cx="57" cy="15" r="5" fill="#0ea5e9" stroke="#0f172a" strokeWidth="2" />
            <circle cx="15" cy="57" r="5" fill="#f59e0b" stroke="#0f172a" strokeWidth="2" />
            <circle cx="57" cy="57" r="5" fill="#f59e0b" stroke="#0f172a" strokeWidth="2" />
          </g>
          <text
            x="90"
            y="50"
            fill="#f8fafc"
            fontFamily="Oxanium, sans-serif"
            fontWeight="800"
            fontSize="44"
            letterSpacing="1.5"
          >
            AERORING
          </text>
          <text
            x="92"
            y="72"
            fill="#cbd5e1"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontWeight="600"
            fontSize="13.5"
            letterSpacing="3.4"
          >
            DRONE SOCCER SIMULATOR
          </text>
        </svg>

        <p className="text-sm text-slate-200/90 leading-relaxed max-w-sm mb-7 hud-stroke">
          {matchSettings.teamSize}v{matchSettings.teamSize} FIDA Class {matchSettings.droneClass}
          {matchSettings.bestOfThree ? ' · Best-of-3' : ''} ·{' '}
          {matchSettings.wind.speedMs.toFixed(1)} m/s Wind ·{' '}
          {matchSettings.difficulty === 'ace'
            ? 'Ace AI'
            : matchSettings.difficulty === 'pro'
              ? 'Pro AI'
              : 'Rookie AI'}
          {transmitterConnected ? ' · RC Linked' : ''}
        </p>

        {/* Primary Menu Actions (<= 3 clean actions) */}
        <div className="flex flex-col gap-3 w-full max-w-[260px]">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="flex items-center justify-center gap-2.5 w-full px-6 py-3.5 rounded-md bg-[#0ea5e9] hover:bg-[#38bdf8] active:bg-[#0284c7] text-[#04101a] font-display font-bold text-base tracking-wide transition-colors cursor-pointer shadow-lg"
          >
            <Play className="w-5 h-5 fill-current" aria-hidden="true" />
            <span>Play Match</span>
          </button>

          <button
            type="button"
            data-practice="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartPractice();
            }}
            className="flex items-center justify-center gap-2.5 w-full px-5 py-3 rounded-md bg-[#0b0f17]/90 hover:bg-[#172030] border border-emerald-400/35 text-emerald-200 font-semibold text-sm transition-colors cursor-pointer"
          >
            <Target className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>Practice Mode</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenWorkshop('parts');
            }}
            className="flex items-center justify-center gap-2.5 w-full px-5 py-3 rounded-md bg-[#0b0f17]/90 hover:bg-[#172030] border border-white/15 text-slate-100 font-semibold text-sm transition-colors cursor-pointer"
          >
            <Sliders className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <span>Garage, PID & RC</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMultiplayer();
            }}
            className="flex items-center justify-center gap-2.5 w-full px-5 py-3 rounded-md bg-[#0b0f17]/90 hover:bg-[#172030] border border-white/15 text-slate-100 font-semibold text-sm transition-colors cursor-pointer"
          >
            <Users className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <span>Multiplayer Lobby</span>
          </button>
        </div>
      </div>

      {/* Single Flat Borderless Control Hint in Bottom Margin */}
      <div className="relative z-10 text-xs text-slate-200/85 font-medium tracking-wide hud-stroke">
        WASD Pitch &amp; Roll · Q/E Yaw · Space Climb · F Descend · Shift Boost · C Camera · G Workshop · Esc Pause
      </div>
    </div>
  );
};
