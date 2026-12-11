import { describe, expect, it } from 'vitest';
import { angularCoverage, fitCircle, recognizeStroke, resample } from '../src/core/recognizer';
import type { Vec2 } from '../src/core/types';
import { circlePoints, polygonPoints, rng } from './helpers';

const C = { x: 400, y: 300 };
const MIN = 15;

/** Noktalara ±amp px tekrarlanabilir titreme ekler. */
function jitter(pts: Vec2[], amp: number, seed = 5): Vec2[] {
  const r = rng(seed);
  return pts.map((p) => ({ x: p.x + (r() * 2 - 1) * amp, y: p.y + (r() * 2 - 1) * amp }));
}
function rotate(pts: Vec2[], deg: number, c = C): Vec2[] {
  const a = (deg * Math.PI) / 180;
  return pts.map((p) => ({
    x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
    y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a),
  }));
}
function rectPts(w: number, h: number, perSide = 25): Vec2[] {
  return polygonPoints(
    [
      { x: C.x - w / 2, y: C.y - h / 2 },
      { x: C.x + w / 2, y: C.y - h / 2 },
      { x: C.x + w / 2, y: C.y + h / 2 },
      { x: C.x - w / 2, y: C.y + h / 2 },
    ],
    perSide,
  ).concat([{ x: C.x - w / 2, y: C.y - h / 2 }]);
}
function regularPolygon(n: number, r: number): Vec2[] {
  const corners = Array.from({ length: n }, (_, i) => ({
    x: C.x + r * Math.cos((i / n) * 2 * Math.PI - Math.PI / 2),
    y: C.y + r * Math.sin((i / n) * 2 * Math.PI - Math.PI / 2),
  }));
  return polygonPoints(corners, 20).concat([corners[0]!]);
}

describe('daire', () => {
  it('kusursuz daire: merkez ve yarıçap tam', () => {
    const r = recognizeStroke(circlePoints(C, 120, 80, 0, 360).concat([{ x: C.x + 120, y: C.y }]), MIN);
    expect(r.kind).toBe('circle');
    if (r.kind !== 'circle') return;
    expect(r.center.x).toBeCloseTo(400, 0);
    expect(r.center.y).toBeCloseTo(300, 0);
    expect(r.radius).toBeCloseTo(120, 0);
  });
  it('titrek elle çizilmiş daire (±6 px), yarıçap %3 içinde', () => {
    const r = recognizeStroke(circlePoints(C, 100, 90, 0, 355, 6, 3), MIN);
    expect(r.kind).toBe('circle');
    if (r.kind === 'circle') expect(Math.abs(r.radius - 100) / 100).toBeLessThan(0.03);
  });
  it('başlangıcı geçerek fazla çizilen daire (1.2 tur)', () => {
    const r = recognizeStroke(circlePoints(C, 100, 100, 0, 432), MIN);
    expect(r.kind).toBe('circle');
    if (r.kind === 'circle') expect(r.radius).toBeCloseTo(100, 0);
  });
  it('hafif oval (4:3) daire sayılır', () => {
    const pts = circlePoints(C, 100, 80, 0, 360).map((p) => ({ x: p.x, y: C.y + (p.y - C.y) * 0.75 }));
    expect(recognizeStroke(pts.concat([pts[0]!]), MIN).kind).toBe('circle');
  });
  it('belirgin oval (2:1) daireye zorlanmaz, serbest şekil olur', () => {
    const pts = circlePoints(C, 120, 80, 0, 360).map((p) => ({ x: p.x, y: C.y + (p.y - C.y) * 0.5 }));
    expect(recognizeStroke(pts.concat([pts[0]!]), MIN).kind).toBe('freeform');
  });
});

describe('dikdörtgen ve kare', () => {
  it('eksene paralel dikdörtgen: ölçüler %3 içinde, açı 0', () => {
    const r = recognizeStroke(rectPts(240, 120), MIN);
    expect(r.kind).toBe('rect');
    if (r.kind !== 'rect') return;
    expect(Math.abs(r.width - 240) / 240).toBeLessThan(0.03);
    expect(Math.abs(r.height - 120) / 120).toBeLessThan(0.03);
    expect(r.angle).toBe(0);
    expect(r.center.x).toBeCloseTo(400, -1);
  });
  it('kareye yakın dikdörtgen tam kare olur', () => {
    const r = recognizeStroke(rectPts(200, 190), MIN);
    expect(r.kind).toBe('rect');
    if (r.kind === 'rect') expect(r.width).toBe(r.height);
  });
  it('titrek çizilmiş kare (±5 px) yine dikdörtgen', () => {
    const r = recognizeStroke(jitter(rectPts(200, 200), 5), MIN);
    expect(r.kind).toBe('rect');
  });
  it('30° döndürülmüş dikdörtgen: açı ve ölçüler korunur', () => {
    const r = recognizeStroke(rotate(rectPts(240, 120), 30), MIN);
    expect(r.kind).toBe('rect');
    if (r.kind !== 'rect') return;
    const deg = (r.angle * 180) / Math.PI;
    // 90° kipli: 30° veya -60° aynı dikdörtgendir.
    expect(Math.min(Math.abs(deg - 30), Math.abs(deg + 60))).toBeLessThan(3);
    expect([r.width, r.height].sort((a, b) => a - b)[1]! / 240).toBeCloseTo(1, 1);
  });
  it('5° eğik çizilen dikdörtgen düzeltilir (açı 0)', () => {
    const r = recognizeStroke(rotate(rectPts(240, 120), 5), MIN);
    expect(r.kind).toBe('rect');
    if (r.kind === 'rect') expect(r.angle).toBe(0);
  });
  it('eşkenar dörtgen dikdörtgen sayılmaz, 4 köşeli çokgen olur', () => {
    const pts = polygonPoints(
      [{ x: 300, y: 300 }, { x: 400, y: 240 }, { x: 500, y: 300 }, { x: 400, y: 360 }],
      20,
    ).concat([{ x: 300, y: 300 }]);
    const r = recognizeStroke(pts, MIN);
    expect(r.kind).toBe('polygon');
    if (r.kind === 'polygon') expect(r.corners).toHaveLength(4);
  });
});

describe('üçgen ve çokgenler', () => {
  it('üçgen: 3 köşe, köşeler gerçek köşelere yakın', () => {
    const corners = [{ x: 300, y: 400 }, { x: 500, y: 400 }, { x: 400, y: 230 }];
    const r = recognizeStroke(polygonPoints(corners, 25).concat([corners[0]!]), MIN);
    expect(r.kind).toBe('triangle');
    if (r.kind !== 'triangle') return;
    for (const c of corners) {
      expect(Math.min(...r.corners.map((k) => Math.hypot(k.x - c.x, k.y - c.y)))).toBeLessThan(12);
    }
  });
  it('titrek üçgen yine üçgen', () => {
    const corners = [{ x: 300, y: 400 }, { x: 500, y: 400 }, { x: 400, y: 230 }];
    expect(recognizeStroke(jitter(polygonPoints(corners, 25).concat([corners[0]!]), 4), MIN).kind).toBe('triangle');
  });
  it.each([5, 6])('%i köşeli düzgün çokgen', (n) => {
    const r = recognizeStroke(regularPolygon(n, 140), MIN);
    expect(r.kind).toBe('polygon');
    if (r.kind === 'polygon') expect(r.corners).toHaveLength(n);
  });
  it('yıldız gibi çok köşeli şekil serbest şekil olur (kaybolmaz)', () => {
    const star = Array.from({ length: 10 }, (_, i) => {
      const rr = i % 2 === 0 ? 150 : 60;
      const a = (i / 10) * 2 * Math.PI - Math.PI / 2;
      return { x: C.x + rr * Math.cos(a), y: C.y + rr * Math.sin(a) };
    });
    expect(recognizeStroke(polygonPoints(star, 12).concat([star[0]!]), MIN).kind).toBe('freeform');
  });
  it('kenarları kavisli kapalı şekil (D harfi) serbest şekil olur', () => {
    const arc = circlePoints(C, 120, 40, -90, 90);
    const d = [...arc, { x: C.x, y: C.y + 60 }, { x: C.x, y: C.y }, { x: C.x, y: C.y - 60 }, arc[0]!];
    expect(recognizeStroke(d, MIN).kind).toBe('freeform');
  });
});

describe('açık izler', () => {
  it('düz çizgi: uçlar korunur', () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({ x: 200 + i * 10, y: 300 + i * 3 }));
    const r = recognizeStroke(jitter(pts, 2), MIN);
    expect(r.kind).toBe('line');
    if (r.kind === 'line') expect(Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y)).toBeCloseTo(Math.hypot(290, 87), -1);
  });
  it('yay (çeyrek daire) eğri olur', () => {
    const r = recognizeStroke(circlePoints(C, 150, 40, 0, 120), MIN);
    expect(r.kind).toBe('curve');
    if (r.kind === 'curve') expect(r.points.length).toBeGreaterThan(7);
  });
  it('yarım daire kapanmadığı için daire sayılmaz, eğri olur', () => {
    expect(recognizeStroke(circlePoints(C, 100, 40, 0, 180), MIN).kind).toBe('curve');
  });
});

describe('reddedilenler', () => {
  it('çok kısa iz', () => {
    expect(recognizeStroke([{ x: 0, y: 0 }, { x: 10, y: 10 }], MIN)).toEqual({ kind: 'unknown', reason: 'çizgi çok kısa' });
  });
  it('istemsiz küçük kıpırtı', () => {
    expect(recognizeStroke(circlePoints(C, 4, 30), MIN)).toEqual({ kind: 'unknown', reason: 'çok küçük' });
  });
});

describe('yardımcılar', () => {
  it('fitCircle: doğru üzerindeki noktalarda null', () => {
    expect(fitCircle(Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: i * 5 })))).toBeNull();
  });
  it('angularCoverage: ±π sınırını geçen yay', () => {
    const deg = [170, 175, 180, -175, -170];
    expect(angularCoverage(deg.map((d) => (d * Math.PI) / 180))).toBeCloseTo((20 * Math.PI) / 180, 6);
  });
  it('resample: kapalı yolda eşit aralık', () => {
    const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const r = resample(sq, 8, true);
    expect(r).toHaveLength(8);
    expect(r[2]).toEqual({ x: 100, y: 0 });
    expect(r[1]).toEqual({ x: 50, y: 0 });
  });
});
