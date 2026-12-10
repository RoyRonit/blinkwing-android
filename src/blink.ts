// Turns a stream of "eyes closed" scores (0 = wide open, 1 = shut) into blinks.
// First 2 s learn your open-eye baseline, then a hysteresis band + debounce
// makes one blink = one flap. Same thresholds as the web version.

export type BlinkState = {
  calibrated: boolean;
  calibEnd: number;
  samples: number[];
  hi: number;
  lo: number;
  closed: boolean;
  lastFlap: number;
  score: number;
  faceSeen: number;
};

export function makeBlink(now: number): BlinkState {
  return {
    calibrated: false,
    calibEnd: now + 2000,
    samples: [],
    hi: 0.5,
    lo: 0.3,
    closed: false,
    lastFlap: 0,
    score: 0,
    faceSeen: 0,
  };
}

/** Feed one sample. Returns 'calibrated' once, 'blink' on each blink, else null. */
export function feed(b: BlinkState, score: number, now: number): 'calibrated' | 'blink' | null {
  b.score = score;
  b.faceSeen = now;
  if (!b.calibrated) {
    b.samples.push(score);
    if (now >= b.calibEnd && b.samples.length > 5) {
      const s = [...b.samples].sort((x, y) => x - y);
      const base = s[s.length >> 1];
      b.hi = Math.min(0.75, Math.max(0.4, base + 0.3));
      b.lo = Math.max(base + 0.1, b.hi - 0.2);
      b.calibrated = true;
      return 'calibrated';
    }
    return null;
  }
  if (!b.closed && score > b.hi) {
    b.closed = true;
    if (now - b.lastFlap > 180) {
      b.lastFlap = now;
      return 'blink';
    }
  } else if (b.closed && score < b.lo) {
    b.closed = false;
  }
  return null;
}
