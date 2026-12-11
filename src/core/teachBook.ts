import type { DrawVerdict, TeachStep } from './teachPlan';

/** Kayıttaki bir kare: t (ms), her el için s = ekran [x,y,z], w = 3B [x,y,z]. */
export interface RecFrame {
  t: number;
  h: Array<{ s: number[][]; w: number[][] }>;
}

export interface Trial {
  step: TeachStep;
  startT: number;
  endT: number;
  verdict?: DrawVerdict;
  frames: RecFrame[];
}

/**
 * Duruş / döndürme / ölçek adımında kaydın sayılması için gereken en az elli
 * kare (≈1 sn). Adımlar arasında gezinirken eski kayıt yanlışlıkla ezilmesin.
 */
export const MIN_HAND_FRAMES = 20;

/**
 * Öğretme oturumunun defteri. Hiçbir şey kendiliğinden ilerlemez: adım yalnız
 * next() / prev() ile değişir, reset() o adımda yapılanı siler.
 */
export class TeachBook {
  private _index = 0;
  private trial: Trial | null;
  private readonly saved = new Map<number, Trial>();

  constructor(
    readonly plan: readonly TeachStep[],
    now: number,
  ) {
    this.trial = this.fresh(now);
  }

  get index(): number {
    return this._index;
  }

  /** Şu anki adım; plan bittiyse undefined. */
  get step(): TeachStep | undefined {
    return this.plan[this._index];
  }

  /** Şu anki denemede kaydedilmeye değer veri var mı. */
  get hasData(): boolean {
    const t = this.trial;
    if (!t) return false;
    if (t.step.type === 'draw') return t.verdict !== undefined;
    return this.handFrames >= MIN_HAND_FRAMES;
  }

  get handFrames(): number {
    return this.trial?.frames.reduce((n, f) => n + (f.h.length > 0 ? 1 : 0), 0) ?? 0;
  }

  get verdict(): DrawVerdict | undefined {
    return this.trial?.verdict;
  }

  /** Bu adım için daha önce (geri dönmeden önce) alınmış kayıt. */
  get previous(): Trial | undefined {
    return this.saved.get(this._index);
  }

  record(f: RecFrame): void {
    this.trial?.frames.push(f);
  }

  /** Çizim adımında son çizimin sonucu. Birden çok çizimde sonuncusu geçerli. */
  draw(verdict: DrawVerdict): void {
    if (this.trial?.step.type === 'draw') this.trial.verdict = verdict;
  }

  /** Bu adımda çizilen / kaydedilen her şeyi sil, baştan başla. */
  reset(now: number): void {
    this.saved.delete(this._index);
    this.trial = this.fresh(now);
  }

  next(now: number): void {
    if (this._index >= this.plan.length) return;
    this.commit(now);
    this._index++;
    this.trial = this.fresh(now);
  }

  prev(now: number): void {
    if (this._index === 0) return;
    this.commit(now);
    this._index--;
    this.trial = this.fresh(now);
  }

  /** Kaydedilen denemeler, plan sırasında (süren deneme dahil). */
  finish(now: number): Trial[] {
    this.commit(now);
    return [...this.saved.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
  }

  private commit(now: number): void {
    if (!this.trial || !this.hasData) return;
    this.trial.endT = now;
    this.saved.set(this._index, this.trial);
  }

  private fresh(now: number): Trial | null {
    const step = this.plan[this._index];
    return step ? { step, startT: now, endT: 0, frames: [] } : null;
  }
}
