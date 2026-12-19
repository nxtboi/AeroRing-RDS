import React, { useMemo, useState } from 'react';
import {
  Cpu,
  Gamepad2,
  Radio,
  RotateCcw,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import {
  BATTERY_PARTS,
  deriveDroneSpecs,
  FRAME_PARTS,
  LIVERY_OPTIONS,
  MOTOR_PARTS,
  PROP_PARTS,
} from '../game/parts';
import {
  DEFAULT_PID_CONFIG,
  evaluateRateCurve,
  simulatePIDStepResponse,
} from '../game/physics';
import { applyTransmitterPreset, isWebSerialSupported } from '../game/transmitter';
import type {
  AIDifficulty,
  ControlConfig,
  DroneLoadout,
  FlightMode,
  MatchSettings,
  PIDRatesConfig,
  TransmitterLiveState,
} from '../game/types';

export type WorkshopTab = 'parts' | 'pid' | 'wind' | 'controls';

interface WorkshopModalProps {
  initialTab: WorkshopTab;
  loadout: DroneLoadout;
  pid: PIDRatesConfig;
  controls: ControlConfig;
  match: MatchSettings;
  transmitter: TransmitterLiveState;
  onChangeLoadout: (next: DroneLoadout) => void;
  onChangePID: (next: PIDRatesConfig) => void;
  onChangeControls: (next: ControlConfig) => void;
  onChangeMatch: (next: MatchSettings) => void;
  onClose: () => void;
}

export const WorkshopModal: React.FC<WorkshopModalProps> = ({
  initialTab,
  loadout,
  pid,
  controls,
  match,
  transmitter,
  onChangeLoadout,
  onChangePID,
  onChangeControls,
  onChangeMatch,
  onClose,
}) => {
  const [tab, setTab] = useState<WorkshopTab>(initialTab);
  const [selectedAxis, setSelectedAxis] = useState<'roll' | 'pitch' | 'yaw'>('roll');
  const [calMessage, setCalMessage] = useState<string>('');

  const specs = useMemo(() => deriveDroneSpecs(loadout), [loadout]);

  // Live SVG step response curve computed from actual PID physics math
  const stepPoints = useMemo(() => {
    const g = pid[selectedAxis];
    const pts = simulatePIDStepResponse(g.p, g.i, g.d, pid.dTermFilter);
    return pts
      .map((pt) => {
        const x = 16 + (pt.t / 0.6) * 288;
        const y = 114 - Math.min(1.6, Math.max(-0.2, pt.v)) * 62;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [pid, selectedAxis]);

  // Live SVG Betaflight RC rate curve
  const ratePoints = useMemo(() => {
    const arr: string[] = [];
    for (let i = -20; i <= 20; i++) {
      const stick = i / 20;
      const degSec = (evaluateRateCurve(stick, pid.rcRate, pid.superRate, pid.expo) * 180) / Math.PI;
      const x = 16 + ((stick + 1) / 2) * 288;
      const y = 66 - (degSec / 1200) * 54;
      arr.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return arr.join(' ');
  }, [pid.rcRate, pid.superRate, pid.expo]);

  const maxDegPerSec = Math.round(
    (evaluateRateCurve(1.0, pid.rcRate, pid.superRate, pid.expo) * 180) / Math.PI,
  );

  const calibrateNeutral = () => {
    if (!transmitter.connected) {
      setCalMessage('Connect a USB/Bluetooth transmitter first.');
      return;
    }
    const nextCal: ControlConfig['calibration'] = {};
    transmitter.axes.forEach((v, idx) => {
      nextCal[idx] = { min: -1, center: v, max: 1 };
    });
    onChangeControls({ ...controls, calibration: nextCal });
    setCalMessage(`Centered ${transmitter.axes.length} channels from live stick positions.`);
  };

  const tabs: Array<{ id: WorkshopTab; label: string; icon: React.ReactNode }> = [
    { id: 'parts', label: 'Drone Parts', icon: <Wrench className="w-4 h-4" /> },
    { id: 'pid', label: 'PID & Rates', icon: <Cpu className="w-4 h-4" /> },
    { id: 'wind', label: 'Wind & Match', icon: <Wind className="w-4 h-4" /> },
    { id: 'controls', label: 'Controls & RC', icon: <Radio className="w-4 h-4" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-40 pointer-events-none flex justify-end p-3 md:p-5"
      role="dialog"
      aria-label="Drone Workshop, PID Tuning and Transmitter Setup"
    >
      {/* Side Workshop Drawer so the live 3D drone stays visible spinning on the left! */}
      <div
        className="pointer-events-auto w-full max-w-[540px] h-full rounded-lg border border-white/15 flex flex-col overflow-hidden shadow-2xl"
        style={{ backgroundColor: 'rgba(11, 15, 23, 0.94)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wide text-white">
              Drone Workshop &amp; Tuning
            </h2>
            <p className="text-xs text-slate-400">
              Changes apply live to your drone and save automatically
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workshop"
            className="w-8 h-8 rounded-md border border-white/15 flex items-center justify-center text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="flex items-center gap-1 px-4 py-2.5 border-b border-white/10 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-sky-500 text-[#04101a]'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto aero-scroll p-4 space-y-3.5">
          {/* ---------------- PARTS TAB ---------------- */}
          {tab === 'parts' && (
            <>
              {/* Derived Performance Readout */}
              <div className="grid grid-cols-4 gap-3 pb-3 border-b border-white/10">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Mass</div>
                  <div className="font-mono-num text-sm font-semibold text-white">
                    {Math.round(specs.totalMassKg * 1000)}g
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">TWR</div>
                  <div className="font-mono-num text-sm font-semibold text-sky-400">
                    {specs.twr.toFixed(2)}:1
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Top Speed</div>
                  <div className="font-mono-num text-sm font-semibold text-white">
                    {Math.round(specs.maxSpeedMs * 3.6)} km/h
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Agility</div>
                  <div className="font-mono-num text-sm font-semibold text-amber-400">
                    {Math.round(specs.angularAccelMult * 100)}
                  </div>
                </div>
              </div>

              {/* Frame Cage */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Roll-Cage Frame
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {FRAME_PARTS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onChangeLoadout({ ...loadout, frameId: f.id })}
                      className={`text-left p-3 rounded border transition-colors cursor-pointer ${
                        loadout.frameId === f.id
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{f.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{f.subtitle}</div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Motors */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Brushless Motors
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {MOTOR_PARTS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeLoadout({ ...loadout, motorId: m.id })}
                      className={`text-left p-3 rounded border transition-colors cursor-pointer ${
                        loadout.motorId === m.id
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">{m.name}</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: `#${m.bellColor.toString(16).padStart(6, '0')}` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
                        Thrust ×{m.thrustFactor.toFixed(2)} · Eff ×{m.efficiency.toFixed(2)}
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Propellers */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Propellers
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {PROP_PARTS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onChangeLoadout({ ...loadout, propId: p.id })}
                      className={`text-left p-3 rounded border transition-colors cursor-pointer ${
                        loadout.propId === p.id
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{p.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
                        {p.blades}-blade · Agility ×{p.agilityMult.toFixed(2)}
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Battery */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  LiPo Battery Pack
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {BATTERY_PARTS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onChangeLoadout({ ...loadout, batteryId: b.id })}
                      className={`text-left p-2.5 rounded border transition-colors cursor-pointer ${
                        loadout.batteryId === b.id
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{b.cells}S Pack</div>
                      <div className="text-[11px] text-slate-400 font-mono-num">
                        {b.capacityMah}mAh · {Math.round(b.massKg * 1000)}g
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* LED Striker Livery */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Striker LED Livery
                </h3>
                <div className="flex flex-wrap gap-2">
                  {LIVERY_OPTIONS.map((liv) => (
                    <button
                      key={liv.id}
                      type="button"
                      onClick={() => onChangeLoadout({ ...loadout, liveryId: liv.id })}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                        loadout.liveryId === liv.id
                          ? 'border-white bg-white/15 text-white'
                          : 'border-white/10 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: liv.primary }}
                      />
                      <span>{liv.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* ---------------- PID & RATES TAB ---------------- */}
          {tab === 'pid' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Flight Mode
                  </div>
                  <div className="flex gap-1.5 mt-1.5">
                    {(['angle', 'horizon', 'acro'] as FlightMode[]).map((fm) => (
                      <button
                        key={fm}
                        type="button"
                        onClick={() => onChangePID({ ...pid, flightMode: fm })}
                        className={`px-3 py-1.5 rounded text-xs font-semibold capitalize cursor-pointer ${
                          pid.flightMode === fm
                            ? 'bg-sky-500 text-[#04101a]'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {fm}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onChangePID(structuredClone(DEFAULT_PID_CONFIG))}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              {/* Axis Selector + Live Step Response SVG */}
              <div className="rounded-md border border-white/10 bg-black/30 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    Step Response Preview ({selectedAxis.toUpperCase()})
                  </span>
                  <div className="flex gap-1">
                    {(['roll', 'pitch', 'yaw'] as const).map((ax) => (
                      <button
                        key={ax}
                        type="button"
                        onClick={() => setSelectedAxis(ax)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase cursor-pointer ${
                          selectedAxis === ax
                            ? 'bg-amber-400 text-[#120d04]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {ax}
                      </button>
                    ))}
                  </div>
                </div>
                <svg viewBox="0 0 320 124" className="w-full h-28 bg-[#070a10] rounded border border-white/5">
                  <line x1="16" y1="52" x2="304" y2="52" stroke="rgba(255,255,255,0.2)" strokeDasharray="4 4" />
                  <line x1="16" y1="114" x2="304" y2="114" stroke="rgba(255,255,255,0.12)" />
                  <text x="18" y="47" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">1.0 Setpoint</text>
                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    points={stepPoints}
                  />
                </svg>
              </div>

              {/* P / I / D Sliders for active axis */}
              <div className="space-y-3.5">
                {(['p', 'i', 'd'] as const).map((gain) => {
                  const max = gain === 'd' ? 80 : 120;
                  const val = pid[selectedAxis][gain];
                  const label =
                    gain === 'p'
                      ? 'Proportional (P) — Snap & Authority'
                      : gain === 'i'
                        ? 'Integral (I) — Drift Hold & Wind Lock'
                        : 'Derivative (D) — Overshoot Damping';
                  return (
                    <label key={gain} className="block space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">{label}</span>
                        <span className="font-mono-num font-semibold text-sky-400">{val}</span>
                      </div>
                      <input
                        type="range"
                        className="aero-slider"
                        min={5}
                        max={max}
                        step={1}
                        value={val}
                        onChange={(e) =>
                          onChangePID({
                            ...pid,
                            [selectedAxis]: {
                              ...pid[selectedAxis],
                              [gain]: Number(e.target.value),
                            },
                          })
                        }
                      />
                    </label>
                  );
                })}
              </div>

              {/* RC Rate Curve Preview + Sliders */}
              <div className="pt-3 border-t border-white/10 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">RC Rate Curve</span>
                  <span className="font-mono-num text-amber-400">Max {maxDegPerSec}°/s</span>
                </div>
                <svg viewBox="0 0 320 128" className="w-full h-24 bg-[#070a10] rounded border border-white/5">
                  <line x1="16" y1="66" x2="304" y2="66" stroke="rgba(255,255,255,0.12)" />
                  <line x1="160" y1="10" x2="160" y2="120" stroke="rgba(255,255,255,0.12)" />
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.2"
                    points={ratePoints}
                  />
                </svg>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">RC Rate</span>
                    <span className="font-mono-num text-white">{pid.rcRate.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider aero-slider-amber"
                    min={0.5}
                    max={2.2}
                    step={0.05}
                    value={pid.rcRate}
                    onChange={(e) => onChangePID({ ...pid, rcRate: Number(e.target.value) })}
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Super Rate</span>
                    <span className="font-mono-num text-white">{pid.superRate.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider aero-slider-amber"
                    min={0}
                    max={0.85}
                    step={0.02}
                    value={pid.superRate}
                    onChange={(e) => onChangePID({ ...pid, superRate: Number(e.target.value) })}
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Stick Expo</span>
                    <span className="font-mono-num text-white">{pid.expo.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider aero-slider-amber"
                    min={0}
                    max={0.6}
                    step={0.02}
                    value={pid.expo}
                    onChange={(e) => onChangePID({ ...pid, expo: Number(e.target.value) })}
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">D-Term Low-Pass Filter</span>
                    <span className="font-mono-num text-white">{pid.dTermFilter.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider"
                    min={0.1}
                    max={0.95}
                    step={0.05}
                    value={pid.dTermFilter}
                    onChange={(e) => onChangePID({ ...pid, dTermFilter: Number(e.target.value) })}
                  />
                </label>
              </div>
            </>
          )}

          {/* ---------------- WIND & MATCH TAB ---------------- */}
          {tab === 'wind' && (
            <>
              <section className="space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Arena Wind Conditions
                </h3>

                <label className="block space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Base Wind Speed</span>
                    <span className="font-mono-num font-semibold text-sky-400">
                      {match.wind.speedMs.toFixed(1)} m/s ({Math.round(match.wind.speedMs * 3.6)} km/h)
                    </span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider"
                    min={0}
                    max={25}
                    step={0.5}
                    value={match.wind.speedMs}
                    onChange={(e) =>
                      onChangeMatch({
                        ...match,
                        wind: { ...match.wind, speedMs: Number(e.target.value) },
                      })
                    }
                  />
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>Calm Indoor</span>
                    <span>Crosswind</span>
                    <span>Storm Force</span>
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Wind Direction</span>
                    <span className="font-mono-num font-semibold text-white">
                      {Math.round(match.wind.directionDeg)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider"
                    min={0}
                    max={359}
                    step={5}
                    value={match.wind.directionDeg}
                    onChange={(e) =>
                      onChangeMatch({
                        ...match,
                        wind: { ...match.wind, directionDeg: Number(e.target.value) },
                      })
                    }
                  />
                </label>

                <div className="flex items-center justify-between py-2 border-y border-white/10">
                  <div>
                    <div className="text-xs font-semibold text-slate-200">Dynamic Gusts &amp; Eddies</div>
                    <div className="text-[11px] text-slate-400">Turbulent crosswind bursts across the pitch</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={match.wind.gustEnabled}
                    onChange={(e) =>
                      onChangeMatch({
                        ...match,
                        wind: { ...match.wind, gustEnabled: e.target.checked },
                      })
                    }
                    className="w-4 h-4 accent-sky-400 cursor-pointer"
                  />
                </div>

                {match.wind.gustEnabled && (
                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Gust Intensity</span>
                      <span className="font-mono-num text-amber-400">
                        {Math.round(match.wind.gustIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      className="aero-slider aero-slider-amber"
                      min={0}
                      max={1}
                      step={0.05}
                      value={match.wind.gustIntensity}
                      onChange={(e) =>
                        onChangeMatch({
                          ...match,
                          wind: { ...match.wind, gustIntensity: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                )}
              </section>

              <section className="space-y-3 pt-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  FIDA Match Format
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeMatch({
                        ...match,
                        mode: 'striker',
                        droneClass: '40',
                        teamSize: 5,
                      })
                    }
                    className={`text-left p-3 rounded border cursor-pointer ${
                      match.droneClass === '40'
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-white">FIDA Class 40 (40cm)</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">5v5 · Striker, Keeper, Sweeper, Guide, Interceptor</div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeMatch({
                        ...match,
                        mode: 'striker',
                        droneClass: '20',
                        teamSize: 3,
                      })
                    }
                    className={`text-left p-3 rounded border cursor-pointer ${
                      match.droneClass === '20'
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-white">FIDA Class 20 (20cm)</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">3v3 · Compact cages · Striker, Keeper, Guide</div>
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Official FIDA rules: continuous clock, only the designated Striker scores through the opposing ring, and the Striker must clear the center half-line before scoring again.
                </p>

                <div>
                  <div className="text-xs text-slate-300 mb-1.5">AI Opponent Difficulty</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['rookie', 'pro', 'ace'] as AIDifficulty[]).map((diff) => (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => onChangeMatch({ ...match, difficulty: diff })}
                        className={`py-2 rounded text-xs font-semibold capitalize cursor-pointer ${
                          match.difficulty === diff
                            ? 'bg-amber-400 text-[#120d04]'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {diff}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-300 mb-1.5">Squad Size</div>
                  <div className="grid grid-cols-4 gap-2">
                    {([1, 2, 3, 5] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => onChangeMatch({ ...match, teamSize: sz })}
                        className={`py-2 rounded text-xs font-semibold cursor-pointer ${
                          match.teamSize === sz
                            ? 'bg-sky-500 text-[#04101a]'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {sz}v{sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-300 mb-1.5">Set Duration</div>
                  <div className="grid grid-cols-3 gap-2">
                    {([60, 120, 180] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChangeMatch({ ...match, durationSec: sec })}
                        className={`py-2 rounded text-xs font-semibold font-mono-num cursor-pointer ${
                          match.durationSec === sec
                            ? 'bg-sky-500 text-[#04101a]'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {sec / 60} min
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-t border-white/10">
                  <div>
                    <div className="text-xs font-semibold text-slate-200">Best-of-3 Sets</div>
                    <div className="text-[11px] text-slate-400">
                      First team to win 2 sets takes the match
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={match.bestOfThree}
                    onChange={(e) =>
                      onChangeMatch({
                        ...match,
                        bestOfThree: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-sky-400 cursor-pointer"
                  />
                </div>
              </section>
            </>
          )}

          {/* ---------------- CONTROLS & RC TRANSMITTER TAB ---------------- */}
          {tab === 'controls' && (
            <>
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Input Scheme
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: 'wasd', label: 'Keyboard Hybrid', desc: 'WASD + Space/F + Q/E' },
                    { id: 'mode2', label: 'Keyboard Mode 2', desc: 'WS Thr · AD Yaw · Arrows' },
                    { id: 'mode1', label: 'Keyboard Mode 1', desc: 'WS Pitch · Arrows Thr/Roll' },
                    { id: 'transmitter', label: 'RC Transmitter', desc: 'USB / Bluetooth HID Radio' },
                  ] as const).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onChangeControls({ ...controls, scheme: s.id })}
                      className={`text-left p-2.5 rounded border cursor-pointer ${
                        controls.scheme === s.id
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{s.label}</div>
                      <div className="text-[11px] text-slate-400">{s.desc}</div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Live RC Transmitter Hardware Status */}
              <section className="rounded-md border border-white/12 bg-black/35 p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gamepad2
                      className={`w-5 h-5 ${transmitter.connected ? 'text-emerald-400' : 'text-slate-500'}`}
                    />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {transmitter.connected
                          ? transmitter.id
                          : 'No RC Transmitter / Gamepad Detected'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {transmitter.connected
                          ? `${transmitter.axes.length} axes · ${transmitter.buttons.length} switches live`
                          : 'Plug in RadioMaster, FrSky, TBS Tango (USB Joystick mode) or Bluetooth controller and move a stick.'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Preset Quick Maps */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeControls(applyTransmitterPreset(controls, 'radiomaster-aetr'))}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-medium text-slate-100 cursor-pointer"
                  >
                    RadioMaster / FrSky (AETR)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeControls(applyTransmitterPreset(controls, 'spektrum-taer'))}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-medium text-slate-100 cursor-pointer"
                  >
                    Spektrum / TBS (TAER)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeControls(applyTransmitterPreset(controls, 'gamepad-mode2'))}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-medium text-slate-100 cursor-pointer"
                  >
                    Gamepad Mode 2
                  </button>
                  <button
                    type="button"
                    onClick={calibrateNeutral}
                    className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-[11px] font-semibold text-sky-300 cursor-pointer"
                  >
                    Calibrate Center
                  </button>
                </div>

                {calMessage && <div className="text-[11px] text-sky-300">{calMessage}</div>}

                {/* Live Channel Bars */}
                <div className="space-y-1.5">
                  {(['roll', 'pitch', 'yaw', 'throttle'] as const).map((axisName) => {
                    const m = controls.mapping[axisName];
                    const liveVal = transmitter.mapped[axisName];
                    return (
                      <div key={axisName} className="grid grid-cols-[64px_1fr_54px_48px] items-center gap-2 text-xs">
                        <span className="capitalize text-slate-300">{axisName}</span>
                        <div className="relative h-2.5 rounded bg-white/10 overflow-hidden">
                          <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/30" />
                          <div
                            className="absolute top-0 bottom-0 bg-sky-400"
                            style={{
                              left: `${liveVal >= 0 ? 50 : 50 + liveVal * 50}%`,
                              width: `${Math.abs(liveVal) * 50}%`,
                            }}
                          />
                        </div>
                        <select
                          aria-label={`${axisName} axis`}
                          value={m.axisIndex}
                          onChange={(e) =>
                            onChangeControls({
                              ...controls,
                              mapping: {
                                ...controls.mapping,
                                [axisName]: { ...m, axisIndex: Number(e.target.value) },
                              },
                            })
                          }
                          className="bg-slate-900 border border-white/15 rounded px-1 py-0.5 text-[11px] font-mono-num text-white"
                        >
                          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                            <option key={idx} value={idx}>
                              CH{idx + 1}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeControls({
                              ...controls,
                              mapping: {
                                ...controls.mapping,
                                [axisName]: { ...m, inverted: !m.inverted },
                              },
                            })
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                            m.inverted
                              ? 'bg-amber-400 text-[#120d04]'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {m.inverted ? 'INV' : 'NRM'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <label className="block space-y-1 pt-2 border-t border-white/10">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Stick Deadzone</span>
                    <span className="font-mono-num text-white">{(controls.deadzone * 100).toFixed(0)}%</span>
                  </div>
                  <input
                    type="range"
                    className="aero-slider"
                    min={0}
                    max={0.2}
                    step={0.01}
                    value={controls.deadzone}
                    onChange={(e) =>
                      onChangeControls({ ...controls, deadzone: Number(e.target.value) })
                    }
                  />
                </label>

                <div className="text-[11px] text-slate-400">
                  ELRS / EdgeTX tip: select <strong className="text-slate-200">USB VCP / Joystick (HID)</strong> when connecting by cable.{' '}
                  {isWebSerialSupported()
                    ? 'This browser supports USB HID Gamepad and Web Serial telemetry.'
                    : 'Use Chromium/Edge for best RC HID transmitter compatibility.'}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
