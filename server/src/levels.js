export const LEVELS = [
  {
    name: "Warm Up",
    shardGoal: 6,
    timeMs: 90000,
    speed: 1,
    hazards: false,
    walls: []
  },
  {
    name: "Pillars",
    shardGoal: 8,
    timeMs: 90000,
    speed: 1,
    hazards: false,
    walls: [
      { x: 520, y: 150, w: 60, h: 60 },
      { x: 520, y: 470, w: 60, h: 60 },
      { x: 820, y: 150, w: 60, h: 60 },
      { x: 820, y: 470, w: 60, h: 60 },
      { x: 670, y: 310, w: 60, h: 100 }
    ]
  },
  {
    name: "Corridors",
    shardGoal: 10,
    timeMs: 80000,
    speed: 1,
    hazards: false,
    walls: [
      { x: 600, y: 20, w: 30, h: 300 },
      { x: 600, y: 400, w: 30, h: 280 },
      { x: 900, y: 140, w: 30, h: 300 }
    ]
  },
  {
    name: "Slalom",
    shardGoal: 12,
    timeMs: 75000,
    speed: 1.1,
    hazards: false,
    walls: [
      { x: 560, y: 20, w: 30, h: 460 },
      { x: 780, y: 200, w: 30, h: 480 },
      { x: 1000, y: 20, w: 30, h: 460 }
    ]
  },
  {
    name: "Gauntlet",
    shardGoal: 14,
    timeMs: 70000,
    speed: 1.15,
    hazards: true,
    walls: [
      { x: 520, y: 120, w: 60, h: 60 },
      { x: 520, y: 500, w: 60, h: 60 },
      { x: 1100, y: 310, w: 60, h: 100 }
    ]
  }
];


const generated = new Map();

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateLevel(index) {
  const n = index - LEVELS.length + 1;
  const rand = rng(index * 7919 + 13);
  const target = Math.min(5 + n * 2, 18);
  const walls = [];
  let tries = 0;

  while (walls.length < target && tries < 200) {
    tries += 1;
    const w = 40 + Math.floor(rand() * 50);
    const h = 40 + Math.floor(rand() * 90);
    const x = 420 + Math.floor(rand() * (1130 - 420 - w));
    const y = 30 + Math.floor(rand() * (650 - 30 - h));
    const clear = walls.every(
      (o) => x > o.x + o.w + 70 || x + w + 70 < o.x ||
             y > o.y + o.h + 70 || y + h + 70 < o.y
    );
    if (clear) walls.push({ x, y, w, h });
  }

  return {
    name: `Endless ${index + 1}`,
    shardGoal: Math.min(14 + n, 34),
    timeMs: Math.max(40000, 70000 - n * 2000),
    speed: Math.min(1.15 + n * 0.02, 1.4),
    hazards: true,
    walls
  };
}

export const TIME_SCALE = 1.5;

const LONG_FROM_INDEX = 4;
const LONG_START_MIN = 20;
const LONG_STEP_MIN = 5;
const LONG_MAX_MIN = 45;

const scaled = new Map();

export function getLevel(index) {
  if (!scaled.has(index)) {
    let base = LEVELS[index];
    if (!base) {
      if (!generated.has(index)) generated.set(index, generateLevel(index));
      base = generated.get(index);
    }
    const timeMs = index >= LONG_FROM_INDEX
      ? Math.min(LONG_MAX_MIN, LONG_START_MIN + (index - LONG_FROM_INDEX) * LONG_STEP_MIN) * 60000
      : Math.round(base.timeMs * TIME_SCALE);
    scaled.set(index, { ...base, timeMs });
  }
  return scaled.get(index);
}
