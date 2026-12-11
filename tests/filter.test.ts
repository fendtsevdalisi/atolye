import { describe, expect, it } from 'vitest';
import { DEFAULT_SMOOTHING } from '../src/core/handTracker';
import { OneEuroFilter } from '../src/core/oneEuro';
import { fitCircle } from '../src/core/recognizer';
import { rng } from './helpers';

const make = () => new OneEuroFilter(DEFAULT_SMOOTHING.minCutoff, DEFAULT_SMOOTHING.beta);
const P = (x: number, y = 0) => ({ x, y, z: 0 });

describe('OneEuroFilter', () => {
  it('sabit girdide sabit çıktı verir', () => {
    const f = make();
    for (let i = 0; i < 30; i++) expect(f.filter(P(100, 50), i * 33).x).toBeCloseTo(100, 9);
  });

  it('durgun eldeki titremeyi en az 3 kat azaltır', () => {
    const f = make();
    const rand = rng(7);
    const raw: number[] = [];
    const out: number[] = [];
    for (let i = 0; i < 300; i++) {
      const x = 500 + (rand() * 2 - 1) * 3; // ±3 px titreme
      raw.push(x);
      out.push(f.filter(P(x), i * 33.3).x);
    }
    const sd = (a: number[]) => {
      const tail = a.slice(30);
      const m = tail.reduce((s, v) => s + v, 0) / tail.length;
      return Math.sqrt(tail.reduce((s, v) => s + (v - m) ** 2, 0) / tail.length);
    };
    expect(sd(out)).toBeLessThan(sd(raw) / 3);
  });

  it('hızlı harekette geride kalmaz (gecikme < 1 kare)', () => {
    const f = make();
    const speed = 1500; // px/s, hızlı el hareketi
    let lagPx = 0;
    for (let i = 0; i <= 60; i++) {
      const t = i * 16.7;
      const x = (speed * t) / 1000;
      lagPx = x - f.filter(P(x), t).x;
    }
    expect(lagPx).toBeLessThan((speed * 16.7) / 1000);
  });

  it('çizilen daireyi elipse çevirmez (eksenler ortak süzülür)', () => {
    // Eksenleri ayrı süzen sürüm burada %2 hata veriyordu.
    const f = make();
    const R = 150;
    const out = [];
    for (let i = 0; i < 120; i++) {
      const a = (i / 90) * 2 * Math.PI; // 1.5 sn'de bir tur, 60 Hz
      const p = f.filter(P(400 + R * Math.cos(a), 300 + R * Math.sin(a)), i * 16.7);
      if (i >= 30) out.push(p);
    }
    const fit = fitCircle(out)!;
    expect(fit.relError).toBeLessThan(0.003);
    expect(Math.abs(fit.radius - R) / R).toBeLessThan(0.01);
  });

  it('aynı zaman damgası tekrar gelirse önceki değeri döner', () => {
    const f = new OneEuroFilter(1, 0);
    f.filter(P(10), 0);
    const a = f.filter(P(20), 33);
    expect(f.filter(P(999), 33)).toEqual(a);
  });
});
