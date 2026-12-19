import { DEFAULT_LOADOUT } from './parts';
import { DEFAULT_PID_CONFIG } from './physics';
import type { ControlConfig, DroneLoadout, MatchSettings, PIDRatesConfig } from './types';

export const DEFAULT_CONTROL_CONFIG: ControlConfig = {
  scheme: 'wasd',
  deadzone: 0.06,
  armRequired: false,
  throttleCentered: true,
  mapping: {
    roll: { axisIndex: 0, inverted: false },
    pitch: { axisIndex: 1, inverted: false },
    yaw: { axisIndex: 2, inverted: false },
    throttle: { axisIndex: 3, inverted: true },
    boostButton: 0,
    armButton: 5,
    resetButton: 3,
  },
  calibration: {},
  channelOrder: 'AETR',
};

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  mode: 'striker',
  droneClass: '40',
  difficulty: 'pro',
  durationSec: 180,
  teamSize: 5,
  bestOfThree: true,
  wind: {
    speedMs: 2.5,
    directionDeg: 65,
    gustEnabled: true,
    gustIntensity: 0.35,
  },
};

export interface PersistedProfile {
  loadout: DroneLoadout;
  pid: PIDRatesConfig;
  controls: ControlConfig;
  match: MatchSettings;
  muted: boolean;
}

const LEGACY_STORAGE_KEY = 'aeroring4k_profile_v1';
const STORAGE_KEY = 'aeroring4k_profile_v2';

export function loadProfile(): PersistedProfile {
  const fallback: PersistedProfile = {
    loadout: { ...DEFAULT_LOADOUT },
    pid: structuredClone(DEFAULT_PID_CONFIG),
    controls: structuredClone(DEFAULT_CONTROL_CONFIG),
    match: structuredClone(DEFAULT_MATCH_SETTINGS),
    muted: false,
  };
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY);
    if (!rawV2) {
      // Preserve player tuning, parts, controls, and wind from v1 while upgrading match format to official FIDA Class 40 (5v5)
      const rawV1 = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!rawV1) return fallback;
      const legacy = JSON.parse(rawV1) as Partial<PersistedProfile>;
      return {
        loadout: { ...fallback.loadout, ...(legacy.loadout ?? {}) },
        pid: {
          ...fallback.pid,
          ...(legacy.pid ?? {}),
          roll: { ...fallback.pid.roll, ...(legacy.pid?.roll ?? {}) },
          pitch: { ...fallback.pid.pitch, ...(legacy.pid?.pitch ?? {}) },
          yaw: { ...fallback.pid.yaw, ...(legacy.pid?.yaw ?? {}) },
        },
        controls: {
          ...fallback.controls,
          ...(legacy.controls ?? {}),
          mapping: {
            ...fallback.controls.mapping,
            ...(legacy.controls?.mapping ?? {}),
          },
          calibration: legacy.controls?.calibration ?? {},
        },
        match: {
          ...fallback.match,
          difficulty: legacy.match?.difficulty ?? fallback.match.difficulty,
          durationSec: legacy.match?.durationSec ?? fallback.match.durationSec,
          wind: { ...fallback.match.wind, ...(legacy.match?.wind ?? {}) },
        },
        muted: Boolean(legacy.muted),
      };
    }

    const parsed = JSON.parse(rawV2) as Partial<PersistedProfile>;
    const droneClass = parsed.match?.droneClass === '20' ? '20' : '40';
    const validTeamSize =
      parsed.match?.teamSize === 1 ||
      parsed.match?.teamSize === 2 ||
      parsed.match?.teamSize === 3 ||
      parsed.match?.teamSize === 5
        ? parsed.match.teamSize
        : droneClass === '20'
          ? 3
          : 5;

    return {
      loadout: { ...fallback.loadout, ...(parsed.loadout ?? {}) },
      pid: {
        ...fallback.pid,
        ...(parsed.pid ?? {}),
        roll: { ...fallback.pid.roll, ...(parsed.pid?.roll ?? {}) },
        pitch: { ...fallback.pid.pitch, ...(parsed.pid?.pitch ?? {}) },
        yaw: { ...fallback.pid.yaw, ...(parsed.pid?.yaw ?? {}) },
      },
      controls: {
        ...fallback.controls,
        ...(parsed.controls ?? {}),
        mapping: {
          ...fallback.controls.mapping,
          ...(parsed.controls?.mapping ?? {}),
        },
        calibration: parsed.controls?.calibration ?? {},
      },
      match: {
        ...fallback.match,
        ...(parsed.match ?? {}),
        mode: 'striker',
        droneClass,
        teamSize: validTeamSize,
        bestOfThree: parsed.match?.bestOfThree ?? true,
        wind: { ...fallback.match.wind, ...(parsed.match?.wind ?? {}) },
      },
      muted: Boolean(parsed.muted),
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: PersistedProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
