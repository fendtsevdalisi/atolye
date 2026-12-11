import type { Vec3 } from './types';

/**
 * One Euro filtresi (Casiez ve ark. 2012), nokta (vektör) sürümü.
 * Yavaş harekette titremeyi güçlü süzer, hızlı harekette süzmeyi gevşetir:
 * el sabitken şekil titremez, el hızlıyken gecikme hissedilmez.
 *
 * Tüm eksenler TEK kesim frekansıyla süzülür; kesim x-y düzlemindeki hızın
 * büyüklüğünden hesaplanır. Eksenleri ayrı süzmek her eksene farklı gecikme
 * verir ve çizilen daireyi elipse çevirir (testle doğrulandı).
 */
export class OneEuroFilter {
  private prev: Vec3 | null = null;
  private dPrev: Vec3 = { x: 0, y: 0, z: 0 };
  private tPrev = 0;

  constructor(
    private readonly minCutoff: number,
    private readonly beta: number,
    private readonly dCutoff = 1.0,
  ) {}

  reset(): void {
    this.prev = null;
    this.dPrev = { x: 0, y: 0, z: 0 };
  }

  /** p: ham nokta, tMs: milisaniye zaman damgası (artan). */
  filter(p: Vec3, tMs: number): Vec3 {
    if (this.prev === null) {
      this.prev = { ...p };
      this.tPrev = tMs;
      return { ...p };
    }
    const dt = (tMs - this.tPrev) / 1000;
    if (dt <= 0) return { ...this.prev };
    this.tPrev = tMs;

    const aD = alpha(dt, this.dCutoff);
    const d: Vec3 = {
      x: lerp(this.dPrev.x, (p.x - this.prev.x) / dt, aD),
      y: lerp(this.dPrev.y, (p.y - this.prev.y) / dt, aD),
      z: lerp(this.dPrev.z, (p.z - this.prev.z) / dt, aD),
    };
    const a = alpha(dt, this.minCutoff + this.beta * Math.hypot(d.x, d.y));
    const out: Vec3 = {
      x: lerp(this.prev.x, p.x, a),
      y: lerp(this.prev.y, p.y, a),
      z: lerp(this.prev.z, p.z, a),
    };
    this.prev = out;
    this.dPrev = d;
    return { ...out };
  }
}

function alpha(dt: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
