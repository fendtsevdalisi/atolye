import { dist, mid } from './geometry';
import { classifyPose, PINCH_EXIT, type Pose, type PoseMemory } from './pose';
import type { TrackedHand, Vec2 } from './types';

export type GestureEvent =
  | { type: 'drawStart'; p: Vec2 }
  | { type: 'drawMove'; p: Vec2 }
  /** snap: kullanıcı sonda elini sabit tuttu → şekil kusursuzlaştırılsın. */
  | { type: 'drawEnd'; points: Vec2[]; snap: boolean }
  | { type: 'grabStart'; p: Vec2 }
  | { type: 'grabMove'; p: Vec2; delta: Vec2 }
  | { type: 'grabEnd' }
  /** angle: iki el arasındaki doğrunun ekrandaki açısı (radyan, y aşağı). */
  | { type: 'scaleStart'; center: Vec2; distance: number; angle: number }
  /** turn: eller başlangıçtan beri kaç radyan döndü (ekranda saat yönü +). */
  | { type: 'scaleMove'; center: Vec2; ratio: number; turn: number }
  | { type: 'scaleEnd' }
  /** Yalnız döndür/büyüt aracında: başparmak-işaret açıklığı ile yakınlaştırma. */
  | { type: 'zoomStart' }
  /** spread: açıklığın son kareden beri değişimi (+ = parmaklar ayrıldı). */
  | { type: 'zoomMove'; spread: number }
  | { type: 'zoomEnd' }
  /** Art arda kısa kıstırmalar ("dokunma"): count 2 ya da 3. */
  | { type: 'taps'; count: number; p: Vec2 };

/**
 * idle    : bekliyor
 * draw    : işaret parmağıyla çiziyor
 * grab    : tek el kıstırıyor (döndürme)
 * scale   : iki el kıstırıyor (büyütme/küçültme)
 * zoom    : başparmak-işaret açıklığıyla yakınlaştırıyor
 * release : hareket bitti, eller bırakana kadar yeni tutma başlamaz
 */
export type Mode = 'idle' | 'draw' | 'grab' | 'scale' | 'zoom' | 'release';

/**
 * Tutarken parmaklar bu açıklığın altında kaldıkça bırakılmış sayılmaz.
 * Gerçek kayıtta yumruk gibi kıstırmada el dönünce tutuş kopuyordu.
 */
export const HOLD_GAP = 0.55;
/** Bırakma beklerken tek el bu kadar kıstırmayı sürdürürse yeniden tutar (ms). */
export const REGRAB_MS = 500;
/** Dokunma: bundan kısa süren kıstırma (ms). */
export const TAP_MAX_MS = 350;
/** İki dokunma arasında en fazla boşluk (ms). */
export const TAP_GAP_MS = 500;
/** Dokunma sırasında kayma en fazla el boyunun bu katı. */
export const TAP_MOVE_RATIO = 0.35;
/** Yakınlaştırma, L duruşu (işaret açık, başparmak ayrık) bu kadar sabit tutulunca başlar (ms). */
export const ZOOM_HOLD_MS = 500;
/** Parmaklar bu süre içinde açıktan kapanırsa yakınlaştırma değil dokunmadır (ms). */
export const SNAP_PINCH_MS = 250;

/**
 * Klavyeden seçilen araç:
 * draw: yalnız çizim (kıstırma hiçbir şey yapmaz)
 * edit: yalnız döndürme ve büyütme/küçültme (işaret parmağı çizmez)
 * all : ikisi birden (deneme kipi ve testler)
 */
export type Tool = 'draw' | 'edit' | 'all';

/** Çizime başlamak için kaç kare üst üste işaret duruşu gerekir. */
export const DRAW_ENTER_FRAMES = 2;
/** Çizimi bitirmek için açık el / yumruk kaç kare sürmeli. */
export const STOP_FRAMES = 2;
/** Kıstırmanın bırakıldığını kabul etmek için kaç kare. */
export const RELEASE_FRAMES = 2;
/**
 * El bu süreden uzun görünmezse süren hareket biter (ms). Daha kısa
 * kayıplarda (bulanık kare, parmak kameraya dönük) hareket kesilmez.
 */
export const LOST_MS = 300;
/** Çizgiye yeni nokta eklemek için en az kayma (px). */
export const DRAW_MIN_STEP = 2;
/** Çizim sonunda parmak bu kadar sabit durursa şekil düzeltilir (ms). */
export const DWELL_MS = 500;
/** "Sabit" sayılan kıpırdama yarıçapı: el boyunun bu oranı (en az DWELL_MIN_PX). */
export const DWELL_RADIUS_RATIO = 0.1;
export const DWELL_MIN_PX = 10;
/** Düzeltme için çizilmiş yol en az el boyunun bu katı olmalı (başta bekleme sayılmasın). */
export const DWELL_MIN_PATH_RATIO = 1.0;

/**
 * Çizim kuralı (Samsung Notes gibi):
 *  - işaret duruşuyla başlar,
 *  - sonda parmak sabit tutulursa biter ve şekil KUSURSUZLAŞTIRILIR (snap),
 *  - el açılır / yumruk / kıstırma / el kadrajdan çıkarsa biter, çizim
 *    OLDUĞU GİBİ kalır.
 * Parmak bir an belirsizleşirse (ör. kameraya dönük) çizim sürer.
 */
export class GestureEngine {
  private _mode: Mode = 'idle';
  private memory = new Map<number, PoseMemory>();
  private lastSeen = new Map<number, number>();
  private _poses = new Map<number, Pose>();

  private pointCandidate: number | null = null;
  private pointFrames = 0;

  private drawHand = -1;
  private stopFrames = 0;
  private stroke: Vec2[] = [];
  private pathLen = 0;
  private dwellAnchor: Vec2 | null = null;
  private dwellStart = 0;
  /** Bekleme başladığında çizginin uzunluğu (sonrası titreme). */
  private dwellIndex = 0;
  private _dwell = 0;

  private grabHand = -1;
  private lastGrab: Vec2 | null = null;
  private releaseFrames = 0;
  private regrab: { id: number; t: number } | null = null;
  private zoomPinchT: number | null = null;

  private scaleHands: [number, number] = [-1, -1];
  private scaleD0 = 1;
  private scaleLastAngle = 0;
  private scaleTurn = 0;

  private grabStartT = 0;
  private grabStartP: Vec2 = { x: 0, y: 0 };
  private grabMoved = 0;
  private grabSize = 1;
  private taps: { count: number; t: number; p: Vec2 } | null = null;

  private zoomHand = -1;
  private zoomGap = 0;
  /** Son SNAP_PINCH_MS içindeki açıklık değerleri. */
  private zoomTrail: Array<{ t: number; gap: number }> = [];
  private zoomWait: { id: number; t: number; tip: Vec2 } | null = null;

  private _tool: Tool = 'all';

  get tool(): Tool {
    return this._tool;
  }

  /** Aracı değiştirir; süren hareket düzgünce bitirilir (yarım çizim kaybolmaz). */
  setTool(tool: Tool): GestureEvent[] {
    const ev: GestureEvent[] = [];
    if (tool === this._tool) return ev;
    if (this._mode === 'draw') this.finishDraw(ev, false);
    else if (this._mode === 'grab') ev.push({ type: 'grabEnd' });
    else if (this._mode === 'scale') ev.push({ type: 'scaleEnd' });
    else if (this._mode === 'zoom') ev.push({ type: 'zoomEnd' });
    this.reset();
    this._tool = tool;
    return ev;
  }

  get mode(): Mode {
    return this._mode;
  }

  /** Son karedeki el duruşları (ekranda göstermek için). */
  get poses(): ReadonlyMap<number, Pose> {
    return this._poses;
  }

  get currentStroke(): readonly Vec2[] {
    return this.stroke;
  }

  /** Düzeltme beklemesinin ilerlemesi 0..1 (ekranda dolan halka için). */
  get dwellProgress(): number {
    return this._mode === 'draw' ? this._dwell : 0;
  }

  /** Bekleme halkasının konumu (çizen parmak ucu). */
  get dwellPoint(): Vec2 | null {
    return this._mode === 'draw' ? this.dwellAnchor : null;
  }

  /** Süren hareketi olaysız iptal et (sahne sıfırlanınca yarım çizgi kalmasın). */
  reset(): void {
    this._mode = 'idle';
    this.stroke = [];
    this.pathLen = 0;
    this.dwellAnchor = null;
    this._dwell = 0;
    this.pointCandidate = null;
    this.pointFrames = 0;
    this.taps = null;
    this.zoomWait = null;
    this.regrab = null;
  }

  update(tMs: number, hands: readonly TrackedHand[]): GestureEvent[] {
    this.updatePoses(tMs, hands);
    const ev: GestureEvent[] = [];
    const pinchers = [...this._poses.entries()].filter(([, p]) => p.pinching);

    switch (this._mode) {
      case 'draw':
        this.stepDraw(tMs, ev);
        break;
      case 'grab':
        this.stepGrab(tMs, pinchers, ev);
        break;
      case 'scale':
        this.stepScale(tMs, pinchers.length, ev);
        break;
      case 'zoom':
        this.stepZoom(tMs, pinchers.length, ev);
        break;
      case 'release':
        // Eller bırakıp işaret duruşundan da çıkana kadar yeni hareket yok.
        if (
          (this._tool === 'draw' || pinchers.length === 0) &&
          (this._tool === 'edit' || ![...this._poses.values()].some((p) => this.points(p)))
        ) {
          this._mode = 'idle';
          this.regrab = null;
        } else if (this._tool === 'edit') {
          this.stepRelease(tMs, pinchers, ev);
        }
        break;
      case 'idle':
        this.stepIdle(tMs, this._tool === 'draw' ? [] : pinchers, ev);
        break;
    }
    // Üçüncü dokunma gelmediyse ikili dokunma kesinleşir.
    if (this.taps && this._mode !== 'grab' && tMs - this.taps.t > TAP_GAP_MS) {
      if (this.taps.count >= 2) ev.push({ type: 'taps', count: 2, p: this.taps.p });
      this.taps = null;
    }
    return ev;
  }

  private stepDraw(tMs: number, ev: GestureEvent[]): void {
    // Kıstırma burada bilerek yok sayılır: gerçek kayıtta çizerken başparmak
    // işarete yaklaşınca çizim yarıda kesiliyordu.
    const d = this._poses.get(this.drawHand);
    if (!d) {
      this.dwellAnchor = null;
      this._dwell = 0;
      if (this.lostFor(this.drawHand, tMs) > LOST_MS) this.finishDraw(ev, false);
      return;
    }
    if (d.open || d.fist) {
      this._dwell = 0;
      if (++this.stopFrames >= STOP_FRAMES) this.finishDraw(ev, false);
      return;
    }
    this.stopFrames = 0;

    const tip = d.indexTip;
    const last = this.stroke[this.stroke.length - 1];
    if (!last || dist(last, tip) >= DRAW_MIN_STEP) {
      if (last) this.pathLen += dist(last, tip);
      this.stroke.push(tip);
      ev.push({ type: 'drawMove', p: tip });
    }

    // Sabit tutma: parmak küçük bir dairenin içinde kaldıkça süre işler.
    const radius = Math.max(DWELL_MIN_PX, DWELL_RADIUS_RATIO * d.size);
    if (!this.dwellAnchor || dist(this.dwellAnchor, tip) > radius) {
      this.dwellAnchor = tip;
      this.dwellIndex = this.stroke.length;
      this.dwellStart = tMs;
      this._dwell = 0;
      return;
    }
    if (this.pathLen < DWELL_MIN_PATH_RATIO * d.size) {
      this._dwell = 0; // daha çizim yapılmadı; başlangıçtaki bekleme sayılmaz
      this.dwellStart = tMs;
      return;
    }
    this._dwell = Math.min(1, (tMs - this.dwellStart) / DWELL_MS);
    if (this._dwell >= 1) this.finishDraw(ev, true);
  }

  private stepGrab(tMs: number, pinchers: Array<[number, Pose]>, ev: GestureEvent[]): void {
    // İkinci el kıstırınca büyütmeye geçilir (ilk elin tutuşu gevşek olsa da).
    const other = pinchers.find(([id]) => id !== this.grabHand);
    const mine = this._poses.get(this.grabHand);
    if (other && mine && this.holds(mine)) {
      ev.push({ type: 'grabEnd' });
      this.taps = null;
      this.startScale([this.grabHand, mine], other, ev);
      return;
    }
    const g = this._poses.get(this.grabHand);
    if (!g) {
      this.lastGrab = null; // geri gelince sıçrama olmasın
      if (this.lostFor(this.grabHand, tMs) > LOST_MS) this.endGrab(tMs, pinchers.length, ev);
      return;
    }
    if (!this.holds(g)) {
      if (++this.releaseFrames >= RELEASE_FRAMES) this.endGrab(tMs, pinchers.length, ev);
      return;
    }
    this.releaseFrames = 0;
    this.grabMoved = Math.max(this.grabMoved, dist(this.grabStartP, g.pinchPoint));
    if (this.lastGrab) {
      const delta = { x: g.pinchPoint.x - this.lastGrab.x, y: g.pinchPoint.y - this.lastGrab.y };
      ev.push({ type: 'grabMove', p: g.pinchPoint, delta });
    }
    this.lastGrab = g.pinchPoint;
  }

  private stepScale(tMs: number, pinchCount: number, ev: GestureEvent[]): void {
    const [ia, ib] = this.scaleHands;
    const a = this._poses.get(ia);
    const b = this._poses.get(ib);
    if (!a || !b) {
      const lost = Math.max(a ? 0 : this.lostFor(ia, tMs), b ? 0 : this.lostFor(ib, tMs));
      if (lost > LOST_MS) this.endScale(pinchCount, ev);
      return;
    }
    if (!this.holds(a) || !this.holds(b)) {
      if (++this.releaseFrames >= RELEASE_FRAMES) this.endScale(pinchCount, ev);
      return;
    }
    this.releaseFrames = 0;
    const angle = angleOf(a.pinchPoint, b.pinchPoint);
    this.scaleTurn += wrap(angle - this.scaleLastAngle);
    this.scaleLastAngle = angle;
    ev.push({
      type: 'scaleMove',
      center: mid(a.pinchPoint, b.pinchPoint),
      ratio: dist(a.pinchPoint, b.pinchPoint) / this.scaleD0,
      turn: this.scaleTurn,
    });
  }

  private stepZoom(tMs: number, pinchCount: number, ev: GestureEvent[]): void {
    const z = this._poses.get(this.zoomHand);
    if (!z) {
      if (this.lostFor(this.zoomHand, tMs) > LOST_MS) this.endZoom(ev);
      return;
    }
    const pinchers = [...this._poses.entries()].filter(([, p]) => p.pinching);
    if (pinchers.length >= 2) {
      ev.push({ type: 'zoomEnd' });
      this.startScale(pinchers[0]!, pinchers[1]!, ev);
      return;
    }
    // Yakınlaştıran elin parmakları kapanıp öyle kalırsa kullanıcı tutmak istiyor.
    this.zoomPinchT = z.pinching ? (this.zoomPinchT ?? tMs) : null;
    if (this.zoomPinchT !== null && tMs - this.zoomPinchT >= REGRAB_MS) {
      ev.push({ type: 'zoomEnd' });
      this.startGrab(tMs, this.zoomHand, z, ev);
      return;
    }
    const otherPinch = pinchCount > (z.pinching ? 1 : 0);
    if (otherPinch || z.open || z.fist) {
      if (++this.stopFrames >= STOP_FRAMES) this.endZoom(ev);
      return;
    }
    this.stopFrames = 0;
    this.zoomTrail = this.zoomTrail.filter((s) => tMs - s.t <= SNAP_PINCH_MS);
    const before = this.zoomTrail[0];
    // Ani kapanış: kullanıcı dokunuyor. O sırada uygulanan yakınlaştırma geri alınır.
    if (z.pinching && before && before.gap >= PINCH_EXIT + SNAP_MARGIN) {
      ev.push({ type: 'zoomMove', spread: before.gap - this.zoomGap }, { type: 'zoomEnd' });
      this.startGrab(tMs, this.zoomHand, z, ev);
      return;
    }
    ev.push({ type: 'zoomMove', spread: z.gap - this.zoomGap });
    this.zoomGap = z.gap;
    this.zoomTrail.push({ t: tMs, gap: z.gap });
  }

  private endZoom(ev: GestureEvent[]): void {
    ev.push({ type: 'zoomEnd' });
    this._mode = 'release';
  }

  /** Tek el, L duruşu, kısa süre sabit → yakınlaştırma başlar. */
  private waitZoom(tMs: number, ev: GestureEvent[]): void {
    const only = this._poses.size === 1 ? [...this._poses.entries()][0]! : null;
    if (!only || !isL(only[1])) {
      this.zoomWait = null;
      return;
    }
    const [id, pose] = only;
    const w = this.zoomWait;
    if (!w || w.id !== id || dist(w.tip, pose.indexTip) > Math.max(DWELL_MIN_PX, 2 * DWELL_RADIUS_RATIO * pose.size)) {
      this.zoomWait = { id, t: tMs, tip: pose.indexTip };
      return;
    }
    if (tMs - w.t < ZOOM_HOLD_MS) return;
    this.zoomWait = null;
    this.taps = null;
    this.zoomHand = id;
    this.zoomGap = pose.gap;
    this.zoomTrail = [{ t: tMs, gap: pose.gap }];
    this.zoomPinchT = null;
    this.stopFrames = 0;
    this._mode = 'zoom';
    ev.push({ type: 'zoomStart' });
  }

  private stepIdle(tMs: number, pinchers: Array<[number, Pose]>, ev: GestureEvent[]): void {
    if (pinchers.length >= 2) return this.startScale(pinchers[0]!, pinchers[1]!, ev);
    if (pinchers.length === 1) return this.startGrab(tMs, pinchers[0]![0], pinchers[0]![1], ev);
    if (this._tool === 'edit') return this.waitZoom(tMs, ev);
    const pointer = [...this._poses.entries()].find(([, p]) => this.points(p));
    if (!pointer) {
      this.pointCandidate = null;
      this.pointFrames = 0;
      return;
    }
    const [id, pose] = pointer;
    if (this.pointCandidate !== id) {
      this.pointCandidate = id;
      this.pointFrames = 0;
    }
    if (++this.pointFrames >= DRAW_ENTER_FRAMES) {
      this._mode = 'draw';
      this.drawHand = id;
      this.stopFrames = 0;
      this.stroke = [pose.indexTip];
      this.pathLen = 0;
      this.dwellAnchor = null;
      this._dwell = 0;
      this.pointCandidate = null;
      this.pointFrames = 0;
      ev.push({ type: 'drawStart', p: pose.indexTip });
    }
  }

  /** Çizim duruşu. Çizim aracında başparmağın yeri önemsizdir. */
  private points(p: Pose): boolean {
    if (this._tool !== 'draw') return p.pointing;
    return p.fingers.index === 'ext' && p.fingers.middle === 'curl' && p.fingers.ring === 'curl';
  }

  /**
   * Hareket bitmiş ama el hâlâ kıstırıyor: iki el kıstırıyorsa hemen büyütmeye
   * dönülür, tek el ısrar ederse yeniden tutulur. (Eskiden iki el de tamamen
   * açılana kadar hiçbir şey olmuyordu.)
   */
  private stepRelease(tMs: number, pinchers: Array<[number, Pose]>, ev: GestureEvent[]): void {
    if (pinchers.length >= 2) {
      this.regrab = null;
      return this.startScale(pinchers[0]!, pinchers[1]!, ev);
    }
    const only = pinchers[0];
    if (!only) {
      this.regrab = null;
      return;
    }
    if (this.regrab?.id !== only[0]) this.regrab = { id: only[0], t: tMs };
    else if (tMs - this.regrab.t >= REGRAB_MS) this.startGrab(tMs, only[0], only[1], ev);
  }

  /** Süren tutuşta el hâlâ tutuyor mu. */
  private holds(p: Pose): boolean {
    return p.pinching || (this._tool === 'edit' && !p.open && p.gap < HOLD_GAP);
  }

  private startGrab(tMs: number, id: number, pose: Pose, ev: GestureEvent[]): void {
    this.grabHand = id;
    this.lastGrab = pose.pinchPoint;
    this.releaseFrames = 0;
    this.grabStartT = tMs;
    this.grabStartP = pose.pinchPoint;
    this.grabMoved = 0;
    this.grabSize = pose.size;
    this.zoomWait = null;
    this.regrab = null;
    this._mode = 'grab';
    ev.push({ type: 'grabStart', p: pose.pinchPoint });
  }

  private updatePoses(tMs: number, hands: readonly TrackedHand[]): void {
    const next = new Map<number, Pose>();
    for (const h of hands) {
      const pose = classifyPose(h.landmarks, h.world, this.memory.get(h.id));
      next.set(h.id, pose);
      this.memory.set(h.id, { pinching: pose.pinching, fingers: pose.fingers });
      this.lastSeen.set(h.id, tMs);
    }
    // Uzun süredir görünmeyen ellerin hafızasını temizle.
    for (const [id, t] of this.lastSeen) {
      if (tMs - t > 5 * LOST_MS) {
        this.lastSeen.delete(id);
        this.memory.delete(id);
      }
    }
    this._poses = next;
  }

  private lostFor(id: number, tMs: number): number {
    const t = this.lastSeen.get(id);
    return t === undefined ? Infinity : tMs - t;
  }

  private finishDraw(ev: GestureEvent[], snap: boolean): void {
    // Sonda tutarken biriken titreme noktaları şekle sahte köşe ekliyordu.
    const points = snap ? this.stroke.slice(0, Math.max(1, this.dwellIndex)) : this.stroke;
    ev.push({ type: 'drawEnd', points, snap });
    this.stroke = [];
    this.pathLen = 0;
    this.dwellAnchor = null;
    this._dwell = 0;
    // Düzeltmeden sonra el hâlâ işaret duruşunda: hemen yeni çizim başlamasın.
    this._mode = snap ? 'release' : 'idle';
  }

  private endGrab(tMs: number, pinchCount: number, ev: GestureEvent[]): void {
    ev.push({ type: 'grabEnd' });
    this.countTap(tMs, ev);
    this._mode = pinchCount > 0 ? 'release' : 'idle';
  }

  private countTap(tMs: number, ev: GestureEvent[]): void {
    if (this._tool !== 'edit') return;
    const short = tMs - this.grabStartT <= TAP_MAX_MS && this.grabMoved <= TAP_MOVE_RATIO * this.grabSize;
    if (!short) {
      this.taps = null;
      return;
    }
    const prev = this.taps;
    const same = !!prev && this.grabStartT - prev.t <= TAP_GAP_MS && dist(prev.p, this.grabStartP) <= this.grabSize;
    const count = same ? prev!.count + 1 : 1;
    const p = same ? prev!.p : this.grabStartP;
    if (count >= 3) {
      ev.push({ type: 'taps', count: 3, p });
      this.taps = null;
    } else {
      this.taps = { count, t: tMs, p };
    }
  }

  private endScale(pinchCount: number, ev: GestureEvent[]): void {
    ev.push({ type: 'scaleEnd' });
    this._mode = pinchCount > 0 ? 'release' : 'idle';
  }

  private startScale(a: [number, Pose], b: [number, Pose], ev: GestureEvent[]): void {
    this.scaleHands = [a[0], b[0]];
    this.scaleD0 = Math.max(1, dist(a[1].pinchPoint, b[1].pinchPoint));
    this.releaseFrames = 0;
    this._mode = 'scale';
    this.zoomWait = null;
    this.scaleLastAngle = angleOf(a[1].pinchPoint, b[1].pinchPoint);
    this.scaleTurn = 0;
    ev.push({
      type: 'scaleStart',
      center: mid(a[1].pinchPoint, b[1].pinchPoint),
      distance: this.scaleD0,
      angle: this.scaleLastAngle,
    });
  }
}

/** Ani kapanış sayılmak için önceki açıklığın kıstırma bırakma eşiğini aşma payı. */
const SNAP_MARGIN = 0.05;

/** L duruşu: işaret açık, orta ve yüzük kıvrık, başparmak belirgin ayrık. */
function isL(p: Pose): boolean {
  return !p.pinching && p.gap >= PINCH_EXIT && p.fingers.index === 'ext' && p.fingers.middle === 'curl' && p.fingers.ring === 'curl';
}

function angleOf(a: Vec2, b: Vec2): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** Açı farkını (-π, π] aralığına getirir. */
function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
