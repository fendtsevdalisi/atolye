import type { Vec2 } from '../src/core/types';

/** Tekrarlanabilir sözde rastgele sayı (testler her seferinde aynı sonucu versin). */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Merkez etrafında açı aralığında noktalar; noise: yarıçapa eklenen ±gürültü (px). */
export function circlePoints(
  c: Vec2,
  r: number,
  n: number,
  fromDeg = 0,
  toDeg = 360,
  noise = 0,
  seed = 1,
): Vec2[] {
  const rand = rng(seed);
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((fromDeg + ((toDeg - fromDeg) * i) / n) * Math.PI) / 180;
    const rr = r + (rand() * 2 - 1) * noise;
    pts.push({ x: c.x + rr * Math.cos(a), y: c.y + rr * Math.sin(a) });
  }
  return pts;
}

/** Çokgen kenarları boyunca eşit aralıklı noktalar. */
export function polygonPoints(corners: Vec2[], perSide: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    for (let k = 0; k < perSide; k++) {
      const t = k / perSide;
      pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return pts;
}
