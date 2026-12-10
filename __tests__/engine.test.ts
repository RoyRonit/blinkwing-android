import { flap, makeGame, reset, step } from '../src/engine';
import { feed, makeBlink } from '../src/blink';

test('bird falls and crashes into the ground without flaps', () => {
  const g = makeGame(900);
  reset(g);
  flap(g, 0);
  expect(g.mode).toBe('play');
  let t = 0;
  for (let i = 0; i < 400 && g.mode === 'play'; i++) step(g, 1 / 60, (t += 16), () => 0.5);
  expect(g.mode).toBe('dead');
});

test('flapping through the middle scores points', () => {
  const g = makeGame(900);
  reset(g);
  let t = 0;
  flap(g, t);
  for (let i = 0; i < 60 * 12; i++) {
    t += 1000 / 60;
    // keep the bird near the gap centre (rnd 0.5 => gap at middle of play area)
    const gapMid = 160 + 0.5 * (g.ground - 320);
    if (g.birdY > gapMid + 20 && g.birdV > 0) flap(g, t);
    step(g, 1 / 60, t, () => 0.5);
  }
  expect(g.mode).toBe('play');
  expect(g.score).toBeGreaterThan(3);
});

test('one blink = one flap, with calibration first', () => {
  const b = makeBlink(0);
  let t = 0;
  for (; t < 2100; t += 50) feed(b, 0.05, t); // open eyes
  expect(b.calibrated).toBe(true);
  let flaps = 0;
  const run = (v: number, ms: number) => {
    for (const end = t + ms; t < end; t += 33) if (feed(b, v, t) === 'blink') flaps++;
  };
  run(0.9, 150); // shut
  run(0.05, 300); // open
  run(0.9, 150); // shut again
  run(0.05, 300);
  expect(flaps).toBe(2);
});
