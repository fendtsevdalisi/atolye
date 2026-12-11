import { dist, snap } from './geometry';
import { closeStroke, resample, type Shape2D } from './recognizer';
import type { Vec2 } from './types';

/**
 * Şeklin dış hattı. 3B model bundan üretilir:
 *  closed = true  → kalınlıklı levha (daire, dikdörtgen, üçgen, serbest)
 *  closed = false → tel / çubuk (çizgi, eğri)
 */
export interface Outline {
  kind: Shape2D['kind'];
  closed: boolean;
  points: Vec2[];
  /** Levhadaki delikler (halka, pencere). Yalnız kapalı hatlarda. */
  holes?: Vec2[][];
  /**
   * 3B tel yolu (bobin sargısı gibi; mm). Varsa gövde bu yol boyunca teldir,
   * points onun üstten izdüşümüdür (seçme ve etiket için).
   */
  wire3d?: Vec3[];
  /** Ölçü etiketi yerine yazılacak metin. */
  label?: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const CIRCLE_SEGMENTS = 128;

/** Tanınan şekli dış hat noktalarına çevirir (aynı birimde: px veya mm). */
export function shapeToOutline(s: Shape2D): Outline {
  switch (s.kind) {
    case 'circle':
      return {
        kind: s.kind,
        closed: true,
        points: Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => {
          const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
          return { x: s.center.x + s.radius * Math.cos(a), y: s.center.y + s.radius * Math.sin(a) };
        }),
      };
    case 'rect': {
      const hw = s.width / 2;
      const hh = s.height / 2;
      const c = Math.cos(s.angle);
      const sn = Math.sin(s.angle);
      const pts = [
        { x: -hw, y: -hh },
        { x: hw, y: -hh },
        { x: hw, y: hh },
        { x: -hw, y: hh },
      ].map((p) => ({ x: s.center.x + p.x * c - p.y * sn, y: s.center.y + p.x * sn + p.y * c }));
      return { kind: s.kind, closed: true, points: pts };
    }
    case 'triangle':
    case 'polygon':
      return { kind: s.kind, closed: true, points: s.corners.map((p) => ({ ...p })) };
    case 'freeform':
      return { kind: s.kind, closed: true, points: s.points.map((p) => ({ ...p })) };
    case 'line':
      return { kind: s.kind, closed: false, points: [{ ...s.a }, { ...s.b }] };
    case 'curve':
      return { kind: s.kind, closed: false, points: s.points.map((p) => ({ ...p })) };
  }
}

/**
 * Elle bırakılan (düzeltilmeyen) çizim: olduğu gibi, yalnız hafif yumuşatılmış.
 * Kapanıyorsa levha, kapanmıyorsa tel.
 */
export function rawOutline(points: readonly Vec2[], minSize: number): Outline | null {
  if (points.length < 3) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (diag < minSize) return null;
  const closed = closeStroke(points, diag);
  const path = closed ?? [...points];
  const len = path.reduce((s, p, i) => (i ? s + dist(path[i - 1]!, p) : 0), 0);
  const n = Math.max(8, Math.min(160, Math.round(len / 5)));
  return { kind: closed ? 'freeform' : 'curve', closed: !!closed, points: resample(path, n, !!closed) };
}

/* ------------------------- birim çevirme ------------------------- */

/**
 * Ekrandaki (px, y aşağı) şekli dünyaya (mm, y yukarı) çevirir.
 * toMm: ekran noktası → dünya noktası; pxPerMm: ölçek. y ekseni ters
 * döndüğü için dikdörtgen açısının işareti değişir.
 */
export function shapeToMm(s: Shape2D, toMm: (p: Vec2) => Vec2, pxPerMm: number): Shape2D {
  const L = (v: number) => v / pxPerMm;
  switch (s.kind) {
    case 'circle':
      return { kind: 'circle', center: toMm(s.center), radius: L(s.radius) };
    case 'rect':
      return { kind: 'rect', center: toMm(s.center), width: L(s.width), height: L(s.height), angle: -s.angle };
    case 'triangle':
    case 'polygon':
      return { kind: s.kind, corners: s.corners.map(toMm) };
    case 'freeform':
    case 'curve':
      return { kind: s.kind, points: s.points.map(toMm) };
    case 'line':
      return { kind: 'line', a: toMm(s.a), b: toMm(s.b) };
  }
}

/** Ana ölçüleri tam mm'ye yuvarlar (daire çapı, dikdörtgen kenarları, çizgi boyu). */
export function snapShapeMm(s: Shape2D, step: number, min: number): Shape2D {
  switch (s.kind) {
    case 'circle':
      return { ...s, radius: snap(2 * s.radius, step, min) / 2 };
    case 'rect':
      return { ...s, width: snap(s.width, step, min), height: snap(s.height, step, min) };
    case 'line': {
      const l = dist(s.a, s.b);
      if (l === 0) return s;
      const k = snap(l, step, min) / l;
      const m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
      return {
        kind: 'line',
        a: { x: m.x + (s.a.x - m.x) * k, y: m.y + (s.a.y - m.y) * k },
        b: { x: m.x + (s.b.x - m.x) * k, y: m.y + (s.b.y - m.y) * k },
      };
    }
    default:
      return s;
  }
}

/* ------------------------- ölçüler ------------------------- */

export interface Dims {
  /** Ölçeklemede 1 mm'ye yuvarlanan ana ölçü. */
  primary: number;
  /** Ekranda yazan metin. */
  text: string;
}

const mm = (v: number) => `${Math.round(v)}`;
const POLYGON_TR: Record<number, string> = { 4: 'dörtgen', 5: 'beşgen', 6: 'altıgen', 7: 'yedigen', 8: 'sekizgen' };

/** Dış hattın (mm) ölçüleri ve etiket metni. */
export function outlineDims(o: Outline): Dims {
  const p = o.points;
  if (o.label) return { primary: Math.max(extent(p).w, extent(p).h), text: o.label };
  const { w, h } = extent(p);
  switch (o.kind) {
    case 'circle': {
      const hole = o.holes?.[0];
      if (hole) {
        const hw = extent(hole).w;
        return { primary: w, text: `halka Ø ${mm(w)} / Ø ${mm(hw)} mm` };
      }
      if (Math.round(w) !== Math.round(h)) return { primary: Math.max(w, h), text: `elips ${mm(w)} × ${mm(h)} mm` };
      return { primary: w, text: `Ø ${mm(w)} mm` }; // 128 köşede genişlik = çap
    }
    case 'rect': {
      const a = dist(p[0]!, p[1]!);
      const b = dist(p[1]!, p[2]!);
      return Math.round(a) === Math.round(b)
        ? { primary: a, text: `□ ${mm(a)} mm` }
        : { primary: a, text: `${mm(a)} × ${mm(b)} mm` };
    }
    case 'triangle': {
      const s = [dist(p[0]!, p[1]!), dist(p[1]!, p[2]!), dist(p[2]!, p[0]!)];
      return { primary: Math.max(...s), text: `△ ${s.map(mm).join(' · ')} mm` };
    }
    case 'line': {
      const l = dist(p[0]!, p[1]!);
      return { primary: l, text: `${mm(l)} mm` };
    }
    case 'curve': {
      const l = p.reduce((s, q, i) => (i ? s + dist(p[i - 1]!, q) : 0), 0);
      return { primary: l, text: `~ ${mm(l)} mm` };
    }
    case 'polygon': {
      const name = POLYGON_TR[p.length] ?? `${p.length} köşe`;
      return { primary: Math.max(w, h), text: `${name} ${mm(w)} × ${mm(h)} mm` };
    }
    case 'freeform':
      return { primary: Math.max(w, h), text: `${mm(w)} × ${mm(h)} mm` };
  }
}

/** Ana ölçüyü step'e yuvarlayan ölçek katsayısı. */
export function snappedScale(primary: number, wanted: number, step: number, min: number): number {
  if (!(primary > 0)) return 1;
  return snap(wanted, step, min) / primary;
}

/** Noktaları merkeze göre ölçekler. */
export function scaleOutline(o: Outline, k: number): Outline {
  const c = center(o.points);
  return { ...o, points: o.points.map((p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k })) };
}

export function center(pts: readonly Vec2[]): Vec2 {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

function extent(pts: readonly Vec2[]) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export type Axis = 'x' | 'y' | 'z' | 'all';

/** Eller şeklin bir ekseninin ekrandaki yönüne bu kadar yakınsa yalnız o eksen (derece). */
export const AXIS_CONE_DEG = 30;
/** Eksen bakışa bu kadar yatıksa (görünen boy / gerçek boy) ellerle seçilemez. */
export const AXIS_MIN_VISIBLE = 0.45;

/**
 * İki el arasındaki doğru, şeklin ekranda görünen hangi eksenine uyuyor?
 * axes: eksenlerin ekrandaki yönü; boyu görünürlük oranıdır (1 = tam karşıdan).
 * Hiçbirine uymuyorsa (çapraz) üç boyut birden. Kalınlık (z) ancak ortam
 * döndürülüp yandan görülünce seçilebilir.
 */
export function pickAxis(handAngle: number, axes: { x: Vec2; y: Vec2; z: Vec2 }): Axis {
  let best: Axis = 'all';
  let bestD = AXIS_CONE_DEG;
  for (const key of ['x', 'y', 'z'] as const) {
    const v = axes[key];
    if (Math.hypot(v.x, v.y) < AXIS_MIN_VISIBLE) continue;
    const diff = handAngle - Math.atan2(v.y, v.x);
    const d = Math.abs((Math.atan(Math.tan(diff)) * 180) / Math.PI); // 0..90
    if (d <= bestD) {
      best = key;
      bestD = d;
    }
  }
  return best;
}

/**
 * Dış hattı eksen eksen büyütür; büyüyen eksenin ölçüsü step'e yuvarlanır.
 * Kalınlığı olmayan eksen (yatay çizginin dikeyi) olduğu gibi kalır.
 */
export function stretchOutline(base: Outline, axis: Axis, ratio: number, step: number, min: number): Outline {
  const c = center(base.points);
  const { w, h } = extent(base.points);
  const factor = (size: number) => (size < 1e-6 ? 1 : snap(size * ratio, step, min) / size);
  let kx = 1;
  let ky = 1;
  if (axis === 'x') kx = factor(w);
  else if (axis === 'y') ky = factor(h);
  else if (axis === 'all') kx = ky = factor(Math.max(w, h)); // oran korunur
  const move = (p: Vec2) => ({ x: c.x + (p.x - c.x) * kx, y: c.y + (p.y - c.y) * ky });
  return {
    ...base,
    points: base.points.map(move),
    ...(base.holes ? { holes: base.holes.map((h) => h.map(move)) } : {}),
    ...(base.wire3d ? { wire3d: base.wire3d.map((q) => ({ ...move(q), z: q.z })) } : {}),
  };
}
