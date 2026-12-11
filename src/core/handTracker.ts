import { dist } from './geometry';
import { OneEuroFilter } from './oneEuro';
import { LANDMARK_COUNT, LM, type Landmarks, type RawHand, type TrackedHand, type Vec3 } from './types';

export interface SmoothingParams {
  /** Durgunken kesim frekansı (Hz). Düşük = daha az titreme. */
  minCutoff: number;
  /** Hıza duyarlılık. Yüksek = hızlı harekette daha az gecikme. */
  beta: number;
}

/** Ekran pikseli için ayarlanmış varsayılanlar. */
export const DEFAULT_SMOOTHING: SmoothingParams = { minCutoff: 1.0, beta: 0.012 };

/** El bu süreden kısa kaybolursa aynı kimlikle geri döner (ms). */
export const LOST_GRACE_MS = 300;

interface Slot {
  id: number;
  wrist: Vec3;
  lastSeen: number;
  lastFrame: number;
  filters: OneEuroFilter[];
}

/**
 * Kare kare gelen elleri sabit kimliklerle eşler ve ekran eklemlerini süzer.
 * Kimlik bilek konumuna göre atanır (MediaPipe'ın sağ/sol etiketi ara sıra
 * karışır). Kısa kayıplarda kimlik korunur; çizim aynı ele bağlı kalır.
 */
export class HandTracker {
  private slots: Slot[] = [];
  private nextId = 1;
  private frame = 0;

  constructor(private readonly params: SmoothingParams = DEFAULT_SMOOTHING) {}

  update(tMs: number, raw: readonly RawHand[]): TrackedHand[] {
    this.frame++;
    const valid = raw.filter((h) => h.screen.length === LANDMARK_COUNT && h.world.length === LANDMARK_COUNT);

    // Eski kayıpları at.
    this.slots = this.slots.filter((s) => tMs - s.lastSeen <= LOST_GRACE_MS);

    // Tüm (slot, el) çiftlerini bilek uzaklığına göre sırala, açgözlü eşle.
    // Uzun kayıpta el daha çok yol almış olabilir: sınır kayıp süresiyle büyür.
    const pairs: Array<{ s: number; h: number; d: number }> = [];
    this.slots.forEach((slot, s) => {
      valid.forEach((hand, h) => {
        const gapFrames = Math.max(1, (tMs - slot.lastSeen) / 33);
        const limit = 1.5 * handSize(hand.screen) * Math.min(3, gapFrames);
        const d = dist(slot.wrist, hand.screen[LM.WRIST]!);
        if (d <= limit) pairs.push({ s, h, d });
      });
    });
    pairs.sort((a, b) => a.d - b.d);

    const slotForHand = new Map<number, Slot>();
    const used = new Set<number>();
    for (const p of pairs) {
      if (used.has(p.s) || slotForHand.has(p.h)) continue;
      used.add(p.s);
      slotForHand.set(p.h, this.slots[p.s]!);
    }

    const out: TrackedHand[] = [];
    valid.forEach((hand, h) => {
      let slot = slotForHand.get(h);
      if (!slot) {
        slot = this.newSlot();
        this.slots.push(slot);
      } else if (slot.lastFrame < this.frame - 1) {
        // Kayıptan dönen el: kimlik aynı, ama süzgeç geçmişi bayat →
        // sıfırla ki el eski konumdan kayarak gelmesin.
        slot.filters.forEach((f) => f.reset());
      }
      slot.lastFrame = this.frame;
      const landmarks = hand.screen.map((p, i) => slot.filters[i]!.filter(p, tMs));
      slot.wrist = hand.screen[LM.WRIST]!;
      slot.lastSeen = tMs;
      out.push({ id: slot.id, landmarks, world: hand.world });
    });
    return out;
  }

  private newSlot(): Slot {
    const filters: OneEuroFilter[] = [];
    for (let i = 0; i < LANDMARK_COUNT; i++) {
      filters.push(new OneEuroFilter(this.params.minCutoff, this.params.beta));
    }
    return { id: this.nextId++, wrist: { x: 0, y: 0, z: 0 }, lastSeen: 0, lastFrame: this.frame, filters };
  }
}

/** El boyu (ekranda): bilekten orta parmak köküne uzaklık. */
export function handSize(hand: Landmarks): number {
  return dist(hand[LM.WRIST]!, hand[LM.MIDDLE_MCP]!);
}
