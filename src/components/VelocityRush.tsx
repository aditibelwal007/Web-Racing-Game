import { useCallback, useEffect, useRef, useState } from "react";
import {
  CARS,
  TRACKS,
  DEFAULT_SAVE,
  ACHIEVEMENTS,
  PAINT_COLORS,
  NEON_COLORS,
  xpToLevel,
  getUpgrade,
  effectiveStats,
  upgradeCost,
  UPGRADE_MAX,
  refreshMissionsIfNeeded,
  type Mission,
  type SaveState,
  type TrackId,
} from "./velocity/data";
import { Game, CANVAS_W, CANVAS_H, type Mode, type RunResult } from "./velocity/game";
import { engineStart, engineStop, resume as resumeAudio, setSfxVolume, setMusicVolume, musicStart, musicStop, sfx } from "./velocity/audio";

const PROFILES_KEY = "vr:profiles:v1";

type ProfileStore = { active: string; profiles: Record<string, SaveState> };

type View = "menu" | "garage" | "tracks" | "modes" | "stats" | "achievements" | "leaderboard" | "settings" | "missions" | "upgrades" | "profiles" | "playing" | "paused" | "over";

function mergeSave(parsed: Partial<SaveState>): SaveState {
  return {
    ...DEFAULT_SAVE, ...parsed,
    stats: { ...DEFAULT_SAVE.stats, ...(parsed.stats || {}) },
    settings: { ...DEFAULT_SAVE.settings, ...(parsed.settings || {}) },
    keys: { ...DEFAULT_SAVE.keys, ...(parsed.keys || {}) },
    upgrades: { ...(parsed.upgrades || {}) },
    missions: parsed.missions || [],
  };
}

function loadProfiles(): ProfileStore {
  if (typeof window === "undefined") return { active: "Player 1", profiles: { "Player 1": DEFAULT_SAVE } };
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (raw) {
      const p = JSON.parse(raw) as ProfileStore;
      if (p.active && p.profiles && p.profiles[p.active]) return p;
    }
    const legacy = localStorage.getItem("vr:save:v3");
    if (legacy) {
      const parsed = JSON.parse(legacy);
      return { active: "Player 1", profiles: { "Player 1": mergeSave(parsed) } };
    }
  } catch { /* ignore */ }
  return { active: "Player 1", profiles: { "Player 1": DEFAULT_SAVE } };
}

function saveProfiles(s: ProfileStore) {
  try { localStorage.setItem(PROFILES_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export default function VelocityRush() {
  const [hydrated, setHydrated] = useState(false);
  const [store, setStore] = useState<ProfileStore>({ active: "Player 1", profiles: { "Player 1": DEFAULT_SAVE } });
  const [save, setSave] = useState<SaveState>(DEFAULT_SAVE);
  const [view, setView] = useState<View>("menu");
  const [mode, setMode] = useState<Mode>("endless");
  const [hud, setHud] = useState({ score: 0, coins: 0, speed: 0, time: 0, boost: 0, shield: 0, magnet: 0, double: 0, slow: 0 });
  const [lastResult, setLastResult] = useState<RunResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [rebinding, setRebinding] = useState<null | "left" | "right" | "pause">(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const s = loadProfiles();
    const active = s.profiles[s.active] ? s.active : Object.keys(s.profiles)[0];
    const merged = refreshMissionsIfNeeded(mergeSave(s.profiles[active]));
    setStore({ active, profiles: { ...s.profiles, [active]: merged } });
    setSave(merged);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const next: ProfileStore = { active: store.active, profiles: { ...store.profiles, [store.active]: save } };
    saveProfiles(next);
  }, [save, hydrated, store.active, store.profiles]);
  useEffect(() => { setSfxVolume(save.settings.sfx); }, [save.settings.sfx]);
  useEffect(() => { setMusicVolume(save.settings.music); }, [save.settings.music]);
  useEffect(() => {
    if (!hydrated) return;
    if (save.settings.music > 0) musicStart(); else musicStop();
  }, [hydrated, save.settings.music]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(t => (t === msg ? null : t)), 2400);
  }, []);

  const car = CARS.find(c => c.id === save.selectedCar) || CARS[0];
  const track = TRACKS.find(t => t.id === save.selectedTrack) || TRACKS[0];
  const level = xpToLevel(save.xp);
  const upgrade = getUpgrade(save, car.id);
  const eff = effectiveStats(car, upgrade);
  const dayLeft = (() => {
    const DAY = 24 * 60 * 60 * 1000;
    const diff = DAY - (Date.now() - save.dailyClaimedAt);
    return diff <= 0 ? 0 : diff;
  })();
  const canClaimDaily = dayLeft === 0;

  const claimDaily = () => {
    if (!canClaimDaily) return;
    sfx.unlock();
    setSave(s => ({ ...s, coins: s.coins + 250, dailyClaimedAt: Date.now() }));
    showToast("+250 daily reward");
  };

  const claimMission = (id: string) => {
    const m = save.missions.find(x => x.id === id);
    if (!m || !m.done || m.claimed) return;
    sfx.unlock();
    setSave(s => ({
      ...s,
      coins: s.coins + m.reward,
      missions: s.missions.map(x => x.id === id ? { ...x, claimed: true } : x),
    }));
    showToast(`+${m.reward} coins`);
  };

  const buyUpgrade = (kind: "engine" | "tires" | "nitro") => {
    const u = getUpgrade(save, car.id);
    if (u[kind] >= UPGRADE_MAX) return;
    const cost = upgradeCost(u[kind]);
    if (save.coins < cost) { showToast("Not enough coins"); return; }
    sfx.unlock();
    setSave(s => ({
      ...s,
      coins: s.coins - cost,
      upgrades: { ...s.upgrades, [car.id]: { ...getUpgrade(s, car.id), [kind]: getUpgrade(s, car.id)[kind] + 1 } },
    }));
  };

  const finishRun = useCallback((r: RunResult) => {
    engineStop();
    setLastResult(r);
    setView("over");
    setSave(prev => {
      const xpGain = Math.floor(r.score / 3) + r.coins * 2;
      // mission progress
      const missions = prev.missions.map(m => {
        if (m.claimed) return m;
        let inc = 0;
        if (m.kind === "coins") inc = r.coins;
        else if (m.kind === "distance") inc = r.distance;
        else if (m.kind === "score") inc = r.score;
        else if (m.kind === "races") inc = 1;
        const progress = Math.min(m.goal, m.kind === "races" ? m.progress + inc : Math.max(m.progress, inc));
        return { ...m, progress, done: progress >= m.goal };
      });
      const next: SaveState = {
        ...prev,
        coins: prev.coins + r.coins,
        xp: prev.xp + xpGain,
        stats: {
          races: prev.stats.races + 1,
          totalCoins: prev.stats.totalCoins + r.coins,
          totalDistance: prev.stats.totalDistance + r.distance,
          bestScore: Math.max(prev.stats.bestScore, r.score),
          topSpeed: Math.max(prev.stats.topSpeed, r.topSpeed),
        },
        missions,
        leaderboard: [...prev.leaderboard, { name: "You", score: r.score, car: r.car, track: r.track, date: Date.now() }]
          .sort((a, b) => b.score - a.score).slice(0, 10),
      };
      // achievements
      const newlyUnlocked: string[] = [];
      for (const a of ACHIEVEMENTS) {
        if (!next.achievements.includes(a.id) && a.check(next)) {
          next.achievements = [...next.achievements, a.id];
          newlyUnlocked.push(a.name);
        }
      }
      if (newlyUnlocked.length) {
        sfx.unlock();
        setTimeout(() => showToast(`Achievement: ${newlyUnlocked.join(", ")}`), 500);
      }
      return next;
    });
  }, [showToast]);

  const startRun = useCallback(() => {
    resumeAudio();
    engineStart();
    setLastResult(null);
    setHud({ score: 0, coins: 0, speed: 0, time: mode === "timetrial" ? 60000 : 0, boost: 0, shield: 0, magnet: 0, double: 0, slow: 0 });
    setView("playing");
    const paint = save.paint[car.id] || car.color;
    const neon = save.neon[car.id] ?? null;
    const u = getUpgrade(save, car.id);
    const e = effectiveStats(car, u);
    const tunedCar = { ...car, speed: e.speed, accel: e.accel, handling: e.handling };
    gameRef.current = new Game({
      car: tunedCar, track, mode, paint, neon, nitroMult: e.nitroMult, difficulty: save.difficulty,
      onEnd: finishRun,
      onHudChange: setHud,
    });
  }, [car, track, mode, save, finishRun]);

  // main loop
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    let last = performance.now();
    let fpsFrames = 0, fpsAccum = 0, fpsLast = last;
    const loop = (now: number) => {
      const dt = Math.min(50, now - last); last = now;
      const g = gameRef.current;
      if (g && view === "playing") g.update(dt);
      if (g) g.draw(ctx);
      else {
        // idle draw
        ctx.fillStyle = track.sky; ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = track.road; ctx.fillRect((CANVAS_W - 480) / 2, 0, 480, CANVAS_H);
      }
      fpsFrames++; fpsAccum += dt;
      if (now - fpsLast > 500) {
        setFps(Math.round(1000 / Math.max(1, fpsAccum / fpsFrames)));
        fpsFrames = 0; fpsAccum = 0; fpsLast = now;
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [view, track]);

  // input
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (rebinding) return;
      const g = gameRef.current;
      if (view !== "playing") return;
      const k = save.keys;
      if (e.key === k.left || e.key.toLowerCase() === "a") g?.setLane(-1);
      else if (e.key === k.right || e.key.toLowerCase() === "d") g?.setLane(1);
      else if (e.key === k.pause || e.key === "p" || e.key === "P") {
        if (g) g.paused = true;
        setView("paused");
      }
    };
    window.addEventListener("keydown", kd);
    return () => window.removeEventListener("keydown", kd);
  }, [view, save.keys, rebinding]);

  useEffect(() => {
    if (!rebinding) return;
    const cap = (e: KeyboardEvent) => {
      e.preventDefault();
      const key = e.key;
      setSave(s => ({ ...s, keys: { ...s.keys, [rebinding]: key } }));
      setRebinding(null);
    };
    window.addEventListener("keydown", cap, { once: true });
    return () => window.removeEventListener("keydown", cap);
  }, [rebinding]);

  // touch
  useEffect(() => {
    const c = canvasRef.current; if (!c) return;
    let sx = 0, sy = 0;
    const ts = (e: TouchEvent) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; };
    const te = (e: TouchEvent) => {
      if (view !== "playing") return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy)) gameRef.current?.setLane(dx < 0 ? -1 : 1);
    };
    c.addEventListener("touchstart", ts, { passive: true });
    c.addEventListener("touchend", te, { passive: true });
    return () => { c.removeEventListener("touchstart", ts); c.removeEventListener("touchend", te); };
  }, [view]);

  // helpers
  const buyCar = (id: string) => {
    const c = CARS.find(x => x.id === id); if (!c) return;
    if (save.owned.includes(id)) { setSave(s => ({ ...s, selectedCar: id })); sfx.click(); return; }
    if (save.coins < c.price) { showToast("Not enough coins"); return; }
    sfx.unlock();
    setSave(s => ({ ...s, coins: s.coins - c.price, owned: [...s.owned, id], selectedCar: id }));
    showToast(`Unlocked ${c.name}`);
  };

  const applyPaint = (color: string) => {
    setSave(s => ({ ...s, paint: { ...s.paint, [car.id]: color } }));
  };
  const applyNeon = (color: string | null) => {
    setSave(s => ({ ...s, neon: { ...s.neon, [car.id]: color } }));
  };

  const resetSave = () => {
    if (!confirm("Reset all progress?")) return;
    setSave({ ...DEFAULT_SAVE, keys: save.keys, settings: save.settings }); showToast("Progress reset");
  };

  const switchProfile = (name: string) => {
    if (!store.profiles[name]) return;
    const next: ProfileStore = { active: name, profiles: { ...store.profiles, [store.active]: save } };
    saveProfiles(next);
    setStore(next);
    setSave(refreshMissionsIfNeeded(mergeSave(next.profiles[name])));
    showToast(`Loaded ${name}`);
  };
  const createProfile = () => {
    const name = prompt("Profile name?")?.trim();
    if (!name) return;
    if (store.profiles[name]) { showToast("Name taken"); return; }
    const next: ProfileStore = { active: name, profiles: { ...store.profiles, [store.active]: save, [name]: DEFAULT_SAVE } };
    saveProfiles(next);
    setStore(next);
    setSave(DEFAULT_SAVE);
    showToast(`Created ${name}`);
  };
  const deleteProfile = (name: string) => {
    if (Object.keys(store.profiles).length <= 1) { showToast("Need at least 1"); return; }
    if (!confirm(`Delete "${name}"?`)) return;
    const rest = { ...store.profiles };
    delete rest[name];
    const nextActive = store.active === name ? Object.keys(rest)[0] : store.active;
    const next: ProfileStore = { active: nextActive, profiles: rest };
    saveProfiles(next);
    setStore(next);
    if (store.active === name) setSave(refreshMissionsIfNeeded(mergeSave(rest[nextActive])));
  };
  const toggleFullscreen = () => {
    const el = wrapRef.current; if (!el) return;
    if (!document.fullscreenElement) el.requestFullscreen?.().catch(() => { /* ignore */ });
    else document.exitFullscreen?.().catch(() => { /* ignore */ });
  };

  // ---- UI ----
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center py-4 px-3">
      <header className="w-full max-w-3xl flex items-center justify-between mb-3">
        <h1 className="text-xl md:text-2xl font-black tracking-tight">
          <span className="text-primary">VELOCITY</span> RUSH
        </h1>
        {hydrated && (
          <div className="flex items-center gap-3 text-xs md:text-sm">
            <span className="px-2 py-1 rounded bg-secondary hidden sm:inline">👤 {store.active}</span>
            <span className="px-2 py-1 rounded bg-secondary">Lv {level.level}</span>
            <span className="px-2 py-1 rounded bg-secondary">🪙 {save.coins}</span>
          </div>
        )}
      </header>

      <div
        ref={wrapRef}
        className="relative rounded-xl overflow-hidden border border-border shadow-2xl"
        style={{ width: "min(720px, 94vw)", aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="block w-full h-full touch-none"
        />

        {view === "playing" && <PlayingHud hud={hud} mode={mode} onPause={() => { if (gameRef.current) gameRef.current.paused = true; setView("paused"); }} onLeft={() => gameRef.current?.setLane(-1)} onRight={() => gameRef.current?.setLane(1)} />}
        {save.settings.showFps && <div className="absolute top-2 left-1/2 -translate-x-1/2 text-[10px] font-mono bg-black/60 text-lime-400 px-2 py-0.5 rounded pointer-events-none z-10">{fps} FPS</div>}

        {view === "menu" && hydrated && (
          <Overlay>
            <h2 className="text-3xl md:text-4xl font-black mb-1">Velocity Rush</h2>
            <p className="text-muted-foreground text-sm mb-6">Weave, dodge, collect. Rain, cones, oil — good luck.</p>
            <div className="grid grid-cols-2 gap-2 w-full max-w-xs">
              <MenuBtn primary onClick={() => { sfx.click(); startRun(); }}>Race Now</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("garage"); }}>Garage</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("tracks"); }}>Tracks</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("modes"); }}>Modes</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("upgrades"); }}>Upgrades</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("missions"); }}>
                Missions{save.missions.some(m => m.done && !m.claimed) ? " ●" : ""}
              </MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("achievements"); }}>Achievements</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("stats"); }}>Stats</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("leaderboard"); }}>Leaderboard</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("settings"); }}>Settings</MenuBtn>
              <MenuBtn onClick={() => { sfx.click(); setView("profiles"); }}>Profiles</MenuBtn>
            </div>
            <button
              onClick={claimDaily}
              disabled={!canClaimDaily}
              className={`mt-4 px-4 py-2 rounded-lg text-sm font-bold ${canClaimDaily ? "bg-accent text-accent-foreground hover:opacity-90" : "bg-secondary text-muted-foreground cursor-not-allowed"}`}
            >
              {canClaimDaily ? "🎁 Claim daily +250" : `Daily in ${formatDuration(dayLeft)}`}
            </button>
            <div className="mt-5 text-xs text-muted-foreground">
              Car: <span className="text-foreground">{car.name}</span> · Track: <span className="text-foreground">{track.name}</span> · Mode: <span className="text-foreground">{mode === "endless" ? "Endless" : "Time Trial"}</span>
            </div>
          </Overlay>
        )}

        {view === "upgrades" && (
          <Overlay scroll>
            <PanelHeader title={`Upgrades · ${car.name}`} onBack={() => setView("menu")} />
            <div className="text-xs text-muted-foreground mb-3">Effective: SPD {eff.speed.toFixed(1)} · ACC {eff.accel.toFixed(1)} · HND {eff.handling.toFixed(1)} · NIT ×{eff.nitroMult.toFixed(2)}</div>
            <div className="w-full space-y-3">
              {(["engine", "tires", "nitro"] as const).map(k => {
                const lvl = upgrade[k];
                const maxed = lvl >= UPGRADE_MAX;
                const cost = maxed ? 0 : upgradeCost(lvl);
                const label = k === "engine" ? "Engine (Speed/Accel)" : k === "tires" ? "Tires (Handling)" : "Nitro (Boost duration)";
                return (
                  <div key={k} className="rounded-lg border border-border bg-secondary/30 p-3 text-left">
                    <div className="flex items-center justify-between mb-2">
                      <div className="font-bold text-sm">{label}</div>
                      <div className="text-xs text-muted-foreground">Lv {lvl}/{UPGRADE_MAX}</div>
                    </div>
                    <div className="flex gap-1 mb-2">
                      {Array.from({ length: UPGRADE_MAX }).map((_, i) => (
                        <div key={i} className={`flex-1 h-2 rounded ${i < lvl ? "bg-primary" : "bg-muted"}`} />
                      ))}
                    </div>
                    <button
                      onClick={() => buyUpgrade(k)}
                      disabled={maxed || save.coins < cost}
                      className={`w-full py-1.5 rounded text-sm font-semibold ${maxed ? "bg-secondary text-muted-foreground" : save.coins >= cost ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground"}`}
                    >
                      {maxed ? "Maxed" : `Upgrade · 🪙 ${cost}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </Overlay>
        )}

        {view === "missions" && (
          <Overlay scroll>
            <PanelHeader title="Daily Missions" onBack={() => setView("menu")} />
            <div className="text-xs text-muted-foreground mb-3">Refresh in {formatDuration(Math.max(0, 24 * 3600 * 1000 - (Date.now() - save.missionsResetAt)))}</div>
            <div className="w-full space-y-2">
              {save.missions.map(m => <MissionRow key={m.id} m={m} onClaim={() => claimMission(m.id)} />)}
            </div>
          </Overlay>
        )}

        {view === "garage" && (
          <Overlay scroll>
            <PanelHeader title="Garage" onBack={() => setView("menu")} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              {CARS.map(c => {
                const owned = save.owned.includes(c.id);
                const selected = save.selectedCar === c.id;
                const paint = save.paint[c.id] || c.color;
                return (
                  <div key={c.id} className={`rounded-lg border p-3 text-left ${selected ? "border-primary bg-secondary/60" : "border-border bg-secondary/30"}`}>
                    <div className="flex items-center gap-3">
                      <CarPreview color={paint} neon={save.neon[c.id] ?? null} locked={!owned} />
                      <div className="flex-1 min-w-0">
                        <div className="font-bold truncate">{c.name}</div>
                        <StatBar label="SPD" v={c.speed} />
                        <StatBar label="ACC" v={c.accel} />
                        <StatBar label="HND" v={c.handling} />
                      </div>
                    </div>
                    <button
                      onClick={() => buyCar(c.id)}
                      className={`mt-2 w-full py-1.5 rounded text-sm font-semibold ${owned ? (selected ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground") : "bg-accent text-accent-foreground"}`}
                    >
                      {owned ? (selected ? "Selected" : "Select") : `Buy · 🪙 ${c.price}`}
                    </button>
                  </div>
                );
              })}
            </div>
            <button onClick={() => { sfx.click(); setView("upgrades"); }} className="mt-4 w-full py-2 rounded bg-accent text-accent-foreground font-bold text-sm">Tune {car.name} →</button>
            <div className="w-full mt-5">
              <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">Paint · {car.name}</div>
              <div className="flex flex-wrap gap-2">
                {PAINT_COLORS.map(c => (
                  <button key={c} onClick={() => applyPaint(c)} className={`w-8 h-8 rounded-md border-2 ${((save.paint[car.id] || car.color) === c) ? "border-primary scale-110" : "border-transparent"}`} style={{ backgroundColor: c }} aria-label={`Paint ${c}`} />
                ))}
              </div>
              <div className="text-xs uppercase tracking-widest text-muted-foreground mt-4 mb-2">Neon underglow</div>
              <div className="flex flex-wrap gap-2 items-center">
                <button onClick={() => applyNeon(null)} className={`w-8 h-8 rounded-md border-2 bg-secondary text-xs ${!save.neon[car.id] ? "border-primary" : "border-transparent"}`}>Off</button>
                {NEON_COLORS.map(c => (
                  <button key={c} onClick={() => applyNeon(c)} className={`w-8 h-8 rounded-md border-2 ${(save.neon[car.id] === c) ? "border-primary scale-110" : "border-transparent"}`} style={{ backgroundColor: c, boxShadow: `0 0 12px ${c}` }} aria-label={`Neon ${c}`} />
                ))}
              </div>
            </div>
          </Overlay>
        )}

        {view === "tracks" && (
          <Overlay scroll>
            <PanelHeader title="Tracks" onBack={() => setView("menu")} />
            <div className="grid grid-cols-1 gap-3 w-full">
              {TRACKS.map(t => (
                <button
                  key={t.id}
                  onClick={() => { sfx.click(); setSave(s => ({ ...s, selectedTrack: t.id as TrackId })); }}
                  className={`text-left rounded-lg border p-3 flex items-center gap-3 ${save.selectedTrack === t.id ? "border-primary bg-secondary/60" : "border-border bg-secondary/30"}`}
                >
                  <div className="w-16 h-12 rounded" style={{ background: `linear-gradient(180deg, ${t.sky}, ${t.road})` }} />
                  <div className="flex-1">
                    <div className="font-bold">{t.name}</div>
                    <div className="text-xs text-muted-foreground">Weather: {t.weather === "sun" ? "Sunny" : t.weather === "rain" ? "Rain" : "Night"}</div>
                  </div>
                  {save.selectedTrack === t.id && <span className="text-xs text-primary font-bold">SELECTED</span>}
                </button>
              ))}
            </div>
          </Overlay>
        )}

        {view === "modes" && (
          <Overlay>
            <PanelHeader title="Modes" onBack={() => setView("menu")} />
            <div className="grid grid-cols-1 gap-3 w-full max-w-sm">
              <ModeBtn selected={mode === "endless"} onClick={() => { setMode("endless"); sfx.click(); }} title="Endless" desc="Survive as long as possible" />
              <ModeBtn selected={mode === "timetrial"} onClick={() => { setMode("timetrial"); sfx.click(); }} title="Time Trial" desc="Score as high as you can in 60s" />
            </div>
          </Overlay>
        )}

        {view === "achievements" && (
          <Overlay scroll>
            <PanelHeader title="Achievements" onBack={() => setView("menu")} />
            <div className="grid grid-cols-1 gap-2 w-full">
              {ACHIEVEMENTS.map(a => {
                const got = save.achievements.includes(a.id);
                return (
                  <div key={a.id} className={`rounded-lg border p-3 flex items-center gap-3 ${got ? "border-primary bg-secondary/60" : "border-border bg-secondary/20 opacity-60"}`}>
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg ${got ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{got ? "★" : "?"}</div>
                    <div className="flex-1">
                      <div className="font-bold text-sm">{a.name}</div>
                      <div className="text-xs text-muted-foreground">{a.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Overlay>
        )}

        {view === "stats" && (
          <Overlay>
            <PanelHeader title="Stats" onBack={() => setView("menu")} />
            <div className="grid grid-cols-2 gap-3 w-full text-sm">
              <Stat label="Level" v={level.level} />
              <Stat label="XP" v={`${level.into}/${level.need}`} />
              <Stat label="Races" v={save.stats.races} />
              <Stat label="Best Score" v={save.stats.bestScore} />
              <Stat label="Total Coins" v={save.stats.totalCoins} />
              <Stat label="Distance" v={`${(save.stats.totalDistance / 1000).toFixed(1)} km`} />
              <Stat label="Top Speed" v={save.stats.topSpeed} />
              <Stat label="Cars" v={`${save.owned.length}/${CARS.length}`} />
            </div>
          </Overlay>
        )}

        {view === "leaderboard" && (
          <Overlay scroll>
            <PanelHeader title="Leaderboard" onBack={() => setView("menu")} />
            <div className="w-full text-sm">
              {save.leaderboard.length === 0 && <div className="text-muted-foreground text-center py-6">No runs yet</div>}
              {save.leaderboard.map((row, i) => (
                <div key={i} className="flex items-center justify-between py-2 border-b border-border/60">
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-right font-bold text-primary">{i + 1}</span>
                    <span>{row.name}</span>
                    <span className="text-xs text-muted-foreground">{CARS.find(c => c.id === row.car)?.name} · {TRACKS.find(t => t.id === row.track)?.name}</span>
                  </div>
                  <span className="font-mono font-bold">{row.score}</span>
                </div>
              ))}
            </div>
          </Overlay>
        )}

        {view === "settings" && (
          <Overlay>
            <PanelHeader title="Settings" onBack={() => setView("menu")} />
            <div className="w-full space-y-4 text-sm text-left">
              <div>
                <label className="flex justify-between mb-1"><span>SFX volume</span><span>{Math.round(save.settings.sfx * 100)}%</span></label>
                <input type="range" min={0} max={1} step={0.05} value={save.settings.sfx} onChange={e => setSave(s => ({ ...s, settings: { ...s.settings, sfx: Number(e.target.value) } }))} className="w-full" />
              </div>
              <div>
                <label className="flex justify-between mb-1"><span>Music volume</span><span>{Math.round(save.settings.music * 100)}%</span></label>
                <input type="range" min={0} max={1} step={0.05} value={save.settings.music} onChange={e => setSave(s => ({ ...s, settings: { ...s.settings, music: Number(e.target.value) } }))} className="w-full" />
              </div>
              <div>
                <div className="mb-1">Difficulty</div>
                <div className="grid grid-cols-3 gap-2">
                  {(["easy", "normal", "hard"] as const).map(d => (
                    <button key={d} onClick={() => setSave(s => ({ ...s, difficulty: d }))} className={`py-1.5 rounded text-xs font-bold capitalize ${save.difficulty === d ? "bg-primary text-primary-foreground" : "bg-secondary"}`}>{d}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1">Key bindings</div>
                <div className="space-y-1.5">
                  {(["left", "right", "pause"] as const).map(k => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="capitalize">{k}</span>
                      <button onClick={() => setRebinding(k)} className={`px-3 py-1 rounded font-mono text-xs ${rebinding === k ? "bg-accent text-accent-foreground animate-pulse" : "bg-secondary"}`}>
                        {rebinding === k ? "Press a key…" : save.keys[k]}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={save.settings.showFps} onChange={e => setSave(s => ({ ...s, settings: { ...s.settings, showFps: e.target.checked } }))} />
                Show FPS
              </label>
              <button onClick={toggleFullscreen} className="w-full py-2 rounded bg-secondary font-semibold">Toggle fullscreen</button>
              <button onClick={resetSave} className="w-full py-2 rounded bg-destructive text-destructive-foreground font-semibold">Reset progress</button>
            </div>
          </Overlay>
        )}

        {view === "profiles" && (
          <Overlay scroll>
            <PanelHeader title="Profiles" onBack={() => setView("menu")} />
            <div className="w-full space-y-2">
              {Object.keys(store.profiles).map(name => {
                const p = store.profiles[name];
                const active = name === store.active;
                return (
                  <div key={name} className={`rounded-lg border p-3 flex items-center gap-3 ${active ? "border-primary bg-secondary/60" : "border-border bg-secondary/30"}`}>
                    <div className="flex-1 text-left">
                      <div className="font-bold">{name}{active && <span className="ml-2 text-xs text-primary">ACTIVE</span>}</div>
                      <div className="text-xs text-muted-foreground">Lv {xpToLevel(p.xp || 0).level} · 🪙 {p.coins || 0} · {(p.owned || []).length} cars</div>
                    </div>
                    {!active && <button onClick={() => switchProfile(name)} className="px-2 py-1 rounded bg-accent text-accent-foreground text-xs font-bold">Load</button>}
                    <button onClick={() => deleteProfile(name)} className="px-2 py-1 rounded bg-destructive text-destructive-foreground text-xs font-bold">Delete</button>
                  </div>
                );
              })}
              <button onClick={createProfile} className="w-full py-2 rounded bg-primary text-primary-foreground font-bold text-sm">+ New profile</button>
            </div>
          </Overlay>
        )}

        {view === "paused" && (
          <Overlay>
            <h2 className="text-3xl font-black mb-4">Paused</h2>
            <div className="flex flex-col gap-2 w-full max-w-xs">
              <MenuBtn primary onClick={() => { if (gameRef.current) gameRef.current.paused = false; setView("playing"); }}>Resume</MenuBtn>
              <MenuBtn onClick={() => { engineStop(); gameRef.current = null; setView("menu"); }}>Quit to menu</MenuBtn>
            </div>
          </Overlay>
        )}

        {view === "over" && lastResult && (
          <Overlay>
            <h2 className="text-2xl font-black mb-1">{lastResult.crashed ? "Crashed!" : "Time's up"}</h2>
            <div className="text-4xl font-black text-primary mb-3">{lastResult.score}</div>
            <div className="grid grid-cols-2 gap-2 text-sm w-full max-w-xs mb-4">
              <Stat label="Coins" v={lastResult.coins} />
              <Stat label="Distance" v={`${(lastResult.distance / 1000).toFixed(2)} km`} />
              <Stat label="Top speed" v={lastResult.topSpeed} />
              <Stat label="+XP" v={Math.floor(lastResult.score / 3) + lastResult.coins * 2} />
            </div>
            <div className="flex flex-col gap-2 w-full max-w-xs">
              <MenuBtn primary onClick={startRun}>Race again</MenuBtn>
              <MenuBtn onClick={() => setView("menu")}>Main menu</MenuBtn>
            </div>
          </Overlay>
        )}

        {toast && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground px-3 py-1.5 rounded-md text-sm font-semibold shadow-lg animate-fade-in">
            {toast}
          </div>
        )}
      </div>

      <footer className="mt-4 text-xs text-muted-foreground text-center max-w-md">
        Arrows or A/D to steer · P to pause · Swipe on mobile · Nitro, shield, magnet, 2x coins, slow-mo
      </footer>
    </div>
  );
}

function Overlay({ children, scroll }: { children: React.ReactNode; scroll?: boolean }) {
  return (
    <div className={`absolute inset-0 flex flex-col items-center ${scroll ? "justify-start overflow-y-auto" : "justify-center"} text-center bg-background/90 backdrop-blur-sm p-4 md:p-6`}>
      <div className="w-full max-w-md flex flex-col items-center">{children}</div>
    </div>
  );
}

function PanelHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center justify-between w-full mb-3">
      <button onClick={onBack} className="text-sm text-muted-foreground hover:text-foreground">← Back</button>
      <h2 className="text-lg font-black">{title}</h2>
      <span className="w-10" />
    </div>
  );
}

function MenuBtn({ children, onClick, primary }: { children: React.ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <button onClick={onClick} className={`py-2.5 px-3 rounded-lg font-bold text-sm transition ${primary ? "bg-primary text-primary-foreground hover:opacity-90" : "bg-secondary text-foreground hover:bg-secondary/70"}`}>
      {children}
    </button>
  );
}

function Stat({ label, v }: { label: string; v: number | string }) {
  return (
    <div className="rounded-md bg-secondary/60 px-3 py-2 text-left">
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="font-mono font-bold">{v}</div>
    </div>
  );
}

function StatBar({ label, v }: { label: string; v: number }) {
  return (
    <div className="flex items-center gap-2 text-[10px]">
      <span className="w-8 text-muted-foreground">{label}</span>
      <div className="flex-1 h-1.5 bg-muted rounded overflow-hidden">
        <div className="h-full bg-primary" style={{ width: `${v * 10}%` }} />
      </div>
    </div>
  );
}

function ModeBtn({ selected, onClick, title, desc }: { selected: boolean; onClick: () => void; title: string; desc: string }) {
  return (
    <button onClick={onClick} className={`text-left rounded-lg border p-3 ${selected ? "border-primary bg-secondary/60" : "border-border bg-secondary/30"}`}>
      <div className="font-bold">{title}</div>
      <div className="text-xs text-muted-foreground">{desc}</div>
    </button>
  );
}

function CarPreview({ color, neon, locked }: { color: string; neon: string | null; locked: boolean }) {
  return (
    <div className="relative w-12 h-16 shrink-0 flex items-center justify-center">
      <div
        className="w-10 h-14 rounded-md relative"
        style={{ backgroundColor: color, boxShadow: neon ? `0 0 12px ${neon}, 0 0 4px ${neon}` : undefined }}
      >
        <div className="absolute left-1 right-1 top-2 h-3 rounded-sm bg-slate-900/70" />
        <div className="absolute left-1 right-1 bottom-2 h-2.5 rounded-sm bg-slate-900/70" />
      </div>
      {locked && <div className="absolute inset-0 flex items-center justify-center bg-black/60 rounded-md text-lg">🔒</div>}
    </div>
  );
}

function formatDuration(ms: number) {
  if (ms <= 0) return "0s";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function MissionRow({ m, onClaim }: { m: Mission; onClaim: () => void }) {
  const pct = Math.min(100, (m.progress / m.goal) * 100);
  return (
    <div className={`rounded-lg border p-3 text-left ${m.claimed ? "border-border bg-secondary/20 opacity-60" : m.done ? "border-primary bg-secondary/60" : "border-border bg-secondary/30"}`}>
      <div className="flex items-center justify-between mb-1">
        <div className="text-sm font-bold">{m.desc}</div>
        <div className="text-xs text-muted-foreground">🪙 {m.reward}</div>
      </div>
      <div className="h-1.5 bg-muted rounded overflow-hidden mb-2">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{Math.floor(m.progress)}/{m.goal}</span>
        <button
          onClick={onClaim}
          disabled={!m.done || m.claimed}
          className={`px-2 py-1 rounded font-semibold ${m.claimed ? "bg-secondary text-muted-foreground" : m.done ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground"}`}
        >
          {m.claimed ? "Claimed" : m.done ? "Claim" : "In progress"}
        </button>
      </div>
    </div>
  );
}

function PlayingHud({ hud, mode, onPause, onLeft, onRight }: {
  hud: { score: number; coins: number; speed: number; time: number; boost: number; shield: number; magnet: number; double: number; slow: number };
  mode: Mode;
  onPause: () => void; onLeft: () => void; onRight: () => void;
}) {
  const timeStr = mode === "timetrial" ? `${Math.max(0, hud.time / 1000).toFixed(1)}s` : `${(hud.time / 1000).toFixed(0)}s`;
  const badges = [
    hud.boost > 0 && { c: "bg-cyan-500 text-slate-900", t: `NITRO ${(hud.boost / 1000).toFixed(1)}s` },
    hud.shield > 0 && { c: "bg-violet-500 text-white", t: `SHIELD ${(hud.shield / 1000).toFixed(1)}s` },
    hud.magnet > 0 && { c: "bg-pink-500 text-white", t: `MAGNET ${(hud.magnet / 1000).toFixed(1)}s` },
    hud.double > 0 && { c: "bg-green-500 text-slate-900", t: `2X ${(hud.double / 1000).toFixed(1)}s` },
    hud.slow > 0 && { c: "bg-orange-500 text-slate-900", t: `SLOW ${(hud.slow / 1000).toFixed(1)}s` },
  ].filter(Boolean) as { c: string; t: string }[];

  return (
    <>
      <div className="absolute top-2 left-2 right-2 flex items-start justify-between pointer-events-none">
        <div className="text-white font-bold text-sm space-y-0.5">
          <div>Score <span className="text-primary">{hud.score}</span></div>
          <div>🪙 {hud.coins}</div>
        </div>
        <div className="text-white text-right font-bold text-sm space-y-0.5">
          <div>{hud.speed} km/h</div>
          <div className="text-muted-foreground">{timeStr}</div>
        </div>
      </div>
      <div className="absolute top-14 left-1/2 -translate-x-1/2 flex gap-1 pointer-events-none">
        {badges.map((b, i) => (
          <span key={i} className={`px-2 py-0.5 rounded text-[10px] font-bold ${b.c}`}>{b.t}</span>
        ))}
      </div>
      <button onClick={onPause} aria-label="Pause" className="absolute top-2 right-2 md:hidden opacity-0 pointer-events-auto">P</button>
      <button onClick={onPause} className="absolute top-14 right-2 bg-secondary/80 text-foreground rounded-md px-3 py-1 text-xs font-bold">II</button>
      <div className="absolute bottom-3 left-3 right-3 flex justify-between md:hidden pointer-events-none">
        <button onClick={onLeft} className="pointer-events-auto w-16 h-16 rounded-full bg-secondary/70 backdrop-blur text-2xl font-bold active:bg-primary active:text-primary-foreground">◀</button>
        <button onClick={onRight} className="pointer-events-auto w-16 h-16 rounded-full bg-secondary/70 backdrop-blur text-2xl font-bold active:bg-primary active:text-primary-foreground">▶</button>
      </div>
    </>
  );
}