/**
 * Blinkwing for Android (React Native).
 * Top half: the game. Bottom half: your front camera. Blink to flap.
 * The camera, blink detection (CameraX + ML Kit) and the 20 s MP4 recorder
 * live in Kotlin: android/app/src/main/java/com/blinkwing/game/blink/
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  PermissionsAndroid,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BIRD_X, flap, Game, makeGame, reset, step, TOTEM_W, GAP_H, W } from './src/engine';
import { BlinkState, feed, makeBlink } from './src/blink';
import { Blinkwing, BlinkCameraView, blinkEvents, CAM_ERROR_EVENT, EYE_EVENT, EyeEvent } from './src/native';

const REC_MS = 20000;
const INK = '#2a1d14';
const CORAL = '#ff6b4a';
const SUN = '#ffc93c';
const HILL_TILE = 1440;
const clock = (): number => (globalThis as any).performance?.now?.() ?? Date.now();

const img = {
  sky: require('./assets/sky.png'),
  sun: require('./assets/sun.png'),
  hillsFar: require('./assets/hills_far.png'),
  hillsNear: require('./assets/hills_near.png'),
};

type Cam = 'off' | 'asking' | 'on' | 'blocked';
type Saved = { uri: string; name: string; bytes: number };

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <Blinkgame />
    </SafeAreaProvider>
  );
}

function Blinkgame() {
  const { width: SW, height: SH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const topH = Math.round(SH / 2);
  const s = SW / W; // screen px per world unit
  const gameRef = useRef<Game | null>(null);
  if (!gameRef.current || Math.abs(gameRef.current.gh - topH / s) > 1) {
    const old = gameRef.current;
    gameRef.current = makeGame(topH / s);
    if (old) gameRef.current.best = old.best;
  }
  const game = gameRef.current;

  const [, setTick] = useState(0);
  const [sheet, setSheet] = useState<'start' | 'result' | null>('start');
  const [cam, setCam] = useState<Cam>('off');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const blink = useRef<BlinkState | null>(null);
  const blinkFlash = useRef(0);
  const recStart = useRef(0); // 0 = not recording
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toast = useCallback((m: string, ms = 2600) => {
    setToastMsg(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), ms);
  }, []);

  // Game loop: physics in plain objects, one React render per frame.
  useEffect(() => {
    let raf = 0;
    let last = clock();
    const loop = () => {
      const now = clock();
      const dt = Math.min(1 / 30, (now - last) / 1000);
      last = now;
      if (gameRef.current) step(gameRef.current, dt, now);
      setTick(t => (t + 1) % 1000000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Eye samples from the native camera view.
  useEffect(() => {
    if (cam !== 'on') return;
    const sub = blinkEvents.addListener(EYE_EVENT, (ev: unknown) => {
      const e = ev as EyeEvent;
      if (!e.face) return;
      const now = clock();
      if (!blink.current) blink.current = makeBlink(now);
      const r = feed(blink.current, e.score, now);
      if (r === 'calibrated') toast('Calibrated. Blink to flap!');
      else if (r === 'blink' && gameRef.current) {
        blinkFlash.current = now;
        flap(gameRef.current, now);
      }
    });
    const err = blinkEvents.addListener(CAM_ERROR_EVENT, () => {
      setCam('blocked');
      toast("The camera didn't start, so tap to flap.", 4200);
    });
    return () => {
      sub.remove();
      err.remove();
    };
  }, [cam, toast]);

  const startCam = async () => {
    setCam('asking');
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Blinkwing uses your camera',
      message: 'Your blinks make the bird flap. Video stays on your phone.',
      buttonPositive: 'OK',
    });
    if (r === PermissionsAndroid.RESULTS.GRANTED) {
      blink.current = null;
      setCam('on');
    } else {
      setCam('blocked');
      toast('No camera, so tap to flap.', 4200);
    }
  };

  const go = (withCam: boolean) => {
    setSheet(null);
    reset(game);
    if (withCam) startCam();
  };

  const onTap = () => {
    if (sheet) return;
    flap(game, clock());
  };

  const startRec = async () => {
    if (recStart.current) return;
    if (Platform.OS === 'android' && Number(Platform.Version) < 29) {
      const p = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
      if (p !== PermissionsAndroid.RESULTS.GRANTED) {
        toast('Blinkwing needs storage access to save the video.');
        return;
      }
    }
    reset(game);
    recStart.current = clock();
    try {
      const res = await Blinkwing.recordScreen(REC_MS);
      setSaved(res);
      setSheet('result');
    } catch (e: any) {
      toast(`Recording didn't work: ${e?.message ?? 'unknown error'}`, 4200);
    } finally {
      recStart.current = 0;
    }
  };

  const now = clock();
  const recording = recStart.current > 0;
  const recEl = recording ? Math.min(REC_MS, now - recStart.current) : 0;
  const b = blink.current;
  const camLive = cam === 'on';

  return (
    <View style={st.root}>
      {/* ---------- game half ---------- */}
      <View style={[st.half, { height: topH }]} onTouchStart={onTap}>
        <View style={[st.world, { height: game.gh, transform: [{ scale: s }] }]}>
          <Image source={img.sky} style={{ position: 'absolute', left: 0, top: 0, width: W, height: game.gh }} resizeMode="stretch" />
          <Image source={img.sun} style={{ position: 'absolute', left: 360, top: 40, width: 360, height: 340 }} />
          <Hills src={img.hillsFar} off={game.scroll * 0.2} bottom={game.ground} h={220} />
          <Hills src={img.hillsNear} off={game.scroll * 0.45} bottom={game.ground} h={140} />
          {game.totems.map(t => (
            <TotemPair key={t.gap.toFixed(5)} x={t.x} gap={t.gap} ground={game.ground} />
          ))}
          <Ground game={game} />
          <Bird game={game} now={now} shut={now - blinkFlash.current < 200 || game.mode === 'dead'} />
          <Outlined size={92} y={30 + insets.top / s}>{String(game.score)}</Outlined>
          {game.mode === 'ready' && (
            <Outlined size={46} y={game.gh * 0.6}>
              {camLive ? (b?.calibrated ? 'Blink to flap' : 'Keep your eyes open…') : 'Tap to flap'}
            </Outlined>
          )}
          {game.mode === 'dead' && (
            <>
              <Outlined size={70} y={game.gh * 0.28}>Crashed!</Outlined>
              <Outlined size={40} y={game.gh * 0.41} color="#ffe9a8">{'Best ' + game.best}</Outlined>
              {now - game.deadAt > 700 && (
                <Outlined size={40} y={game.gh * 0.54}>{camLive ? 'Blink to fly again' : 'Tap to fly again'}</Outlined>
              )}
            </>
          )}
          {recording && (
            <View style={[st.recBadge, { top: 22 + insets.top / s }]}>
              <View style={[st.recDot, { backgroundColor: Math.floor(now / 500) % 2 ? '#ff3b30' : '#ff8a80' }]} />
              <Text style={st.recText}>{`0:${String(Math.floor(recEl / 1000)).padStart(2, '0')} / 0:20`}</Text>
            </View>
          )}
        </View>
      </View>

      {/* ---------- camera half ---------- */}
      <View style={[st.half, st.camHalf, { height: SH - topH }]} onTouchStart={onTap}>
        {camLive ? (
          <BlinkCameraView style={StyleSheet.absoluteFill} />
        ) : (
          <View style={st.camOff}>
            <Text style={st.camOffTitle}>
              {{ off: 'Camera off', asking: 'Waiting for the camera…', blocked: "Camera can't open", on: '' }[cam]}
            </Text>
            <Text style={st.camOffSub}>Tap anywhere to flap</Text>
          </View>
        )}
        <View style={st.divider} />
        {recording && <View style={[st.recBar, { width: SW * (recEl / REC_MS) }]} />}
        <View style={st.youPill}>
          <Text style={st.youText}>you</Text>
        </View>
        {camLive && b && (
          <EyeMeter score={b.score} closed={b.closed} hi={b.calibrated ? b.hi : null} />
        )}
        {camLive && (!b || !b.calibrated) && (
          <Text style={[st.camMsg, { bottom: 90 + insets.bottom }]}>Calibrating… keep your eyes open</Text>
        )}
        {camLive && b?.calibrated && now - b.faceSeen > 900 && (
          <Text style={[st.camMsg, { bottom: 90 + insets.bottom }]}>Can't see your face</Text>
        )}
        {camLive && now - blinkFlash.current < 300 && (
          <Text
            style={[
              st.blinkFlash,
              { opacity: 1 - (now - blinkFlash.current) / 300, fontSize: 40 + 18 * ((now - blinkFlash.current) / 300) },
            ]}>
            BLINK!
          </Text>
        )}
      </View>

      {/* ---------- controls ---------- */}
      {!sheet && !recording && (
        <Pressable style={[st.recBtn, { bottom: 14 + insets.bottom }]} onPress={startRec} accessibilityRole="button">
          <Text style={st.recBtnText}>● Record 20s</Text>
        </Pressable>
      )}
      {toastMsg && (
        <View style={[st.toast, { top: 14 + insets.top }]} pointerEvents="none">
          <Text style={st.toastText}>{toastMsg}</Text>
        </View>
      )}
      {sheet === 'start' && (
        <Sheet>
          <Text style={st.h1}>Blinkwing</Text>
          <Text style={st.p}>Blink to flap. The game sits on top and you sit below. Hit Record to save 20 seconds of both.</Text>
          <Btn primary label="Use my camera" onPress={() => go(true)} />
          <Btn label="Play with taps" onPress={() => go(false)} />
          <Text style={st.small}>Keep your face in the bottom half. The first 2 seconds learn what your open eyes look like.</Text>
        </Sheet>
      )}
      {sheet === 'result' && saved && (
        <Sheet>
          <Text style={[st.h1, { fontSize: 32 }]}>Your 20 seconds</Text>
          <Text style={st.p}>Saved to your gallery in Movies/Blinkwing.</Text>
          <Text style={st.small}>{`${saved.name} · MP4 · ${(saved.bytes / 1048576).toFixed(1)} MB`}</Text>
          <Btn primary label="Watch it" onPress={() => Blinkwing.openVideo(saved.uri).catch(() => toast("Couldn't open a video player."))} />
          <Btn label="Share" onPress={() => Blinkwing.shareVideo(saved.uri).catch(() => toast("Couldn't share."))} />
          <Btn label="Play again" onPress={() => { setSheet(null); reset(game); }} />
        </Sheet>
      )}
    </View>
  );
}

/* ---------- pieces ---------- */

function Hills({ src, off, bottom, h }: { src: number; off: number; bottom: number; h: number }) {
  const x = -(off % HILL_TILE);
  return (
    <View style={{ position: 'absolute', left: x, top: bottom - h, width: HILL_TILE * 2, height: h, flexDirection: 'row' }}>
      <Image source={src} style={{ width: HILL_TILE, height: h }} />
      <Image source={src} style={{ width: HILL_TILE, height: h }} />
    </View>
  );
}

function Column({ x, y0, y1, down, ground }: { x: number; y0: number; y1: number; down: boolean; ground: number }) {
  const bands: number[] = [];
  if (down) for (let y = y0 + 70; y < Math.min(y1, ground); y += 110) bands.push(y);
  else for (let y = y1 - 90; y > y0; y -= 110) bands.push(y);
  const h = Math.max(0, y1 - y0);
  return (
    <>
      <View style={{ position: 'absolute', left: x, top: y0, width: TOTEM_W, height: h, backgroundColor: '#0e5f5c' }} />
      <View style={{ position: 'absolute', left: x + 8, top: y0, width: 12, height: h, backgroundColor: '#1f8a83' }} />
      <View style={{ position: 'absolute', left: x + TOTEM_W - 18, top: y0, width: 18, height: h, backgroundColor: '#0a4643' }} />
      {bands.map(y => (
        <View key={y} style={{ position: 'absolute', left: x, top: y, width: TOTEM_W, height: 10, backgroundColor: CORAL }} />
      ))}
    </>
  );
}

function Cap({ x, y }: { x: number; y: number }) {
  return (
    <>
      <View style={{ position: 'absolute', left: x - 10, top: y, width: TOTEM_W + 20, height: 34, borderRadius: 10, backgroundColor: '#13716d' }} />
      <View style={{ position: 'absolute', left: x - 2, top: y + 5, width: TOTEM_W + 4, height: 6, backgroundColor: '#2aa198' }} />
    </>
  );
}

function TotemPair({ x, gap, ground }: { x: number; gap: number; ground: number }) {
  const top = gap - GAP_H / 2;
  const bot = gap + GAP_H / 2;
  return (
    <>
      <Column x={x} y0={-20} y1={top} down={false} ground={ground} />
      <Cap x={x} y={top - 34} />
      <Column x={x} y0={bot} y1={ground} down ground={ground} />
      <Cap x={x} y={bot} />
    </>
  );
}

function Ground({ game }: { game: Game }) {
  const stripes: number[] = [];
  for (let x = -(game.scroll % 48); x < W; x += 48) stripes.push(x);
  return (
    <>
      <View style={{ position: 'absolute', left: 0, top: game.ground, width: W, height: game.gh - game.ground, backgroundColor: '#e9b872' }} />
      {stripes.map((x, i) => (
        <View key={i} style={{ position: 'absolute', left: x, top: game.ground + 18, width: 24, height: 6, backgroundColor: '#d49a55' }} />
      ))}
      <View style={{ position: 'absolute', left: 0, top: game.ground, width: W, height: 5, backgroundColor: '#c98a47' }} />
    </>
  );
}

function Bird({ game, now, shut }: { game: Game; now: number; shut: boolean }) {
  const rot = Math.max(-0.45, Math.min(1.1, game.birdV / 650));
  const wf = Math.max(0, 1 - (now - game.wingAt) / 220);
  const wa = -0.2 - wf * 1.1 + (game.mode === 'ready' ? Math.sin(now / 90) * 0.08 : 0);
  return (
    <View style={{ position: 'absolute', left: BIRD_X - 28, top: game.birdY - 28, width: 56, height: 56, transform: [{ rotate: `${rot}rad` }] }}>
      <View style={{ position: 'absolute', left: 1, top: 8, width: 60, height: 52, borderRadius: 30, backgroundColor: 'rgba(0,0,0,0.12)' }} />
      <View style={{ position: 'absolute', left: 0, top: 0, width: 56, height: 56, borderRadius: 28, backgroundColor: SUN }} />
      <View style={{ position: 'absolute', left: 9, top: 26, width: 34, height: 24, borderRadius: 17, backgroundColor: '#ffe9a8' }} />
      <View style={{ position: 'absolute', left: -8, top: 22, width: 36, height: 20, borderRadius: 18, backgroundColor: '#f2a91c', transform: [{ rotate: `${wa}rad` }] }} />
      <View style={st.beak} />
      <View style={{ position: 'absolute', left: 28, top: 9, width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' }} />
      {shut ? (
        <View style={{ position: 'absolute', left: 31, top: 12, width: 14, height: 9, borderBottomWidth: 4, borderBottomLeftRadius: 7, borderBottomRightRadius: 7, borderColor: INK }} />
      ) : (
        <View style={{ position: 'absolute', left: 36, top: 14, width: 10, height: 10, borderRadius: 5, backgroundColor: INK }} />
      )}
    </View>
  );
}

function Outlined({ children, size, y, color = '#fff' }: { children: string; size: number; y: number; color?: string }) {
  return (
    <Text
      style={{
        position: 'absolute', left: 0, width: W, top: y, textAlign: 'center',
        fontSize: size, fontWeight: '900', color,
        textShadowColor: INK, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: size / 9,
      }}>
      {children}
    </Text>
  );
}

function EyeMeter({ score, closed, hi }: { score: number; closed: boolean; hi: number | null }) {
  const MH = 120;
  const f = Math.min(1, Math.max(0, score));
  return (
    <View style={st.meter}>
      <View style={st.meterTrack}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: Math.max(5, MH * f), borderRadius: 5, backgroundColor: closed ? CORAL : SUN }} />
        {hi != null && <View style={{ position: 'absolute', left: -6, right: -6, top: MH * (1 - hi) - 1, height: 3, backgroundColor: '#fff' }} />}
      </View>
      <Text style={st.meterLabel}>eyes</Text>
    </View>
  );
}

function Sheet({ children }: { children: React.ReactNode }) {
  return (
    <View style={st.sheet}>
      <View style={st.card}>{children}</View>
    </View>
  );
}

function Btn({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [st.btn, primary ? st.btnPri : st.btnSec, pressed && { opacity: 0.8 }]}>
      <Text style={[st.btnText, !primary && { color: INK }]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#16120f' },
  half: { width: '100%', overflow: 'hidden' },
  world: { position: 'absolute', left: 0, top: 0, width: W, overflow: 'hidden', transformOrigin: 'top left' },
  camHalf: { backgroundColor: '#1d1612' },
  camOff: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  camOffTitle: { color: '#f6ece2', fontSize: 22, fontWeight: '700' },
  camOffSub: { color: 'rgba(246,236,226,0.7)', fontSize: 16, marginTop: 6 },
  divider: { position: 'absolute', left: 0, right: 0, top: 0, height: 6, backgroundColor: INK },
  recBar: { position: 'absolute', left: 0, top: 0, height: 6, backgroundColor: '#ff3b30' },
  youPill: { position: 'absolute', left: 12, top: 18, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 14, backgroundColor: 'rgba(20,14,10,0.6)' },
  youText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  meter: { position: 'absolute', right: 12, top: 18, width: 30, paddingVertical: 8, borderRadius: 15, backgroundColor: 'rgba(20,14,10,0.6)', alignItems: 'center' },
  meterTrack: { width: 10, height: 120, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.2)' },
  meterLabel: { color: '#fff', fontSize: 11, fontWeight: '700', marginTop: 6 },
  camMsg: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#fff', fontSize: 18, fontWeight: '800', textShadowColor: 'rgba(20,14,10,0.9)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
  blinkFlash: { position: 'absolute', left: 0, right: 0, top: 50, textAlign: 'center', color: SUN, fontWeight: '900', textShadowColor: INK, textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
  recBadge: { position: 'absolute', right: 22, height: 52, paddingHorizontal: 18, borderRadius: 26, backgroundColor: 'rgba(20,14,10,0.7)', flexDirection: 'row', alignItems: 'center' },
  recDot: { width: 20, height: 20, borderRadius: 10, marginRight: 10 },
  recText: { color: '#fff', fontSize: 28, fontWeight: '700' },
  beak: { position: 'absolute', left: 52, top: 26, width: 0, height: 0, borderTopWidth: 6, borderBottomWidth: 6, borderLeftWidth: 18, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#ff7a3d' },
  recBtn: { position: 'absolute', alignSelf: 'center', backgroundColor: CORAL, paddingHorizontal: 24, minHeight: 48, justifyContent: 'center', borderRadius: 999, elevation: 6 },
  recBtnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  toast: { position: 'absolute', alignSelf: 'center', maxWidth: '90%', backgroundColor: 'rgba(20,14,10,0.85)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  toastText: { color: '#fff', fontSize: 14, textAlign: 'center' },
  sheet: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,14,10,0.45)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  card: { width: '100%', maxWidth: 360, backgroundColor: '#fffaf3', borderRadius: 22, paddingHorizontal: 20, paddingVertical: 22, alignItems: 'stretch' },
  h1: { fontSize: 40, fontWeight: '900', color: INK, textAlign: 'center', marginBottom: 6 },
  p: { fontSize: 16, color: INK, textAlign: 'center', marginVertical: 6 },
  small: { fontSize: 13, color: INK, opacity: 0.75, textAlign: 'center', marginTop: 8 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginTop: 8, paddingHorizontal: 18 },
  btnPri: { backgroundColor: SUN },
  btnSec: { borderWidth: 2, borderColor: INK },
  btnText: { fontSize: 17, fontWeight: '800', color: INK },
});
