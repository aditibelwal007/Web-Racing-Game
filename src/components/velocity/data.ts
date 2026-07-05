export type CarStats = {
  id: string;
  name: string;
  price: number; // 0 = starter
  speed: number; // 1-10
  accel: number; // 1-10
  handling: number; // 1-10, affects lane-change speed
  color: string;
};

export const CARS: CarStats[] = [
  { id: "hatch", name: "Sprint Hatch", price: 0, speed: 5, accel: 6, handling: 7, color: "#ef4444" },
  { id: "sedan", name: "Cruiser Sedan", price: 500, speed: 6, accel: 5, handling: 6, color: "#3b82f6" },
  { id: "muscle", name: "Thunder V8", price: 1500, speed: 8, accel: 7, handling: 5, color: "#eab308" },
  { id: "sport", name: "Apex GT", price: 3000, speed: 9, accel: 8, handling: 7, color: "#22c55e" },
  { id: "super", name: "Nova Supercar", price: 6000, speed: 10, accel: 9, handling: 8, color: "#a855f7" },
  { id: "hyper", name: "Phantom Hyper", price: 12000, speed: 10, accel: 10, handling: 10, color: "#22d3ee" },
  { id: "coupe", name: "Vortex Coupe", price: 900, speed: 7, accel: 6, handling: 7, color: "#f97316" },
  { id: "roadster", name: "Zephyr Roadster", price: 2200, speed: 8, accel: 7, handling: 8, color: "#f472b6" },
  { id: "rally", name: "Dune Rally", price: 2800, speed: 7, accel: 8, handling: 9, color: "#84cc16" },
  { id: "drift", name: "Kaze Drift", price: 3500, speed: 8, accel: 7, handling: 10, color: "#06b6d4" },
  { id: "gtr", name: "Nightfall GT-R", price: 4800, speed: 9, accel: 8, handling: 8, color: "#0ea5e9" },
  { id: "vintage", name: "Retro Fury", price: 4200, speed: 8, accel: 6, handling: 6, color: "#dc2626" },
  { id: "concept", name: "Neon Concept", price: 8000, speed: 10, accel: 9, handling: 9, color: "#a78bfa" },
  { id: "prototype", name: "Aether Prototype", price: 15000, speed: 10, accel: 10, handling: 9, color: "#fde047" },
  { id: "legend", name: "Chrono Legend", price: 25000, speed: 10, accel: 10, handling: 10, color: "#f8fafc" },
];

export type TrackId = "city" | "desert" | "night" | "snow" | "forest" | "mountain";
export type TrackDef = {
  id: TrackId;
  name: string;
  sky: string;
  road: string;
  edge: string;
  side1: string;
  side2: string;
  stripe: string;
  weather: "sun" | "rain" | "night" | "snow";
  ambient: string; // overlay tint
};

export const TRACKS: TrackDef[] = [
  {
    id: "city",
    name: "City Highway",
    sky: "#0b1220",
    road: "#1f2937",
    edge: "#fbbf24",
    side1: "#132318",
    side2: "#0b1610",
    stripe: "#f8fafc",
    weather: "sun",
    ambient: "rgba(255,220,140,0.05)",
  },
  {
    id: "desert",
    name: "Desert Road",
    sky: "#3a2415",
    road: "#3f2a1a",
    edge: "#fde68a",
    side1: "#8a5a2b",
    side2: "#6b4422",
    stripe: "#fff7d6",
    weather: "sun",
    ambient: "rgba(255,180,80,0.08)",
  },
  {
    id: "night",
    name: "Night Highway",
    sky: "#05060d",
    road: "#0f172a",
    edge: "#818cf8",
    side1: "#050810",
    side2: "#020408",
    stripe: "#c7d2fe",
    weather: "night",
    ambient: "rgba(20,20,60,0.35)",
  },
];

TRACKS.push(
  {
    id: "snow",
    name: "Snow Track",
    sky: "#cbd5e1",
    road: "#475569",
    edge: "#f8fafc",
    side1: "#e2e8f0",
    side2: "#f1f5f9",
    stripe: "#fef2f2",
    weather: "snow",
    ambient: "rgba(200,220,255,0.15)",
  },
  {
    id: "forest",
    name: "Forest Track",
    sky: "#052e16",
    road: "#1c1917",
    edge: "#84cc16",
    side1: "#14532d",
    side2: "#052e16",
    stripe: "#ecfccb",
    weather: "rain",
    ambient: "rgba(10,40,20,0.2)",
  },
  {
    id: "mountain",
    name: "Mountain Road",
    sky: "#1e293b",
    road: "#292524",
    edge: "#f59e0b",
    side1: "#3f3f46",
    side2: "#27272a",
    stripe: "#fef3c7",
    weather: "sun",
    ambient: "rgba(120,100,80,0.1)",
  },
);

export type Achievement = { id: string; name: string; desc: string; check: (s: SaveState) => boolean };

export const ACHIEVEMENTS: Achievement[] = [
  { id: "first_race", name: "First Race", desc: "Finish your first race", check: s => s.stats.races >= 1 },
  { id: "coin_100", name: "Coin Collector", desc: "Collect 100 coins total", check: s => s.stats.totalCoins >= 100 },
  { id: "coin_1000", name: "Loaded", desc: "Collect 1,000 coins total", check: s => s.stats.totalCoins >= 1000 },
  { id: "dist_10k", name: "Long Hauler", desc: "Travel 10 km total", check: s => s.stats.totalDistance >= 10000 },
  { id: "score_500", name: "Speed Demon", desc: "Score 500 in one run", check: s => s.stats.bestScore >= 500 },
  { id: "score_2000", name: "Champion Racer", desc: "Score 2,000 in one run", check: s => s.stats.bestScore >= 2000 },
  { id: "own_3", name: "Collector", desc: "Own 3 cars", check: s => s.owned.length >= 3 },
  { id: "own_all", name: "Master Driver", desc: "Own every car", check: s => s.owned.length >= CARS.length },
  { id: "coin_10k", name: "Tycoon", desc: "Collect 10,000 coins total", check: s => s.stats.totalCoins >= 10000 },
  { id: "dist_50k", name: "Marathoner", desc: "Travel 50 km total", check: s => s.stats.totalDistance >= 50000 },
  { id: "races_50", name: "Veteran", desc: "Finish 50 races", check: s => s.stats.races >= 50 },
  { id: "upgrade_max", name: "Fully Tuned", desc: "Max out a car's upgrades", check: s => Object.values(s.upgrades).some(u => u.engine + u.tires + u.nitro >= 15) },
];

export type Upgrade = { engine: number; tires: number; nitro: number };
export type Mission = { id: string; kind: "coins" | "distance" | "score" | "races"; goal: number; progress: number; reward: number; done: boolean; claimed: boolean; desc: string };

export type SaveState = {
  coins: number;
  xp: number;
  owned: string[]; // car ids
  selectedCar: string;
  paint: Record<string, string>; // carId -> color
  neon: Record<string, string | null>; // carId -> neon color or null
  upgrades: Record<string, Upgrade>;
  selectedTrack: TrackId;
  achievements: string[];
  stats: {
    races: number;
    totalCoins: number;
    totalDistance: number;
    bestScore: number;
    topSpeed: number;
  };
  leaderboard: { name: string; score: number; car: string; track: TrackId; date: number }[];
  settings: { sfx: number; music: number; showFps: boolean };
  keys: { left: string; right: string; pause: string };
  difficulty: "easy" | "normal" | "hard";
  missions: Mission[];
  missionsResetAt: number;
  dailyClaimedAt: number;
};

export const DEFAULT_SAVE: SaveState = {
  coins: 0,
  xp: 0,
  owned: ["hatch"],
  selectedCar: "hatch",
  paint: {},
  neon: {},
  upgrades: {},
  selectedTrack: "city",
  achievements: [],
  stats: { races: 0, totalCoins: 0, totalDistance: 0, bestScore: 0, topSpeed: 0 },
  leaderboard: [],
  settings: { sfx: 0.6, music: 0.3, showFps: false },
  keys: { left: "ArrowLeft", right: "ArrowRight", pause: "Escape" },
  difficulty: "normal",
  missions: [],
  missionsResetAt: 0,
  dailyClaimedAt: 0,
};

export const NEON_COLORS = ["#22d3ee", "#a78bfa", "#f472b6", "#4ade80", "#facc15"];
export const PAINT_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#22d3ee", "#f472b6", "#f8fafc", "#1e293b"];

export function xpToLevel(xp: number) {
  // level n requires n*200 xp accumulated
  let lvl = 1, need = 200, total = 0;
  while (xp >= total + need) { total += need; lvl++; need = lvl * 200; }
  return { level: lvl, into: xp - total, need };
}

export const UPGRADE_MAX = 5;
export function upgradeCost(level: number) { return 300 * (level + 1) * (level + 1); }

export function getUpgrade(save: SaveState, carId: string): Upgrade {
  return save.upgrades[carId] || { engine: 0, tires: 0, nitro: 0 };
}

export function effectiveStats(car: CarStats, u: Upgrade) {
  return {
    speed: Math.min(12, car.speed + u.engine * 0.5),
    accel: Math.min(12, car.accel + u.engine * 0.3),
    handling: Math.min(12, car.handling + u.tires * 0.5),
    nitroMult: 1 + u.nitro * 0.25,
  };
}

// Missions
const MISSION_POOL: Omit<Mission, "progress" | "done" | "claimed">[] = [
  { id: "m_coins_25", kind: "coins", goal: 25, reward: 150, desc: "Collect 25 coins in a single run" },
  { id: "m_coins_60", kind: "coins", goal: 60, reward: 350, desc: "Collect 60 coins in a single run" },
  { id: "m_dist_2k", kind: "distance", goal: 2000, reward: 200, desc: "Travel 2,000 m in a single run" },
  { id: "m_dist_5k", kind: "distance", goal: 5000, reward: 500, desc: "Travel 5,000 m in a single run" },
  { id: "m_score_500", kind: "score", goal: 500, reward: 200, desc: "Score 500 in a single run" },
  { id: "m_score_1500", kind: "score", goal: 1500, reward: 500, desc: "Score 1,500 in a single run" },
  { id: "m_races_3", kind: "races", goal: 3, reward: 250, desc: "Finish 3 races today" },
  { id: "m_races_10", kind: "races", goal: 10, reward: 800, desc: "Finish 10 races today" },
];

export function rollMissions(): Mission[] {
  const pool = [...MISSION_POOL].sort(() => Math.random() - 0.5).slice(0, 3);
  return pool.map(m => ({ ...m, progress: 0, done: false, claimed: false }));
}

export function refreshMissionsIfNeeded(save: SaveState): SaveState {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  if (!save.missions.length || now - save.missionsResetAt > DAY) {
    return { ...save, missions: rollMissions(), missionsResetAt: now };
  }
  return save;
}