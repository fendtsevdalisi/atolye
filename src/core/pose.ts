import { dist as dist2, mid } from './geometry';
import { LM, type Landmarks, type Vec2, type Vec3 } from './types';

/**
 * El duruşu 3B iskeletten (world) çıkarılır: parmak açıları ve uzaklıklar
 * elin kameraya göre açısından bağımsızdır. Parmak kameraya doğru dönse de
 * "açık" sayılır (2B görüntüde kısalması yanıltmaz).
 */

/** Parmak açık: PIP + DIP bükülmesi bundan az (derece). */
export const EXT_MAX_BEND = 55;
/** Parmak kıvrık: bükülme bundan fazla. Arada önceki durum korunur. */
export const CURL_MIN_BEND = 95;
/** Kıstırma eşikleri (3B başparmak-işaret ucu uzaklığı / el boyu). */
export const PINCH_ENTER = 0.34;
export const PINCH_EXIT = 0.5;
/**
 * Kıstırmada işaret ucu bilekten en az bu kadar (el boyu cinsinden) uzakta
 * olmalı. Yumrukta başparmak işarete değer ama uç avuca kapanıktır.
 */
export const PINCH_MIN_REACH = 1.08;
/** Süren kıstırmada uç biraz içeri girse de bırakılmış sayılmaz. */
export const PINCH_KEEP_REACH = 0.95;

export type Finger = 'index' | 'middle' | 'ring' | 'pinky';
export type FingerState = 'ext' | 'curl';
export type Fingers = Record<Finger, FingerState>;

const CHAIN: Record<Finger, readonly [number, number, number, number]> = {
  index: [LM.INDEX_MCP, LM.INDEX_PIP, LM.INDEX_DIP, LM.INDEX_TIP],
  middle: [LM.MIDDLE_MCP, LM.MIDDLE_PIP, LM.MIDDLE_DIP, LM.MIDDLE_TIP],
  ring: [LM.RING_MCP, LM.RING_PIP, LM.RING_DIP, LM.RING_TIP],
  pinky: [LM.PINKY_MCP, LM.PINKY_PIP, LM.PINKY_DIP, LM.PINKY_TIP],
};
const FINGERS = Object.keys(CHAIN) as Finger[];

/** Önceki karenin durumu (histerezis için). */
export interface PoseMemory {
  pinching: boolean;
  fingers: Fingers;
}

export interface Pose extends PoseMemory {
  /** Çizim duruşu: işaret açık, orta ve yüzük kıvrık. */
  pointing: boolean;
  /** Açık el: işaret, orta, yüzük açık. */
  open: boolean;
  /** Yumruk: işaret, orta, yüzük kıvrık. */
  fist: boolean;
  /** Başparmak-işaret ucu açıklığı (3B, el boyu cinsinden). */
  gap: number;
  /** Ekranda başparmak-işaret uçlarının ortası (px). */
  pinchPoint: Vec2;
  /** Ekranda işaret parmağı ucu (px). */
  indexTip: Vec2;
  /** Ekranda el boyu (bilek → orta parmak kökü, px). */
  size: number;
}

/** Parmağın toplam bükülmesi (PIP + DIP açıları, derece). Düz parmak ≈ 0. */
export function fingerBend(world: Landmarks, f: Finger): number {
  const [m, p, d, t] = CHAIN[f].map((i) => world[i]!) as [Vec3, Vec3, Vec3, Vec3];
  return angleDeg(sub(p, m), sub(d, p)) + angleDeg(sub(d, p), sub(t, d));
}

/**
 * screen: süzülmüş ekran eklemleri (konumlar için)
 * world : 3B iskelet (duruş için)
 * prev  : önceki karenin durumu; yoksa yeni el
 */
export function classifyPose(screen: Landmarks, world: Landmarks, prev?: PoseMemory): Pose {
  const fingers = {} as Fingers;
  for (const f of FINGERS) {
    const bend = fingerBend(world, f);
    if (bend <= EXT_MAX_BEND) fingers[f] = 'ext';
    else if (bend >= CURL_MIN_BEND) fingers[f] = 'curl';
    else fingers[f] = prev?.fingers[f] ?? (bend < (EXT_MAX_BEND + CURL_MIN_BEND) / 2 ? 'ext' : 'curl');
  }

  const size = dist3(world[LM.WRIST]!, world[LM.MIDDLE_MCP]!);
  const gap = size > 0 ? dist3(world[LM.THUMB_TIP]!, world[LM.INDEX_TIP]!) / size : Infinity;
  const reach = size > 0 ? dist3(world[LM.WRIST]!, world[LM.INDEX_TIP]!) / size : 0;
  const pinching = prev?.pinching
    ? reach >= PINCH_KEEP_REACH && gap < PINCH_EXIT
    : reach >= PINCH_MIN_REACH && gap < PINCH_ENTER;

  const { index, middle, ring } = fingers;
  const thumbTip = screen[LM.THUMB_TIP]!;
  const indexTip = screen[LM.INDEX_TIP]!;
  return {
    fingers,
    pinching,
    gap,
    pointing: !pinching && index === 'ext' && middle === 'curl' && ring === 'curl',
    open: !pinching && index === 'ext' && middle === 'ext' && ring === 'ext',
    fist: !pinching && index === 'curl' && middle === 'curl' && ring === 'curl',
    pinchPoint: mid(thumbTip, indexTip),
    indexTip: { x: indexTip.x, y: indexTip.y },
    size: dist2(screen[LM.WRIST]!, screen[LM.MIDDLE_MCP]!),
  };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
function angleDeg(a: Vec3, b: Vec3): number {
  const la = Math.hypot(a.x, a.y, a.z);
  const lb = Math.hypot(b.x, b.y, b.z);
  if (la === 0 || lb === 0) return 0;
  const c = (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}
