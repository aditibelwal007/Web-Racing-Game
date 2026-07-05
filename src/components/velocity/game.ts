import { CARS, TRACKS, type CarStats, type TrackDef, type TrackId } from "./data";
import { engineUpdate, sfx } from "./audio";

export const CANVAS_W = 720;
export const CANVAS_H = 900;
export const LANES = 4;
export const ROAD_W = 480;
export const ROAD_X = (CANVAS_W - ROAD_W) / 2;

export type Mode = "endless" | "timetrial";

type Entity = {
  x: number; y: number; w: number; h: number;
  color: string;
  kind: "car" | "truck" | "moto";
  speed: number;
  laneChange?: { to: number; t: number };
  lane: number;
};

type Obstacle = { x: number; y: number; w: number; h: number; kind: "cone" | "oil" | "block" };
type PowerUp = { x: number; y: number; kind: "boost" | "shield" | "magnet" | "double" | "slow" };
type Coin = { x: number; y: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number };
type Rain = { x: number; y: number; v: number; snow?: boolean };

export function laneX(lane: number, w: number) {
  const laneW = ROAD_W / LANES;
  return ROAD_X + lane * laneW + (laneW - w) / 2;
}

export type RunResult = {
  score: number;
  coins: number;
  distance: number;
  topSpeed: number;
  crashed: boolean;
  mode: Mode;
  track: TrackId;
  car: string;
};

export type GameOpts = {
  car: CarStats;
  track: TrackDef;
  mode: Mode;
  paint: string;
  neon: string | null;
  nitroMult?: number;
  difficulty?: "easy" | "normal" | "hard";
  onEnd: (r: RunResult) => void;
  onHudChange: (h: { score: number; coins: number; speed: number; time: number; boost: number; shield: number; magnet: number; double: number; slow: number }) => void;
};

export class Game {
  opts: GameOpts;
  player: Entity;
  targetLane = 1;
  traffic: Entity[] = [];
  obstacles: Obstacle[] = [];
  powerups: PowerUp[] = [];
  coinPickups: Coin[] = [];
  particles: Particle[] = [];
  rain: Rain[] = [];
  stripeOffset = 0;
  speed = 6;
  baseSpeed = 6;
  distance = 0;
  score = 0;
  coins = 0;
  topSpeed = 0;
  t = 0;
  timer = 60_000; // for time trial
  lastSpawn = 0;
  lastObs = 0;
  lastPow = 0;
  lastCoin = 0;
  lastRain = 0;
  boostUntil = 0;
  shieldUntil = 0;
  magnetUntil = 0;
  doubleUntil = 0;
  slowUntil = 0;
  spinUntil = 0;
  shake = 0;
  paused = false;
  ended = false;
  diff = 1;

  constructor(opts: GameOpts) {
    this.opts = opts;
    this.baseSpeed = 5 + opts.car.speed * 0.4;
    this.speed = this.baseSpeed;
    this.diff = opts.difficulty === "easy" ? 0.7 : opts.difficulty === "hard" ? 1.35 : 1;
    this.player = {
      x: laneX(1, 56), y: CANVAS_H - 170, w: 56, h: 96,
      color: opts.paint, kind: "car", speed: 0, lane: 1,
    };
  }

  setLane(dir: -1 | 1) {
    if (this.ended || this.paused || this.spinUntil > this.t) return;
    this.targetLane = Math.max(0, Math.min(LANES - 1, this.targetLane + dir));
    sfx.lane();
  }

  spawnTraffic() {
    const lane = Math.floor(Math.random() * LANES);
    if (this.traffic.some(c => c.lane === lane && c.y < 260)) return;
    if (this.obstacles.some(o => Math.abs(o.x - laneX(lane, 56)) < 40 && o.y < 260)) return;
    const r = Math.random();
    let kind: Entity["kind"] = "car";
    let w = 56, h = 96, speed = 1.5 + Math.random() * 2;
    if (r > 0.85) { kind = "truck"; w = 62; h = 130; speed = 0.8 + Math.random() * 1.2; }
    else if (r > 0.72) { kind = "moto"; w = 32; h = 70; speed = 2 + Math.random() * 2.5; }
    const colors = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#f97316", "#f8fafc", "#6b7280"];
    const e: Entity = {
      x: laneX(lane, w), y: -h - 20, w, h,
      color: colors[Math.floor(Math.random() * colors.length)],
      kind, speed, lane,
    };
    this.traffic.push(e);
  }

  spawnObstacle() {
    const lane = Math.floor(Math.random() * LANES);
    if (this.traffic.some(c => c.lane === lane && c.y < 320)) return;
    if (this.obstacles.some(o => o.y < 200)) return;
    const kinds: Obstacle["kind"][] = ["cone", "cone", "oil", "block"];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    let w = 24, h = 30;
    if (kind === "oil") { w = 50; h = 30; }
    if (kind === "block") { w = 80; h = 20; }
    this.obstacles.push({ x: laneX(lane, w), y: -h, w, h, kind });
  }

  spawnPowerup() {
    const lane = Math.floor(Math.random() * LANES);
    const kinds: PowerUp["kind"][] = ["boost", "shield", "magnet", "double", "slow"];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    this.powerups.push({ x: laneX(lane, 32) + 12, y: -40, kind });
  }

  spawnCoinLine() {
    const lane = Math.floor(Math.random() * LANES);
    const baseX = laneX(lane, 24) + 4;
    const count = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      this.coinPickups.push({ x: baseX, y: -40 - i * 40 });
    }
  }

  hit(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  end(crashed: boolean) {
    if (this.ended) return;
    this.ended = true;
    this.opts.onEnd({
      score: Math.floor(this.score),
      coins: this.coins,
      distance: Math.floor(this.distance),
      topSpeed: Math.round(this.topSpeed * 10),
      crashed,
      mode: this.opts.mode,
      track: this.opts.track.id,
      car: this.opts.car.id,
    });
  }

  addSmoke(x: number, y: number, color = "#94a3b8") {
    for (let i = 0; i < 3; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 10, y,
        vx: (Math.random() - 0.5) * 0.5,
        vy: 0.5 + Math.random(),
        life: 0, max: 400 + Math.random() * 300, color, size: 6 + Math.random() * 6,
      });
    }
  }

  addExplosion(x: number, y: number) {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 6;
      this.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: 0, max: 600, color: i % 2 ? "#f97316" : "#facc15", size: 4 + Math.random() * 6,
      });
    }
  }

  update(dt: number) {
    if (this.paused || this.ended) return;
    this.t += dt;
    const car = this.opts.car;

    // time trial timer
    if (this.opts.mode === "timetrial") {
      this.timer -= dt;
      if (this.timer <= 0) { this.timer = 0; this.end(false); return; }
    }

    // speed dynamics
    const boosting = this.boostUntil > this.t;
    const slowing = this.slowUntil > this.t;
    const spinning = this.spinUntil > this.t;
    const targetBase = Math.min(6 + car.speed * 0.6 + this.distance / 4000, 6 + car.speed * 0.6 + 6);
    this.baseSpeed += (targetBase - this.baseSpeed) * (car.accel / 100);
    let spd = this.baseSpeed;
    if (boosting) spd *= 1.7;
    if (slowing) spd *= 0.5;
    if (spinning) spd *= 0.4;
    this.speed = spd;
    if (spd > this.topSpeed) this.topSpeed = spd;

    engineUpdate(spd);

    this.stripeOffset += spd * (dt / 16);
    this.distance += spd * (dt / 16);
    this.score += (spd * dt) / 160 * (this.doubleUntil > this.t ? 2 : 1);

    // steering
    const handling = 0.12 + car.handling * 0.02;
    if (!spinning) {
      const tx = laneX(this.targetLane, this.player.w);
      this.player.x += (tx - this.player.x) * handling;
      this.player.lane = this.targetLane;
    } else {
      // spinout drift
      this.player.x += Math.sin(this.t / 40) * 3;
    }

    // spawns
    this.lastSpawn += dt;
    const spawnEvery = Math.max(280, 1100 - this.distance / 30) / this.diff;
    if (this.lastSpawn > spawnEvery) { this.lastSpawn = 0; this.spawnTraffic(); }
    this.lastObs += dt;
    if (this.lastObs > 2200 / this.diff) { this.lastObs = 0; this.spawnObstacle(); }
    this.lastPow += dt;
    if (this.lastPow > 1800) { this.lastPow = 0; this.spawnPowerup(); }
    this.lastCoin += dt;
    if (this.lastCoin > 900) { this.lastCoin = 0; this.spawnCoinLine(); }

    // rain/snow particles
    const w = this.opts.track.weather;
    if (w === "rain" || w === "snow") {
      this.lastRain += dt;
      if (this.lastRain > (w === "snow" ? 30 : 20)) {
        this.lastRain = 0;
        for (let i = 0; i < 4; i++) {
          this.rain.push({
            x: Math.random() * CANVAS_W, y: -10,
            v: w === "snow" ? 1.5 + Math.random() * 1.5 : 10 + Math.random() * 6,
            snow: w === "snow",
          });
        }
      }
      this.rain.forEach(r => {
        r.y += r.v;
        r.x += r.snow ? Math.sin((r.y + this.t) / 60) * 0.6 : -1;
      });
      this.rain = this.rain.filter(r => r.y < CANVAS_H + 20);
    }

    // move traffic
    for (const c of this.traffic) {
      c.y += (spd - c.speed) * (dt / 16);
      // AI lane change (rare)
      if (!c.laneChange && Math.random() < 0.0008 && c.y > 40 && c.y < CANVAS_H - 200) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        const nl = c.lane + dir;
        if (nl >= 0 && nl < LANES && !this.traffic.some(o => o !== c && o.lane === nl && Math.abs(o.y - c.y) < 160)) {
          c.laneChange = { to: nl, t: 0 };
        }
      }
      if (c.laneChange) {
        c.laneChange.t += dt;
        const target = laneX(c.laneChange.to, c.w);
        c.x += (target - c.x) * 0.06;
        if (Math.abs(target - c.x) < 1) { c.lane = c.laneChange.to; c.laneChange = undefined; }
      }
    }
    this.traffic = this.traffic.filter(c => c.y < CANVAS_H + 160);

    for (const o of this.obstacles) o.y += spd * (dt / 16);
    this.obstacles = this.obstacles.filter(o => o.y < CANVAS_H + 40);

    // magnet attracts coins/powerups a bit
    const magnet = this.magnetUntil > this.t;
    for (const p of this.powerups) {
      p.y += spd * (dt / 16);
      if (magnet) {
        const dx = this.player.x + this.player.w / 2 - (p.x + 16);
        const dy = this.player.y + this.player.h / 2 - (p.y + 16);
        const d = Math.hypot(dx, dy);
        if (d < 220) {
          p.x += (dx / d) * 4;
          p.y += (dy / d) * 4;
        }
      }
    }
    this.powerups = this.powerups.filter(p => p.y < CANVAS_H + 40);

    for (const c of this.coinPickups) {
      c.y += spd * (dt / 16);
      if (magnet) {
        const dx = this.player.x + this.player.w / 2 - (c.x + 12);
        const dy = this.player.y + this.player.h / 2 - (c.y + 12);
        const d = Math.hypot(dx, dy);
        if (d < 240) { c.x += (dx / d) * 6; c.y += (dy / d) * 6; }
      }
    }
    this.coinPickups = this.coinPickups.filter(c => c.y < CANVAS_H + 40);

    // tire smoke while boosting or spinning
    if (boosting || spinning) {
      this.addSmoke(this.player.x + 8, this.player.y + this.player.h, spinning ? "#f87171" : "#e5e7eb");
      this.addSmoke(this.player.x + this.player.w - 8, this.player.y + this.player.h);
    }

    // particles
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * (dt / 16);
      p.y += p.vy * (dt / 16) + spd * (dt / 32);
      p.vy *= 0.98;
    }
    this.particles = this.particles.filter(p => p.life < p.max);

    // shake decay
    this.shake *= 0.9;

    // collisions
    const shielded = this.shieldUntil > this.t;
    for (const c of this.traffic) {
      if (this.hit(this.player, c)) {
        if (shielded) { this.traffic = this.traffic.filter(x => x !== c); this.shieldUntil = 0; sfx.shield(); this.shake = 8; continue; }
        this.crash(); return;
      }
    }
    for (const o of this.obstacles) {
      if (this.hit(this.player, o)) {
        if (o.kind === "cone") {
          this.obstacles = this.obstacles.filter(x => x !== o);
          this.score = Math.max(0, this.score - 30);
          this.shake = 4;
        } else if (o.kind === "oil") {
          this.obstacles = this.obstacles.filter(x => x !== o);
          this.spinUntil = this.t + 1400;
          this.shake = 6;
        } else {
          if (shielded) { this.obstacles = this.obstacles.filter(x => x !== o); this.shieldUntil = 0; sfx.shield(); continue; }
          this.crash(); return;
        }
      }
    }
    for (const p of this.powerups) {
      const pr = { x: p.x, y: p.y, w: 32, h: 32 };
      if (this.hit(this.player, pr)) {
        this.powerups = this.powerups.filter(x => x !== p);
        if (p.kind === "boost") { this.boostUntil = this.t + 3000 * (this.opts.nitroMult || 1); sfx.nitro(); }
        if (p.kind === "shield") { this.shieldUntil = this.t + 5000; sfx.shield(); }
        if (p.kind === "magnet") { this.magnetUntil = this.t + 6000; sfx.coin(); }
        if (p.kind === "double") { this.doubleUntil = this.t + 8000; sfx.coin(); }
        if (p.kind === "slow") { this.slowUntil = this.t + 3500; sfx.shield(); }
      }
    }
    for (const c of this.coinPickups) {
      const cr = { x: c.x, y: c.y, w: 22, h: 22 };
      if (this.hit(this.player, cr)) {
        this.coinPickups = this.coinPickups.filter(x => x !== c);
        this.addCoin();
      }
    }

    this.opts.onHudChange({
      score: Math.floor(this.score),
      coins: this.coins,
      speed: Math.round(spd * 10),
      time: this.opts.mode === "timetrial" ? this.timer : this.t,
      boost: Math.max(0, this.boostUntil - this.t),
      shield: Math.max(0, this.shieldUntil - this.t),
      magnet: Math.max(0, this.magnetUntil - this.t),
      double: Math.max(0, this.doubleUntil - this.t),
      slow: Math.max(0, this.slowUntil - this.t),
    });
  }

  crash() {
    sfx.crash();
    this.shake = 20;
    this.addExplosion(this.player.x + this.player.w / 2, this.player.y + this.player.h / 2);
    // count coins earned = distance/50 + coins collected
    this.coins += Math.floor(this.distance / 200);
    this.end(true);
  }

  addCoin() { this.coins += 1; this.score += 25; sfx.coin(); }

  draw(ctx: CanvasRenderingContext2D) {
    const t = this.opts.track;
    ctx.save();
    // screen shake
    if (this.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    // sides
    ctx.fillStyle = t.sky;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    grad.addColorStop(0, t.side1); grad.addColorStop(1, t.side2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ROAD_X, CANVAS_H);
    ctx.fillRect(ROAD_X + ROAD_W, 0, ROAD_X, CANVAS_H);

    // road
    ctx.fillStyle = t.road;
    ctx.fillRect(ROAD_X, 0, ROAD_W, CANVAS_H);
    // wet tint
    if (t.weather === "rain") {
      ctx.fillStyle = "rgba(70,90,120,0.25)";
      ctx.fillRect(ROAD_X, 0, ROAD_W, CANVAS_H);
    }

    // edges
    ctx.fillStyle = t.edge;
    ctx.fillRect(ROAD_X - 4, 0, 4, CANVAS_H);
    ctx.fillRect(ROAD_X + ROAD_W, 0, 4, CANVAS_H);

    // stripes
    ctx.fillStyle = t.stripe;
    const stripeH = 40, gap = 30;
    for (let l = 1; l < LANES; l++) {
      const x = ROAD_X + (ROAD_W / LANES) * l - 2;
      for (let y = -stripeH + (this.stripeOffset % (stripeH + gap)); y < CANVAS_H; y += stripeH + gap) {
        ctx.fillRect(x, y, 4, stripeH);
      }
    }

    // obstacles
    for (const o of this.obstacles) this.drawObstacle(ctx, o);

    // powerups
    for (const p of this.powerups) this.drawPowerup(ctx, p);

    // coin pickups
    for (const c of this.coinPickups) this.drawCoin(ctx, c);

    // particles behind cars
    for (const p of this.particles) {
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = a * 0.7;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // traffic
    for (const c of this.traffic) this.drawEntity(ctx, c);

    // player neon glow
    if (this.opts.neon) {
      ctx.shadowColor = this.opts.neon;
      ctx.shadowBlur = 20;
      ctx.fillStyle = this.opts.neon;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(this.player.x - 4, this.player.y + this.player.h - 4, this.player.w + 8, 6);
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    }

    // player
    if (this.shieldUntil > this.t) {
      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.6 + Math.sin(this.t / 100) * 0.3;
      ctx.beginPath();
      ctx.arc(this.player.x + this.player.w / 2, this.player.y + this.player.h / 2, 62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    this.drawEntity(ctx, this.player);

    // motion blur overlay during boost
    if (this.boostUntil > this.t) {
      ctx.fillStyle = "rgba(34,211,238,0.05)";
      for (let i = 0; i < 6; i++) ctx.fillRect(0, i * (CANVAS_H / 6), CANVAS_W, 20);
    }

    // rain / snow overlay
    if (t.weather === "rain") {
      ctx.strokeStyle = "rgba(200,220,255,0.5)";
      ctx.lineWidth = 1;
      for (const r of this.rain) {
        ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - 4, r.y + 12); ctx.stroke();
      }
    } else if (t.weather === "snow") {
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      for (const r of this.rain) {
        ctx.beginPath(); ctx.arc(r.x, r.y, 2, 0, Math.PI * 2); ctx.fill();
      }
    }

    // ambient tint
    if (t.ambient) {
      ctx.fillStyle = t.ambient;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }

    ctx.restore();
  }

  drawEntity(ctx: CanvasRenderingContext2D, c: Entity) {
    ctx.fillStyle = "#0006";
    ctx.fillRect(c.x + 3, c.y + 5, c.w, c.h);
    ctx.fillStyle = c.color;
    roundRect(ctx, c.x, c.y, c.w, c.h, 8); ctx.fill();
    ctx.fillStyle = "#0f172a";
    if (c.kind === "moto") {
      roundRect(ctx, c.x + 6, c.y + 12, c.w - 12, c.h - 24, 4); ctx.fill();
      ctx.fillStyle = "#facc15";
      ctx.fillRect(c.x + c.w / 2 - 3, c.y + 2, 6, 6);
    } else if (c.kind === "truck") {
      roundRect(ctx, c.x + 6, c.y + 10, c.w - 12, 30, 4); ctx.fill();
      ctx.fillStyle = "#334155";
      ctx.fillRect(c.x + 8, c.y + 46, c.w - 16, c.h - 60);
    } else {
      roundRect(ctx, c.x + 6, c.y + 12, c.w - 12, 22, 4); ctx.fill();
      roundRect(ctx, c.x + 6, c.y + c.h - 32, c.w - 12, 18, 4); ctx.fill();
    }
    // wheels
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(c.x - 3, c.y + 10, 6, 18);
    ctx.fillRect(c.x + c.w - 3, c.y + 10, 6, 18);
    ctx.fillRect(c.x - 3, c.y + c.h - 28, 6, 18);
    ctx.fillRect(c.x + c.w - 3, c.y + c.h - 28, 6, 18);
  }

  drawObstacle(ctx: CanvasRenderingContext2D, o: Obstacle) {
    if (o.kind === "cone") {
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.moveTo(o.x + o.w / 2, o.y);
      ctx.lineTo(o.x + o.w, o.y + o.h);
      ctx.lineTo(o.x, o.y + o.h);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(o.x + 4, o.y + o.h * 0.55, o.w - 8, 4);
    } else if (o.kind === "oil") {
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(120,120,180,0.4)";
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2 - 4, o.y + o.h / 2 - 4, o.w / 3, o.h / 3, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // block
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? "#f8fafc" : "#dc2626";
        ctx.fillRect(o.x + (o.w / 4) * i, o.y, o.w / 4, o.h);
      }
    }
  }

  drawPowerup(ctx: CanvasRenderingContext2D, p: PowerUp) {
    ctx.save();
    ctx.translate(p.x + 16, p.y + 16);
    ctx.rotate((this.t / 300) % (Math.PI * 2));
    let color = "#facc15", label = "$";
    if (p.kind === "boost") { color = "#22d3ee"; label = "N"; }
    if (p.kind === "shield") { color = "#a78bfa"; label = "S"; }
    if (p.kind === "magnet") { color = "#f472b6"; label = "M"; }
    if (p.kind === "double") { color = "#4ade80"; label = "2x"; }
    if (p.kind === "slow") { color = "#fb923c"; label = "T"; }
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 14px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 1);
    ctx.restore();
  }

  drawCoin(ctx: CanvasRenderingContext2D, c: Coin) {
    ctx.save();
    ctx.translate(c.x + 11, c.y + 11);
    const pulse = 1 + Math.sin(this.t / 150) * 0.1;
    ctx.shadowColor = "#facc15"; ctx.shadowBlur = 10;
    ctx.fillStyle = "#facc15";
    ctx.beginPath(); ctx.arc(0, 0, 9 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#a16207";
    ctx.font = "bold 11px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("$", 0, 1);
    ctx.restore();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export { CARS, TRACKS };
export type { CarStats, TrackDef, TrackId };