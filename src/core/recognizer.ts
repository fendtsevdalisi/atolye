import { dist } from './geometry';
import type { Vec2 } from './types';

/* =====================================================================
 * Çizilen izi şekle çevirir. Ne çizilirse bir şey oluşur:
 *   kapalı: daire · dikdörtgen/kare · üçgen · çokgen · serbest şekil
 *   açık  : düz çizgi · eğri
 * Köşeler eğrilikten bulunur: dairede bükülme her yerde eşittir, köşede
 * keskin sıçrar. Böylece özensiz daire çokgen sanılmaz.
 * ===================================================================== */

export type Shape2D =
  | { kind: 'circle'; center: Vec2; radius: number }
  | { kind: 'rect'; center: Vec2; width: number; height: number; angle: number }
  | { kind: 'triangle'; corners: Vec2[] }
  | { kind: 'polygon'; corners: Vec2[] }
  | { kind: 'freeform'; points: Vec2[] }
  | { kind: 'line'; a: Vec2; b: Vec2 }
  | { kind: 'curve'; points: Vec2[] };

export type StrokeResult = Shape2D | { kind: 'unknown'; reason: string };

/** Ayarlar. Değerler testlerle sabitlendi. */
export const MIN_POINTS = 5;
/** Kapalı sayılma: uç, başlangıca şekil boyutunun bu oranı kadar yakın. */
export const CLOSE_RATIO = 0.22;
/** Baştaki giriş kuyruğu yolun en çok bu oranı olabilir. */
const LEAD_MAX = 0.18;
/** Kuyruk kırpmanın bedeli (kırpılan yol başına). */
const TRIM_COST = 0.04;
/** Kapalı iz bu kadar noktaya eşit aralıkla örneklenir. */
const N_CLOSED = 64;
/** Köşe ararken her yana kaç örnek bakılır (64'te 3 ≈ çevrenin %5'i). */
const TURN_WINDOW = 3;
/** Köşe sayılmak için en az dönüş (derece). Daire ≈ 34°, altıgen köşesi ≈ 60°, kare ≈ 90°. */
export const CORNER_MIN_TURN = 48;
/** Köşesiz kapalı iz bu hatanın altındaysa daire. */
export const CIRCLE_MAX_REL_ERROR = 0.12;
/** Dikdörtgen: iç açılar 90° ± bu kadar. */
const RECT_ANGLE_TOL = 25;
/** Kenarlar düz mü: köşeler arası noktalar kirişten en çok kenarın bu oranı kadar sapar. */
const SIDE_MAX_BULGE = 0.12;
/** Eksene bu kadar yakın dikdörtgen düzeltilir (derece). */
const AXIS_SNAP_DEG = 8;
/** Kenarları bu oranda yakın dikdörtgen kareye çevrilir. */
const SQUARE_TOL = 0.28; // gerçek kayıt: elle çizilen "kare" 0,73–0,80, dikdörtgen ≤0,55
/** Açık iz: uçlar arası / yol uzunluğu bundan büyükse düz çizgi. */
export const LINE_MIN_STRAIGHTNESS = 0.8;
/** Düz çizgi: kirişten en büyük sapma / kiriş boyu. Titreme yolu uzatır, sapmayı büyütmez. */
const LINE_MAX_DEVIATION = 0.06;

export function recognizeStroke(raw: readonly Vec2[], minSize: number): StrokeResult {
  const pts = dedupe(raw);
  if (pts.length < MIN_POINTS) return { kind: 'unknown', reason: 'çizgi çok kısa' };
  const box = bbox(pts);
  if (box.diag < minSize) return { kind: 'unknown', reason: 'çok küçük' };

  const closed = closeStroke(pts, box.diag);
  return closed ? classifyClosed(closed) : classifyOpen(pts);
}

/* ------------------------- kapalı şekiller ------------------------- */

function classifyClosed(path: Vec2[]): Shape2D {
  const ring = resample(path, N_CLOSED, true);
  const corners = findCorners(ring);

  if (corners.length === 0) {
    const fit = fitCircle(ring);
    if (fit && fit.relError <= CIRCLE_MAX_REL_ERROR) {
      return { kind: 'circle', center: fit.center, radius: fit.radius };
    }
    return { kind: 'freeform', points: smoothClosed(ring) };
  }

  if (corners.length >= 3 && corners.length <= 8 && sidesAreStraight(ring, corners)) {
    const poly = corners.map((i) => ring[i]!);
    if (poly.length === 3) return { kind: 'triangle', corners: poly };
    if (poly.length === 4 && isRectLike(poly)) return regularRect(ring, corners);
    return { kind: 'polygon', corners: poly };
  }
  return { kind: 'freeform', points: smoothClosed(ring) };
}

/**
 * İz kapanıyorsa kapanan halkayı döner. Gerçek elle çizimde başta bir giriş
 * kuyruğu, sonda taşma olur: baştaki ve sondaki kısımdan birbirine en yakın
 * iki nokta bulunur, dışarıda kalan kuyruklar atılır. Kapanmıyorsa null.
 */
export function closeStroke(pts: readonly Vec2[], diag: number): Vec2[] | null {
  const tol = CLOSE_RATIO * diag;
  const cum = cumulative(pts);
  const total = cum[cum.length - 1]!;
  let from = -1;
  let to = -1;
  let best = Infinity;
  for (let i = 0; i < pts.length && cum[i]! <= total * LEAD_MAX; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const kept = cum[j]! - cum[i]!;
      if (kept < total * 0.5) continue;
      const d = dist(pts[i]!, pts[j]!);
      // Eşit yakınlıkta daha az kırpan çift kazanır.
      const score = d + TRIM_COST * (total - kept);
      if (d <= tol && score < best) {
        best = score;
        from = i;
        to = j;
      }
    }
  }
  return from < 0 ? null : pts.slice(from, to + 1);
}

/** Dönüş açısı yerel en büyük ve eşik üstü olan örnekler (sıralı indisler). */
export function findCorners(ring: readonly Vec2[]): number[] {
  const n = ring.length;
  const k = TURN_WINDOW;
  const turn = ring.map((p, i) => {
    const a = ring[(i - k + n) % n]!;
    const b = ring[(i + k) % n]!;
    return turnDeg({ x: p.x - a.x, y: p.y - a.y }, { x: b.x - p.x, y: b.y - p.y });
  });
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = turn[i]!;
    if (t < CORNER_MIN_TURN) continue;
    // Yerel en büyük: soldakilerden kesin büyük, sağdakilerden büyük-eşit.
    // Düz tepede yalnız ilk örnek seçilir (bir köşe iki kez sayılmaz).
    let isMax = true;
    for (let j = 1; j <= k && isMax; j++) {
      if (turn[(i - j + n) % n]! >= t || turn[(i + j) % n]! > t) isMax = false;
    }
    if (isMax) out.push(i);
  }
  return out;
}

function sidesAreStraight(ring: readonly Vec2[], corners: readonly number[]): boolean {
  const n = ring.length;
  for (let c = 0; c < corners.length; c++) {
    const i0 = corners[c]!;
    const i1 = corners[(c + 1) % corners.length]!;
    const a = ring[i0]!;
    const b = ring[i1]!;
    const len = dist(a, b);
    if (len === 0) return false;
    for (let i = (i0 + 1) % n; i !== i1; i = (i + 1) % n) {
      if (pointLineDist(ring[i]!, a, b) > SIDE_MAX_BULGE * len) return false;
    }
  }
  return true;
}

function isRectLike(q: readonly Vec2[]): boolean {
  for (let i = 0; i < 4; i++) {
    const prev = q[(i + 3) % 4]!;
    const cur = q[i]!;
    const next = q[(i + 1) % 4]!;
    const turn = turnDeg({ x: cur.x - prev.x, y: cur.y - prev.y }, { x: next.x - cur.x, y: next.y - cur.y });
    if (Math.abs(turn - 90) > RECT_ANGLE_TOL) return false;
  }
  return true;
}

/**
 * Kusursuz dikdörtgen: ortak yön (eksene yakınsa düz), ölçüler KENARLARIN
 * düz orta kısımlarından (hızlı çizimde yuvarlanan köşeler ölçüyü
 * kısaltmasın), kareye yakınsa kare.
 */
function regularRect(ring: readonly Vec2[], cornerIdx: readonly number[]): Shape2D {
  const q = cornerIdx.map((i) => ring[i]!);
  // Kenar yönlerinin 90° kipli ortalaması (4θ hilesi), kenar boyuyla ağırlıklı.
  let s = 0;
  let c = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const len = dist(a, b);
    const th = Math.atan2(b.y - a.y, b.x - a.x);
    s += len * Math.sin(4 * th);
    c += len * Math.cos(4 * th);
  }
  let angle = Math.atan2(s, c) / 4; // (-45°, 45°]
  if (Math.abs((angle * 180) / Math.PI) < AXIS_SNAP_DEG) angle = 0;

  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const toLocal = (p: Vec2) => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos });

  // Her kenarın orta %60'ındaki noktaların, kenara dik koordinatının ortalaması.
  const n = ring.length;
  const vertical: number[] = []; // dikey kenarların x'i
  const horizontal: number[] = []; // yatay kenarların y'si
  for (let c = 0; c < 4; c++) {
    const i0 = cornerIdx[c]!;
    const i1 = cornerIdx[(c + 1) % 4]!;
    const span = (i1 - i0 + n) % n;
    const a = toLocal(ring[i0]!);
    const b = toLocal(ring[i1]!);
    const isVertical = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
    let sum = 0;
    let cnt = 0;
    for (let k = Math.ceil(span * 0.2); k <= Math.floor(span * 0.8); k++) {
      const p = toLocal(ring[(i0 + k) % n]!);
      sum += isVertical ? p.x : p.y;
      cnt++;
    }
    const v = cnt > 0 ? sum / cnt : isVertical ? (a.x + b.x) / 2 : (a.y + b.y) / 2;
    (isVertical ? vertical : horizontal).push(v);
  }
  if (vertical.length !== 2 || horizontal.length !== 2) return { kind: 'polygon', corners: q };
  let width = Math.abs(vertical[1]! - vertical[0]!);
  let height = Math.abs(horizontal[1]! - horizontal[0]!);
  const cx = (vertical[0]! + vertical[1]!) / 2;
  const cy = (horizontal[0]! + horizontal[1]!) / 2;
  if (Math.abs(width - height) / Math.max(width, height) < SQUARE_TOL) width = height = (width + height) / 2;
  const back = { x: cx * Math.cos(angle) - cy * Math.sin(angle), y: cx * Math.sin(angle) + cy * Math.cos(angle) };
  return { kind: 'rect', center: back, width, height, angle };
}

/* --------------------------- açık izler --------------------------- */

function classifyOpen(pts: Vec2[]): Shape2D {
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const len = cumulative(pts).at(-1)!;
  const chord = dist(a, b);
  if (
    len > 0 &&
    chord / len >= LINE_MIN_STRAIGHTNESS &&
    pts.every((p) => pointLineDist(p, a, b) <= LINE_MAX_DEVIATION * chord)
  ) {
    return { kind: 'line', a, b };
  }
  const n = Math.max(8, Math.min(96, Math.round(len / 6)));
  return { kind: 'curve', points: smoothOpen(resample(pts, n, false)) };
}

/* ------------------------- daire uydurma ------------------------- */

export interface CircleFit {
  center: Vec2;
  radius: number;
  /** Noktaların daireden ortalama sapması / yarıçap. */
  relError: number;
  /** Çizginin merkez etrafında taradığı açı (radyan, en fazla 2π). */
  coverage: number;
}

/**
 * En küçük kareler daire uydurma (Kasa yöntemi). Noktalar önce ağırlık
 * merkezine taşınır. Noktalar bir doğru üzerindeyse veya yetersizse null.
 */
export function fitCircle(points: readonly Vec2[]): CircleFit | null {
  const n = points.length;
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (const p of points) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;

  let suu = 0, svv = 0, suv = 0, su = 0, sv = 0, suz = 0, svz = 0, sz = 0;
  for (const p of points) {
    const u = p.x - mx;
    const v = p.y - my;
    const z = u * u + v * v;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    su += u;
    sv += v;
    suz += u * z;
    svz += v * z;
    sz += z;
  }
  const sol = solve3([suu, suv, su, suv, svv, sv, su, sv, n], [suz, svz, sz]);
  if (!sol) return null;
  const a = sol[0] / 2;
  const b = sol[1] / 2;
  const r2 = sol[2] + a * a + b * b;
  if (!(r2 > 0)) return null;
  const radius = Math.sqrt(r2);
  const center = { x: a + mx, y: b + my };

  let sq = 0;
  const angles: number[] = [];
  for (const p of points) {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    const e = Math.hypot(dx, dy) - radius;
    sq += e * e;
    angles.push(Math.atan2(dy, dx));
  }
  return { center, radius, relError: Math.sqrt(sq / n) / radius, coverage: angularCoverage(angles) };
}

/** Açıların çember üzerinde kapladığı toplam açı = 2π − en büyük boşluk. */
export function angularCoverage(angles: readonly number[]): number {
  if (angles.length < 2) return 0;
  const s = [...angles].sort((p, q) => p - q);
  let maxGap = s[0]! + 2 * Math.PI - s[s.length - 1]!;
  for (let i = 1; i < s.length; i++) maxGap = Math.max(maxGap, s[i]! - s[i - 1]!);
  return 2 * Math.PI - maxGap;
}

/* --------------------------- yardımcılar --------------------------- */

function dedupe(pts: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) out.push(p);
  }
  return out;
}

function bbox(pts: readonly Vec2[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1, diag: Math.hypot(x1 - x0, y1 - y0) };
}

function cumulative(pts: readonly Vec2[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1]! + dist(pts[i - 1]!, pts[i]!));
  return out;
}

/** Yol boyunca eşit aralıklı n nokta. closed: son→ilk kenarı da yolun parçası. */
export function resample(pts: readonly Vec2[], n: number, closed: boolean): Vec2[] {
  const path = closed ? [...pts, pts[0]!] : [...pts];
  const cum = cumulative(path);
  const total = cum[cum.length - 1]!;
  if (total === 0) return Array.from({ length: n }, () => ({ ...pts[0]! }));
  const steps = closed ? n : n - 1;
  const out: Vec2[] = [];
  let seg = 1;
  for (let i = 0; i < n; i++) {
    const target = (total * i) / steps;
    while (seg < path.length - 1 && cum[seg]! < target) seg++;
    const a = path[seg - 1]!;
    const b = path[seg]!;
    const span = cum[seg]! - cum[seg - 1]!;
    const t = span > 0 ? (target - cum[seg - 1]!) / span : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

function smoothClosed(ring: readonly Vec2[]): Vec2[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = ring[(i - 1 + n) % n]!;
    const b = ring[(i + 1) % n]!;
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
}

function smoothOpen(pts: readonly Vec2[]): Vec2[] {
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    const a = pts[i - 1]!;
    const b = pts[i + 1]!;
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
}

/** İki yön arasındaki dönüş (0 = aynı yön, 180 = geri dönüş), derece. */
function turnDeg(u: Vec2, v: Vec2): number {
  const lu = Math.hypot(u.x, u.y);
  const lv = Math.hypot(v.x, v.y);
  if (lu === 0 || lv === 0) return 0;
  const c = (u.x * v.x + u.y * v.y) / (lu * lv);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

function pointLineDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return dist(p, a);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
}

/** 3x3 doğrusal sistem, kısmi pivotlu Gauss eleme. m satır sıralı. */
function solve3(m: number[], rhs: number[]): [number, number, number] | null {
  const A = [
    [m[0]!, m[1]!, m[2]!, rhs[0]!],
    [m[3]!, m[4]!, m[5]!, rhs[1]!],
    [m[6]!, m[7]!, m[8]!, rhs[2]!],
  ];
  const scale = Math.max(...m.map(Math.abs), 1e-12);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(A[r]![col]!) > Math.abs(A[piv]![col]!)) piv = r;
    }
    if (Math.abs(A[piv]![col]!) < 1e-9 * scale) return null;
    [A[col], A[piv]] = [A[piv]!, A[col]!];
    const pivRow = A[col]!;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const row = A[r]!;
      const f = row[col]! / pivRow[col]!;
      for (let c = col; c < 4; c++) row[c] = row[c]! - f * pivRow[c]!;
    }
  }
  return [A[0]![3]! / A[0]![0]!, A[1]![3]! / A[1]![1]!, A[2]![3]! / A[2]![2]!];
}
