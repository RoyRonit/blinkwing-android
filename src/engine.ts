// Blinkwing game rules, ported from the web version (same numbers, same feel).
// Logical world is 720 units wide; height follows the phone's top half.

export const W = 720;
export const BIRD_X = 180;
export const BIRD_R = 22;
export const TOTEM_W = 96;
export const GAP_H = 250;
export const SPEED = 180;
export const GRAVITY = 1400;
export const FLAP_V = -470;
export const MAX_FALL = 720;

export type Mode = 'idle' | 'ready' | 'play' | 'dead';
export type Totem = { x: number; gap: number; passed: boolean };

export type Game = {
  mode: Mode;
  gh: number; // height of the game half in world units
  ground: number;
  birdY: number;
  birdV: number;
  totems: Totem[];
  score: number;
  best: number;
  deadAt: number;
  wingAt: number;
  scroll: number;
};

export function makeGame(gh: number): Game {
  const g = Math.max(560, gh);
  return {
    mode: 'idle',
    gh: g,
    ground: g - 56,
    birdY: g * 0.45,
    birdV: 0,
    totems: [],
    score: 0,
    best: 0,
    deadAt: 0,
    wingAt: 0,
    scroll: 0,
  };
}

export function reset(g: Game) {
  g.birdY = g.gh * 0.45;
  g.birdV = 0;
  g.totems = [];
  g.score = 0;
  g.mode = 'ready';
}

export function flap(g: Game, now: number) {
  if (g.mode === 'idle') return;
  if (g.mode === 'dead') {
    if (now - g.deadAt > 700) reset(g);
    return;
  }
  if (g.mode === 'ready') g.mode = 'play';
  g.birdV = FLAP_V;
  g.wingAt = now;
}

function die(g: Game, now: number) {
  if (g.mode !== 'play') return;
  g.mode = 'dead';
  g.deadAt = now;
  g.best = Math.max(g.best, g.score);
}

export function step(g: Game, dt: number, now: number, rnd: () => number = Math.random) {
  if (g.mode !== 'dead') g.scroll += SPEED * dt;
  if (g.mode === 'ready' || g.mode === 'idle') {
    g.birdY = g.gh * 0.45 + Math.sin(now / 300) * 10;
    g.birdV = 0;
    return;
  }
  const floor = g.ground - 26;
  if (g.mode === 'dead') {
    if (g.birdY < floor) {
      g.birdV += GRAVITY * dt;
      g.birdY = Math.min(floor, g.birdY + g.birdV * dt);
    }
    return;
  }
  g.birdV = Math.min(g.birdV + GRAVITY * dt, MAX_FALL);
  g.birdY += g.birdV * dt;
  if (g.birdY < 26) {
    g.birdY = 26;
    g.birdV = 0;
  }
  if (g.birdY > floor) {
    g.birdY = floor;
    die(g, now);
  }
  const last = g.totems[g.totems.length - 1];
  if (!last || last.x < W - 310) {
    g.totems.push({ x: W + 40, gap: 160 + rnd() * (g.ground - 320), passed: false });
  }
  for (const t of g.totems) {
    t.x -= SPEED * dt;
    if (!t.passed && t.x + 48 < BIRD_X) {
      t.passed = true;
      g.score++;
    }
    const top = t.gap - GAP_H / 2 + 18; // a little forgiving, like the web game
    const bot = t.gap + GAP_H / 2 - 18;
    const overlapX = BIRD_X + BIRD_R > t.x && BIRD_X - BIRD_R < t.x + TOTEM_W;
    if (overlapX && (g.birdY - BIRD_R < top || g.birdY + BIRD_R > bot)) die(g, now);
  }
  g.totems = g.totems.filter(t => t.x > -140);
}
