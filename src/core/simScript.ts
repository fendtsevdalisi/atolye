import { makeHand, type SynthPose } from './synthHand';
import type { RawHand, Vec2, Vec3 } from './types';

/**
 * Kamerasız deneme senaryosu. Saf fonksiyon: aynı zamanda aynı eller.
 * Hem tarayıcıdaki deneme kipinde hem otomatik testte kullanılır.
 *
 * Senaryo (ekran yüksekliği H, merkez c, R = 0.2·H):
 *  1. Ortada titrek bir daire çiz, sonda parmağı tut → kusursuz daire (Ø 2R)
 *  2. Sağda kare çiz; çizerken parmak bir süre KAMERAYA DÖNÜK, sonda tut → kare
 *  3. Ortadaki daireyi kıstırıp 0.15·W sağa çek → döndürme
 *  4. İki elle 2R aralıkta kıstır, 3R'ye aç → ×1.5 büyütme
 *  5. Eğri bir çizgi çek, elini aç (tutmadan) → çizim olduğu gibi kalır
 * Hareketler arasında el kadrajdan çıkar.
 */
export const SIM_FRAME_MS = 1000 / 60;

interface SimHand {
  pose: SynthPose;
  at: Vec2;
  tipAnchor?: boolean;
  indexDir?: Vec3;
}
interface SimStep {
  dur: number;
  hands: (u: number) => SimHand[];
}

export interface SimScript {
  totalMs: number;
  /** t (ms) anındaki eller; senaryo bittiyse null. */
  frame(tMs: number): RawHand[] | null;
  expected: {
    circle: { center: Vec2; diameterPx: number };
    square: { center: Vec2; sidePx: number };
    scaleRatio: number;
    rotateDx: number;
  };
}

export function makeSimScript(W: number, H: number): SimScript {
  const c = { x: W * 0.5, y: H * 0.5 };
  const R = H * 0.2;
  const size = H * 0.15;
  const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
  const smooth = (u: number) => u * u * (3 - 2 * u);
  const none = (): SimHand[] => [];
  const point = (at: Vec2, indexDir?: Vec3): SimHand[] => [{ pose: 'point', at, indexDir }];

  // Titrek daire: yarıçap tur boyunca ±%6 dalgalanır (elle çizim gibi).
  const wobble = (a: number) => R * (1 + 0.06 * Math.sin(3 * a) + 0.03 * Math.cos(5 * a));
  const a0 = -Math.PI / 2;
  const onCircle = (a: number): Vec2 => ({ x: c.x + wobble(a) * Math.cos(a), y: c.y + wobble(a) * Math.sin(a) });

  // Kare: sağ tarafta, kenar 1.2R, saat yönünde 1.05 tur.
  const sq = { x: W * 0.82, y: H * 0.5 };
  const half = 0.6 * R;
  const corners: Vec2[] = [
    { x: sq.x - half, y: sq.y - half },
    { x: sq.x + half, y: sq.y - half },
    { x: sq.x + half, y: sq.y + half },
    { x: sq.x - half, y: sq.y + half },
  ];
  const onSquare = (u: number): Vec2 => {
    const s = (u * 4) % 4;
    const i = Math.floor(s);
    const a = corners[i % 4]!;
    const b = corners[(i + 1) % 4]!;
    const t = s - i;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  const towardCamera: Vec3 = { x: 0, y: -0.25, z: -1 };

  const rotateDx = W * 0.15;
  const two = (h: number): SimHand[] => [
    { pose: 'pinch', at: { x: c.x - h, y: c.y } },
    { pose: 'pinch', at: { x: c.x + h, y: c.y } },
  ];
  const curve = (u: number): Vec2 => ({ x: W * 0.1 + u * W * 0.25, y: H * 0.85 - Math.sin(u * Math.PI) * H * 0.1 });

  const circleEnd = onCircle(a0 + Math.PI * 2.1);
  const squareEnd = onSquare(1.05);
  const steps: SimStep[] = [
    { dur: 200, hands: none },
    // 1. daire
    { dur: 200, hands: () => point(onCircle(a0)) },
    { dur: 1500, hands: (u) => point(onCircle(a0 + u * Math.PI * 2.1)) },
    { dur: 650, hands: () => point(circleEnd) }, // tut → düzelt
    { dur: 150, hands: () => [{ pose: 'open', at: circleEnd, tipAnchor: true }] },
    { dur: 200, hands: none },
    // 2. kare; ikinci kenarda parmak kameraya dönük
    { dur: 200, hands: () => point(onSquare(0)) },
    {
      dur: 2000,
      hands: (u) => {
        const v = u * 1.05;
        return point(onSquare(v), v > 0.3 && v < 0.55 ? towardCamera : undefined);
      },
    },
    { dur: 650, hands: () => point(squareEnd) },
    { dur: 150, hands: () => [{ pose: 'open', at: squareEnd, tipAnchor: true }] },
    { dur: 200, hands: none },
    // 3. döndürme
    { dur: 200, hands: () => [{ pose: 'pinch', at: c }] },
    { dur: 1000, hands: (u) => [{ pose: 'pinch', at: { x: c.x + rotateDx * smooth(u), y: c.y } }] },
    { dur: 200, hands: () => [{ pose: 'pinch', at: { x: c.x + rotateDx, y: c.y } }] },
    { dur: 200, hands: none },
    // 4. ölçek
    { dur: 250, hands: () => two(R) },
    { dur: 1000, hands: (u) => two(lerp(R, R * 1.5, smooth(u))) },
    { dur: 300, hands: () => two(R * 1.5) },
    { dur: 200, hands: none },
    // 5. tutmadan bırakılan eğri
    { dur: 200, hands: () => point(curve(0)) },
    { dur: 1000, hands: (u) => point(curve(u)) },
    { dur: 150, hands: () => [{ pose: 'open', at: curve(1), tipAnchor: true }] },
    { dur: 200, hands: none },
  ];
  const totalMs = steps.reduce((s, st) => s + st.dur, 0);

  return {
    totalMs,
    expected: {
      circle: { center: c, diameterPx: 2 * R },
      square: { center: sq, sidePx: 2 * half },
      scaleRatio: 1.5,
      rotateDx,
    },
    frame(tMs) {
      if (tMs >= totalMs) return null;
      let el = tMs;
      for (const st of steps) {
        if (el < st.dur) {
          return st.hands(el / st.dur).map((h) =>
            makeHand(h.pose, h.at, { size, anchorIndexTip: h.tipAnchor, indexDir: h.indexDir }),
          );
        }
        el -= st.dur;
      }
      return null;
    },
  };
}
