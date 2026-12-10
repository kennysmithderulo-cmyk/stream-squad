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
