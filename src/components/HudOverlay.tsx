import React from 'react';
import {
  Camera,
  Pause,
  RotateCcw,
  Sliders,
  Volume2,
  VolumeX,
  Wind,
  Radio,
} from 'lucide-react';
import type { PracticeDrill, TelemetrySnapshot } from '../game/types';

interface HudOverlayProps {
  telemetry: TelemetrySnapshot;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onReset: () => void;
  onOpenWorkshop: (tab?: 'parts' | 'pid' | 'wind' | 'controls') => void;
  onSetPracticeDrill: (drill: PracticeDrill) => void;
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  telemetry,
  onCycleCamera,
  onToggleMute,
  onPause,
  onReset,
  onOpenWorkshop,
  onSetPracticeDrill,
}) => {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      {/* Top Row: Compact Scoreboard + Wind Indicator + Utility Icons */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Live Wind Vector */}
        <div
          className="pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-md border border-white/12 cursor-pointer hover:border-white/25 transition-colors"
          style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
          onClick={() => onOpenWorkshop('wind')}
          role="button"
          tabIndex={0}
          aria-label="Adjust wind speed and match settings"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onOpenWorkshop('wind');
          }}
        >
          <div className="relative w-7 h-7 rounded-full border border-white/20 flex items-center justify-center shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4 text-sky-400"
              style={{ transform: `rotate(${telemetry.windDirDeg}deg)` }}
            >
              <path d="M12 2L16 14L12 11L8 14L12 2Z" fill="currentColor" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1 text-[10px] text-slate-400 uppercase tracking-wider">
              <Wind className="w-3 h-3" aria-hidden="true" />
              <span>Wind</span>
            </div>
            <div className="font-mono-num text-sm font-semibold text-slate-100">
              {telemetry.windGustMs.toFixed(1)} m/s
            </div>
          </div>
        </div>

        {/* Top-Center Broadcast Scoreboard OR Endless Practice Console */}
        <div className="flex flex-col items-center gap-1.5">
          {telemetry.isPractice ? (
            <>
              <div
                className="flex items-stretch rounded-md overflow-hidden border border-emerald-400/25 shadow-lg"
                style={{ backgroundColor: 'rgba(11, 15, 23, 0.9)' }}
                data-testid="practice-scoreboard"
              >
                <div className="flex items-center gap-2.5 px-4 py-1.5 bg-emerald-500/15 border-r border-white/10">
                  <span className="text-[11px] font-semibold tracking-wider text-emerald-300 leading-none">
                    GOALS
                  </span>
                  <span
                    className="font-display text-2xl font-bold text-white font-mono-num"
                    data-testid="practice-goals"
                  >
                    {telemetry.practiceGoals}
                  </span>
                </div>
                <div className="flex flex-col items-center justify-center px-4 py-1 min-w-[106px]">
                  <span
                    className="font-mono-num text-base font-bold text-slate-100 leading-none"
                    data-testid="practice-clock"
                  >
                    {formatClock(telemetry.practiceElapsedSec)}
                  </span>
                  <span
                    className="text-[10px] text-emerald-300/85 uppercase tracking-wider mt-0.5 font-mono-num"
                    data-testid="match-mode-label"
                  >
                    {`PRACTICE · ${telemetry.droneClass}`}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 px-4 py-1.5 border-l border-white/10">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-400 leading-none">
                    BEST
                  </span>
                  <span className="font-display text-xl font-bold text-sky-300 font-mono-num">
                    {telemetry.practiceBestSplitSec !== null
                      ? `${telemetry.practiceBestSplitSec.toFixed(1)}s`
                      : '--'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 pointer-events-auto">
                <div
                  className="flex items-center rounded border border-white/15 overflow-hidden"
                  style={{ backgroundColor: 'rgba(11, 15, 23, 0.88)' }}
                  role="group"
                  aria-label="Practice drill opponent mode"
                >
                  {(
                    [
                      { id: 'solo', label: 'Solo' },
                      { id: 'keeper', label: 'vs Keeper' },
                      { id: 'defense', label: 'vs Defense' },
                    ] as const
                  ).map((opt) => {
                    const active = telemetry.practiceDrill === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        tabIndex={-1}
                        data-testid={`drill-${opt.id}`}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSetPracticeDrill(opt.id);
                        }}
                        className={`px-2.5 py-1 text-[11px] font-semibold tracking-wide transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40'
                            : 'text-slate-300 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  data-testid="striker-status"
                  className={`px-2.5 py-1 rounded border text-[11px] font-semibold tracking-wider uppercase font-mono-num ${
                    telemetry.strikerNeedsReset
                      ? 'border-amber-400/70 text-amber-300'
                      : 'border-sky-400/35 text-sky-200'
                  }`}
                  style={{ backgroundColor: 'rgba(11, 15, 23, 0.88)' }}
                >
                  {telemetry.strikerNeedsReset
                    ? `Half-Line · ${telemetry.goalDistM.toFixed(1)}m`
                    : `Ring · ${telemetry.goalDistM.toFixed(1)}m`}
                </div>
              </div>
            </>
          ) : (
            <>
              <div
                className="flex items-stretch rounded-md overflow-hidden border border-white/15 shadow-lg"
                style={{ backgroundColor: 'rgba(11, 15, 23, 0.9)' }}
              >
                <div className="flex items-center gap-2.5 px-4 py-1.5 bg-[#0ea5e9]/20 border-r border-white/10">
                  <div className="flex flex-col items-end gap-0.5">
                    <span className="text-[11px] font-semibold tracking-wider text-sky-300 leading-none">
                      BLUE
                    </span>
                    {telemetry.bestOfThree && (
                      <div className="flex items-center gap-1" aria-label={`Blue sets won: ${telemetry.blueSets}`}>
                        {[0, 1].map((idx) => (
                          <span
                            key={idx}
                            className={`w-2 h-1 rounded-xs ${
                              idx < telemetry.blueSets ? 'bg-sky-400' : 'bg-white/20'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  <span
                    className="font-display text-2xl font-bold text-white font-mono-num"
                    data-testid="score-blue"
                  >
                    {telemetry.blueScore}
                  </span>
                </div>
                <div className="flex flex-col items-center justify-center px-4 py-1 min-w-[88px]">
                  <span
                    className="font-mono-num text-base font-bold text-slate-100 leading-none"
                    data-testid="match-clock"
                  >
                    {formatClock(telemetry.timeRemainingSec)}
                  </span>
                  <span
                    className="text-[10px] text-slate-400 uppercase tracking-wider mt-0.5 font-mono-num"
                    data-testid="match-mode-label"
                  >
                    {`FIDA ${telemetry.droneClass}${telemetry.bestOfThree ? ` · S${telemetry.setNumber}` : ''}`}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 px-4 py-1.5 bg-[#f59e0b]/20 border-l border-white/10">
                  <span
                    className="font-display text-2xl font-bold text-white font-mono-num"
                    data-testid="score-amber"
                  >
                    {telemetry.amberScore}
                  </span>
                  <div className="flex flex-col items-start gap-0.5">
                    <span className="text-[11px] font-semibold tracking-wider text-amber-300 leading-none">
                      AMBER
                    </span>
                    {telemetry.bestOfThree && (
                      <div className="flex items-center gap-1" aria-label={`Amber sets won: ${telemetry.amberSets}`}>
                        {[0, 1].map((idx) => (
                          <span
                            key={idx}
                            className={`w-2 h-1 rounded-xs ${
                              idx < telemetry.amberSets ? 'bg-amber-400' : 'bg-white/20'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {telemetry.matchMode === 'striker' && (
                <div
                  data-testid="striker-status"
                  className={`px-3 py-1 rounded border text-[11px] font-semibold tracking-wider uppercase font-mono-num ${
                    telemetry.strikerNeedsReset
                      ? 'border-amber-400/70 text-amber-300'
                      : 'border-sky-400/35 text-sky-200'
                  }`}
                  style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
                >
                  {telemetry.strikerNeedsReset
                    ? `Return to Half-Line · ${telemetry.goalDistM.toFixed(1)}m`
                    : `Striker Armed · ${telemetry.goalDistM.toFixed(1)}m`}
                </div>
              )}
            </>
          )}
        </div>

        {/* Top-Right Compact Utility Icon Buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            title="Garage & PID Tuning (G)"
            aria-label="Open garage and PID tuning"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenWorkshop('pid');
            }}
            className="w-9 h-9 rounded-md border border-white/15 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
          >
            <Sliders className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Switch Camera (C)"
            aria-label={`Switch camera, current mode ${telemetry.cameraMode}`}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            className="w-9 h-9 rounded-md border border-white/15 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Reset Kickoff (R)"
            aria-label="Reset kickoff positions"
            onClick={(e) => {
              e.currentTarget.blur();
              onReset();
            }}
            className="w-9 h-9 rounded-md border border-white/15 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Mute Audio (M)"
            aria-label={telemetry.muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-9 h-9 rounded-md border border-white/15 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
          >
            {telemetry.muted ? (
              <VolumeX className="w-4 h-4 text-rose-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Pause (Esc)"
            aria-label="Pause match"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-9 h-9 rounded-md border border-white/15 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
          >
            <Pause className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Subtle FPV Center Crosshair Reticle (only in nose FPV mode) */}
      {telemetry.cameraMode === 'fpv' && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          <svg viewBox="0 0 64 64" className="w-16 h-16 opacity-75">
            <line x1="8" y1="32" x2="22" y2="32" stroke="#e2e8f0" strokeWidth="1.5" />
            <line x1="42" y1="32" x2="56" y2="32" stroke="#e2e8f0" strokeWidth="1.5" />
            <circle cx="32" cy="32" r="2.2" fill="#38bdf8" />
          </svg>
        </div>
      )}

      {/* Center Countdown / Goal Celebration Banner */}
      {telemetry.countdownSec > 0 && !telemetry.goalBanner && (
        <div className="self-center flex flex-col items-center">
          <span className="font-display text-7xl font-extrabold text-white hud-stroke font-mono-num">
            {telemetry.countdownSec}
          </span>
        </div>
      )}

      {telemetry.goalBanner && (
        <div
          className="self-center px-8 py-4 rounded-md border border-white/20 text-center shadow-2xl"
          style={{ backgroundColor: 'rgba(11, 15, 23, 0.92)' }}
        >
          <div
            className={`font-display text-4xl font-extrabold tracking-wider ${
              telemetry.isPractice
                ? 'text-emerald-400'
                : telemetry.goalBanner.team === 'blue'
                  ? 'text-sky-400'
                  : 'text-amber-400'
            }`}
          >
            {telemetry.isPractice
              ? 'GOAL SCORED'
              : telemetry.goalBanner.team === 'blue'
                ? 'BLUE SCORES'
                : 'AMBER SCORES'}
          </div>
          <div className="text-xs text-slate-300 mt-1 tracking-wide">
            {telemetry.goalBanner.modeLabel} · {telemetry.goalBanner.scorer}
          </div>
        </div>
      )}

      {/* Bottom Row: Compact Flight Telemetry & RC Stick Monitor */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left Speed / Altitude / Throttle / Battery */}
        <div
          className="flex items-end gap-5 px-4 py-2.5 rounded-md border border-white/12"
          style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
        >
          <div>
            <div className="text-[10px] text-slate-400 uppercase tracking-wider">Speed</div>
            <div className="flex items-baseline gap-1">
              <span className="font-display text-3xl font-bold text-white font-mono-num leading-none">
                {Math.round(telemetry.speedKmh)}
              </span>
              <span className="text-[11px] text-slate-400">km/h</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase tracking-wider">Alt</div>
            <div className="font-mono-num text-lg font-semibold text-slate-100 leading-none">
              {telemetry.altitudeM.toFixed(1)}m
            </div>
          </div>
          <div className="w-24 space-y-1.5">
            <div className="flex justify-between text-[10px] text-slate-400 font-mono-num">
              <span>THR</span>
              <span>{telemetry.throttlePct}%</span>
            </div>
            <div className="h-1.5 rounded bg-white/10 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-[width] duration-75"
                style={{ width: `${Math.min(100, telemetry.throttlePct)}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] text-slate-400 font-mono-num">
              <span>BOOST</span>
              <span>{telemetry.boostPct}%</span>
            </div>
            <div className="h-1.5 rounded bg-white/10 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-[width] duration-75"
                style={{ width: `${Math.min(100, telemetry.boostPct)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Bottom-Right Flight Mode & Optional Live RC Transmitter Sticks */}
        <div
          className="flex items-center gap-3 px-3.5 py-2 rounded-md border border-white/12"
          style={{ backgroundColor: 'rgba(11, 15, 23, 0.86)' }}
        >
          <div className="text-right leading-tight">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider">
              {telemetry.flightMode.toUpperCase()} · {telemetry.cameraMode.toUpperCase()}
            </div>
            <div className="text-xs font-semibold text-slate-200 flex items-center justify-end gap-1.5 mt-0.5">
              {telemetry.transmitterConnected ? (
                <>
                  <Radio className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>{telemetry.armed ? 'RC Armed' : 'RC Disarmed'}</span>
                </>
              ) : (
                <span>{telemetry.isPractice ? '∞ LiPo' : `${telemetry.batteryPct}% LiPo`}</span>
              )}
            </div>
          </div>

          {telemetry.transmitterConnected && (
            <div className="flex items-center gap-1.5">
              {[telemetry.stickLeft, telemetry.stickRight].map((st, idx) => (
                <div
                  key={idx}
                  className="relative w-10 h-10 rounded border border-white/20 bg-black/40"
                >
                  <div
                    className="absolute w-2.5 h-2.5 rounded-full bg-sky-400 -translate-x-1/2 -translate-y-1/2"
                    style={{
                      left: `${50 + st.x * 40}%`,
                      top: `${50 - st.y * 40}%`,
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
