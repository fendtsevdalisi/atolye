import { LANDMARK_COUNT, LM, type RawHand, type Vec2, type Vec3 } from './types';

/**
 * 3B sanal el: testler ve kamerasız deneme kipi için.
 * El yerel uzayda kurulur (birim = el boyu; x sağ, y aşağı, z kameradan
 * uzağa, avuç kameraya bakar), istenirse döndürülür, sonra:
 *  - screen: ekrana dik izdüşüm (piksel) → parmak kameraya dönünce kısalır,
 *  - world : 3B iskelet (metre) → MediaPipe worldLandmarks gibi.
 */
export type SynthPose = 'open' | 'point' | 'pinch' | 'fist';

export interface SynthOptions {
  /** Bilek → orta parmak kökü, piksel. */
  size?: number;
  /** true: çapa her duruşta işaret parmağı ucudur. */
  anchorIndexTip?: boolean;
  /** İşaret parmağı yönü (yerel uzay). Varsayılan yukarı (0,-1,0). Kameraya: z<0. */
  indexDir?: Vec3;
  /** Tüm eli döndürme (radyan): roll = ekran düzleminde, yaw = dikey eksende, pitch = yatay eksende. */
  roll?: number;
  yaw?: number;
  pitch?: number;
}

/** Gerçek el boyu (bilek → orta parmak kökü), metre. */
const HAND_SIZE_M = 0.09;

const UP: Vec3 = { x: 0, y: -1, z: 0 };

/**
 * anchor anlamı duruşa göre:
 *  point → işaret parmağı ucu
 *  pinch → başparmak-işaret ucu ortası
 *  open/fist → orta parmak kökü
 */
export function makeHand(pose: SynthPose, anchor: Vec2, opts: SynthOptions = {}): RawHand {
  const size = opts.size ?? 120;
  const P: Vec3[] = new Array<Vec3>(LANDMARK_COUNT);
  const wrist: Vec3 = { x: 0, y: 1, z: 0 };
  P[LM.WRIST] = wrist;

  const mcp = {
    index: { x: -0.25, y: 0.03, z: 0 },
    middle: { x: 0, y: 0, z: 0 },
    ring: { x: 0.22, y: 0.03, z: 0 },
    pinky: { x: 0.42, y: 0.12, z: 0 },
  };
  const base = { index: LM.INDEX_MCP, middle: LM.MIDDLE_MCP, ring: LM.RING_MCP, pinky: LM.PINKY_MCP };

  type Chain = (m: Vec3) => Vec3[];
  const straight =
    (dir: Vec3): Chain =>
    (m) => {
      const d = norm(dir);
      const pip = add(m, mul(d, 0.4));
      const dip = add(pip, mul(d, 0.25));
      return [m, pip, dip, add(dip, mul(d, 0.2))];
    };
  // Kıvrık: PIP'te ~123°, DIP'te ~40° bükülme (toplam ~160°).
  const curled: Chain = (m) => {
    const pip = add(m, mul(UP, 0.3));
    const dip = add(pip, mul(norm({ x: 0, y: 0.6, z: -0.8 }), 0.2));
    return [m, pip, dip, add(dip, mul(norm({ x: 0, y: 0.9, z: 0.43 }), 0.15))];
  };
  // Kıstırmada işaret parmağı hafif bükük öne uzanır.
  const pinchIndex: Chain = (m) => {
    const pip = add(m, mul(UP, 0.38));
    const dip = add(pip, mul(norm({ x: 0.3, y: -0.7, z: -0.6 }), 0.2));
    return [m, pip, dip, add(dip, mul(norm({ x: 0.5, y: -0.2, z: -0.8 }), 0.15))];
  };

  const shapes: Record<SynthPose, Record<keyof typeof mcp, Chain>> = {
    open: { index: straight(UP), middle: straight(UP), ring: straight(UP), pinky: straight(UP) },
    point: { index: straight(opts.indexDir ?? UP), middle: curled, ring: curled, pinky: curled },
    pinch: { index: pinchIndex, middle: curled, ring: curled, pinky: curled },
    fist: { index: curled, middle: curled, ring: curled, pinky: curled },
  };
  for (const f of Object.keys(mcp) as Array<keyof typeof mcp>) {
    shapes[pose][f](mcp[f]).forEach((p, i) => (P[base[f] + i] = p));
  }

  // Başparmak: CMC sabit, uç duruşa göre; ara eklemler hafif yaylı.
  const cmc: Vec3 = { x: -0.3, y: 0.75, z: 0 };
  let thumbTip: Vec3;
  if (pose === 'open') thumbTip = { x: -0.77, y: 0.28, z: 0 };
  else if (pose === 'pinch') thumbTip = add(P[LM.INDEX_TIP]!, { x: 0.03, y: 0.02, z: 0.01 });
  else thumbTip = { x: -0.05, y: 0.1, z: -0.2 };
  P[LM.THUMB_CMC] = cmc;
  for (let i = 1; i <= 3; i++) {
    const t = i / 3;
    const bow = pose === 'open' ? 0 : 0.05 * Math.sin(Math.PI * t);
    P[LM.THUMB_CMC + i] = {
      x: cmc.x + (thumbTip.x - cmc.x) * t - bow,
      y: cmc.y + (thumbTip.y - cmc.y) * t,
      z: cmc.z + (thumbTip.z - cmc.z) * t,
    };
  }

  // Döndür (önce roll, sonra yaw, sonra pitch), avuç merkezi etrafında.
  const pivot: Vec3 = { x: 0, y: 0.5, z: 0 };
  const rot = rotation(opts.roll ?? 0, opts.yaw ?? 0, opts.pitch ?? 0);
  const local = P.map((p) => add(rot(sub(p, pivot)), pivot));

  let a: Vec3;
  if (pose === 'point' || opts.anchorIndexTip) a = local[LM.INDEX_TIP]!;
  else if (pose === 'pinch') a = mul(add(local[LM.THUMB_TIP]!, local[LM.INDEX_TIP]!), 0.5);
  else a = local[LM.MIDDLE_MCP]!;

  const screen = local.map((p) => ({
    x: anchor.x + (p.x - a.x) * size,
    y: anchor.y + (p.y - a.y) * size,
    z: (p.z - a.z) * size,
  }));
  const world = local.map((p) => mul(sub(p, pivot), HAND_SIZE_M));
  return { screen, world };
}

/* ---- küçük vektör yardımcıları ---- */
function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function mul(a: Vec3, k: number): Vec3 {
  return { x: a.x * k, y: a.y * k, z: a.z * k };
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return mul(a, 1 / l);
}
function rotation(roll: number, yaw: number, pitch: number): (p: Vec3) => Vec3 {
  const [cr, sr, cy, sy, cp, sp] = [
    Math.cos(roll), Math.sin(roll), Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch),
  ];
  return (p) => {
    // roll: z ekseni
    let x = p.x * cr - p.y * sr;
    let y = p.x * sr + p.y * cr;
    let z = p.z;
    // yaw: y ekseni
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    // pitch: x ekseni
    [y, z] = [y * cp - z * sp, y * sp + z * cp];
    return { x, y, z };
  };
}
