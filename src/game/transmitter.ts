import { clamp } from './physics';
import type { ControlConfig, TransmitterLiveState } from './types';

function applyDeadzone(val: number, deadzone: number): number {
  const abs = Math.abs(val);
  if (abs <= deadzone) return 0;
  return Math.sign(val) * ((abs - deadzone) / (1 - deadzone));
}

function calibrateAxis(
  raw: number,
  cal: { min: number; center: number; max: number } | undefined,
): number {
  if (!cal) return clamp(raw, -1, 1);
  if (raw >= cal.center) {
    const span = Math.max(0.05, cal.max - cal.center);
    return clamp((raw - cal.center) / span, 0, 1);
  }
  const span = Math.max(0.05, cal.center - cal.min);
  return clamp((raw - cal.center) / span, -1, 0);
}

/**
 * Real Web Gamepad API RC Transmitter Driver.
 * Supports USB/Bluetooth HID radios (RadioMaster TX16S/Boxer/Pocket, FrSky Taranis/X9D,
 * TBS Tango 2, FlySky, Radiolink, ELRS Bluetooth Joystick, plus Xbox/PS gamepads).
 */
export function pollTransmitter(config: ControlConfig): TransmitterLiveState {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return {
      connected: false,
      id: '',
      axes: [],
      buttons: [],
      mapped: { roll: 0, pitch: 0, yaw: 0, throttle: 0, boost: false, arm: true, reset: false },
    };
  }

  const pads = navigator.getGamepads();
  let pad: Gamepad | null = null;
  for (let i = 0; i < pads.length; i++) {
    const candidate = pads[i];
    if (candidate && candidate.connected) {
      pad = candidate;
      break;
    }
  }

  if (!pad) {
    return {
      connected: false,
      id: '',
      axes: [],
      buttons: [],
      mapped: { roll: 0, pitch: 0, yaw: 0, throttle: 0, boost: false, arm: true, reset: false },
    };
  }

  const axes = pad.axes.map((v) => clamp(v, -1, 1));
  const buttons = pad.buttons.map((b) => b.pressed || b.value > 0.5);

  const readAxis = (axisIndex: number, inverted: boolean, applyDz = true): number => {
    const raw = axes[axisIndex] ?? 0;
    const cal = calibrateAxis(raw, config.calibration[axisIndex]);
    const directed = inverted ? -cal : cal;
    return applyDz ? applyDeadzone(directed, config.deadzone) : directed;
  };

  const roll = readAxis(config.mapping.roll.axisIndex, config.mapping.roll.inverted);
  const pitch = readAxis(config.mapping.pitch.axisIndex, config.mapping.pitch.inverted);
  const yaw = readAxis(config.mapping.yaw.axisIndex, config.mapping.yaw.inverted);
  const throttle = readAxis(config.mapping.throttle.axisIndex, config.mapping.throttle.inverted);

  const boost = Boolean(buttons[config.mapping.boostButton]);
  const arm = config.armRequired ? Boolean(buttons[config.mapping.armButton]) : true;
  const reset = Boolean(buttons[config.mapping.resetButton]);

  return {
    connected: true,
    id: pad.id || 'RC Transmitter',
    axes,
    buttons,
    mapped: { roll, pitch, yaw, throttle, boost, arm, reset },
  };
}

/**
 * Applies standard RC channel preset (AETR = Mode 2 standard for RadioMaster/FrSky/Betaflight,
 * TAER = Spektrum/TBS/Xbox-friendly).
 */
export function applyTransmitterPreset(
  config: ControlConfig,
  preset: 'radiomaster-aetr' | 'spektrum-taer' | 'gamepad-mode2' | 'gamepad-mode1',
): ControlConfig {
  const next = structuredClone(config);
  if (preset === 'radiomaster-aetr') {
    next.scheme = 'transmitter';
    next.channelOrder = 'AETR';
    next.throttleCentered = false;
    next.mapping.roll = { axisIndex: 0, inverted: false };
    next.mapping.pitch = { axisIndex: 1, inverted: true };
    next.mapping.throttle = { axisIndex: 2, inverted: false };
    next.mapping.yaw = { axisIndex: 3, inverted: false };
  } else if (preset === 'spektrum-taer') {
    next.scheme = 'transmitter';
    next.channelOrder = 'TAER';
    next.throttleCentered = false;
    next.mapping.throttle = { axisIndex: 0, inverted: false };
    next.mapping.roll = { axisIndex: 1, inverted: false };
    next.mapping.pitch = { axisIndex: 2, inverted: true };
    next.mapping.yaw = { axisIndex: 3, inverted: false };
  } else if (preset === 'gamepad-mode2') {
    next.scheme = 'transmitter';
    next.throttleCentered = true;
    next.mapping.yaw = { axisIndex: 0, inverted: false };
    next.mapping.throttle = { axisIndex: 1, inverted: true };
    next.mapping.roll = { axisIndex: 2, inverted: false };
    next.mapping.pitch = { axisIndex: 3, inverted: true };
  } else {
    next.scheme = 'transmitter';
    next.throttleCentered = true;
    next.mapping.yaw = { axisIndex: 0, inverted: false };
    next.mapping.pitch = { axisIndex: 1, inverted: true };
    next.mapping.roll = { axisIndex: 2, inverted: false };
    next.mapping.throttle = { axisIndex: 3, inverted: true };
  }
  return next;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}
