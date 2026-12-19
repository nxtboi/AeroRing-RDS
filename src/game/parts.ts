import type {
  BatteryPart,
  DerivedDroneSpecs,
  DroneLoadout,
  FramePart,
  LiveryOption,
  MotorPart,
  PropPart,
} from './types';

export const FRAME_PARTS: FramePart[] = [
  {
    id: 'geo-carbon',
    name: 'Carbon Geodesic 40',
    subtitle: 'Balanced stiffness & impact bounce',
    massKg: 0.42,
    dragCoeff: 0.36,
    radiusM: 0.56,
    cageStyle: 'geodesic',
    color: 0x1b222c,
    roughness: 0.46,
    metalness: 0.35,
    durability: 0.88,
  },
  {
    id: 'aero-rib',
    name: 'AeroRib Flow',
    subtitle: 'Slotted profile cuts crosswind drift',
    massKg: 0.38,
    dragCoeff: 0.27,
    radiusM: 0.54,
    cageStyle: 'aero-rib',
    color: 0x262e39,
    roughness: 0.38,
    metalness: 0.48,
    durability: 0.82,
  },
  {
    id: 'titanium-hex',
    name: 'Titanium Hex Pro',
    subtitle: 'Heavy striker cage for ramming power',
    massKg: 0.52,
    dragCoeff: 0.41,
    radiusM: 0.6,
    cageStyle: 'titanium-hex',
    color: 0x5c6672,
    roughness: 0.28,
    metalness: 0.86,
    durability: 0.98,
  },
  {
    id: 'ultra-light',
    name: 'FeatherWeave UL',
    subtitle: 'Ultra-light agile interceptor frame',
    massKg: 0.31,
    dragCoeff: 0.34,
    radiusM: 0.51,
    cageStyle: 'ultra-light',
    color: 0x161b22,
    roughness: 0.55,
    metalness: 0.22,
    durability: 0.72,
  },
];

export const MOTOR_PARTS: MotorPart[] = [
  {
    id: '2207-1950',
    name: '2207 · 1950KV Torque',
    kv: 1950,
    massKg: 0.14,
    thrustFactor: 1.0,
    responseRate: 1.0,
    efficiency: 1.0,
    bellColor: 0x0ea5e9,
    accentColor: 0x1e293b,
  },
  {
    id: '2306-2150',
    name: '2306 · 2150KV Apex',
    kv: 2150,
    massKg: 0.155,
    thrustFactor: 1.14,
    responseRate: 1.16,
    efficiency: 0.9,
    bellColor: 0xf59e0b,
    accentColor: 0x27272a,
  },
  {
    id: '2507-2450',
    name: '2507 · 2450KV Hyper',
    kv: 2450,
    massKg: 0.185,
    thrustFactor: 1.32,
    responseRate: 1.24,
    efficiency: 0.76,
    bellColor: 0xef4444,
    accentColor: 0x0f172a,
  },
  {
    id: '2004-1750',
    name: '2004 · 1750KV Enduro',
    kv: 1750,
    massKg: 0.105,
    thrustFactor: 0.88,
    responseRate: 0.94,
    efficiency: 1.18,
    bellColor: 0x10b981,
    accentColor: 0x18181b,
  },
];

export const PROP_PARTS: PropPart[] = [
  {
    id: 'tri-5143',
    name: '5.1×4.3 Tri-Blade',
    blades: 3,
    pitchInch: 4.3,
    massKg: 0.036,
    thrustMult: 1.04,
    agilityMult: 1.05,
    dragMult: 1.0,
    color: 0x38bdf8,
  },
  {
    id: 'bi-5135',
    name: '5.1×3.5 Bi-Blade',
    blades: 2,
    pitchInch: 3.5,
    massKg: 0.024,
    thrustMult: 0.92,
    agilityMult: 1.16,
    dragMult: 0.86,
    color: 0xe2e8f0,
  },
  {
    id: 'penta-5048',
    name: '5.0×4.8 5-Blade',
    blades: 5,
    pitchInch: 4.8,
    massKg: 0.052,
    thrustMult: 1.2,
    agilityMult: 0.96,
    dragMult: 1.18,
    color: 0xf59e0b,
  },
  {
    id: 'tri-5252',
    name: '5.2×5.2 High-Pitch',
    blades: 3,
    pitchInch: 5.2,
    massKg: 0.044,
    thrustMult: 1.15,
    agilityMult: 1.0,
    dragMult: 1.1,
    color: 0xf43f5e,
  },
];

export const BATTERY_PARTS: BatteryPart[] = [
  {
    id: '4s-1500',
    name: '4S · 1500mAh LiPo',
    cells: 4,
    capacityMah: 1500,
    massKg: 0.18,
    voltageMult: 0.94,
    boostCapacity: 88,
    drainRate: 0.85,
  },
  {
    id: '6s-1300',
    name: '6S · 1300mAh Race',
    cells: 6,
    capacityMah: 1300,
    massKg: 0.21,
    voltageMult: 1.12,
    boostCapacity: 100,
    drainRate: 1.0,
  },
  {
    id: '6s-1800',
    name: '6S · 1800mAh Endurance',
    cells: 6,
    capacityMah: 1800,
    massKg: 0.275,
    voltageMult: 1.08,
    boostCapacity: 120,
    drainRate: 0.72,
  },
];

export const LIVERY_OPTIONS: LiveryOption[] = [
  {
    id: 'cobalt-pulse',
    name: 'Cobalt Pulse',
    primary: '#0ea5e9',
    accent: '#38bdf8',
    ledHex: 0x0ea5e9,
    secondaryHex: 0x38bdf8,
  },
  {
    id: 'solar-amber',
    name: 'Solar Amber',
    primary: '#f59e0b',
    accent: '#fbbf24',
    ledHex: 0xf59e0b,
    secondaryHex: 0xfbbf24,
  },
  {
    id: 'arctic-slate',
    name: 'Arctic Slate',
    primary: '#cbd5e1',
    accent: '#38bdf8',
    ledHex: 0xe2e8f0,
    secondaryHex: 0x0ea5e9,
  },
  {
    id: 'crimson-apex',
    name: 'Crimson Apex',
    primary: '#ef4444',
    accent: '#fb923c',
    ledHex: 0xef4444,
    secondaryHex: 0xfb923c,
  },
  {
    id: 'emerald-aero',
    name: 'Emerald Aero',
    primary: '#10b981',
    accent: '#34d399',
    ledHex: 0x10b981,
    secondaryHex: 0x34d399,
  },
];

export const DEFAULT_LOADOUT: DroneLoadout = {
  frameId: 'geo-carbon',
  motorId: '2306-2150',
  propId: 'tri-5143',
  batteryId: '6s-1300',
  liveryId: 'cobalt-pulse',
};

export const AMBER_AI_LOADOUT: DroneLoadout = {
  frameId: 'aero-rib',
  motorId: '2207-1950',
  propId: 'penta-5048',
  batteryId: '6s-1300',
  liveryId: 'solar-amber',
};

export function getFrame(id: string): FramePart {
  return FRAME_PARTS.find((f) => f.id === id) ?? FRAME_PARTS[0];
}
export function getMotor(id: string): MotorPart {
  return MOTOR_PARTS.find((m) => m.id === id) ?? MOTOR_PARTS[0];
}
export function getProp(id: string): PropPart {
  return PROP_PARTS.find((p) => p.id === id) ?? PROP_PARTS[0];
}
export function getBattery(id: string): BatteryPart {
  return BATTERY_PARTS.find((b) => b.id === id) ?? BATTERY_PARTS[0];
}
export function getLivery(id: string): LiveryOption {
  return LIVERY_OPTIONS.find((l) => l.id === id) ?? LIVERY_OPTIONS[0];
}

export function deriveDroneSpecs(loadout: DroneLoadout): DerivedDroneSpecs {
  const frame = getFrame(loadout.frameId);
  const motor = getMotor(loadout.motorId);
  const prop = getProp(loadout.propId);
  const battery = getBattery(loadout.batteryId);

  const avionicsMassKg = 0.085;
  const totalMassKg = frame.massKg + motor.massKg + prop.massKg + battery.massKg + avionicsMassKg;

  // Base 4-motor collective max thrust in Newtons (~28-44 N for a high-power 6S drone soccer rig)
  const maxThrustN = 28.5 * motor.thrustFactor * prop.thrustMult * battery.voltageMult;
  const weightN = totalMassKg * 9.81;
  const twr = maxThrustN / weightN;

  // Aerodynamic drag area scaled by frame silhouette & prop drag
  const dragArea = frame.dragCoeff * (0.9 + 0.1 * prop.dragMult);

  // Terminal horizontal speed approximation balancing net thrust vs quadratic air drag
  const maxSpeedMs = Math.min(28, Math.sqrt(Math.max(40, (maxThrustN * 0.72) / (0.62 * dragArea))));

  const angularAccelMult =
    (prop.agilityMult * motor.responseRate) / Math.max(0.65, totalMassKg / 0.85);

  return {
    totalMassKg,
    maxThrustN,
    twr,
    maxSpeedMs,
    dragArea,
    angularAccelMult,
    responseRate: motor.responseRate,
    boostCapacity: battery.boostCapacity,
    batteryDrainRate: (battery.drainRate / motor.efficiency) * prop.dragMult,
    radiusM: frame.radiusM,
    durability: frame.durability,
  };
}
