import { describe, expect, it } from 'vitest';
import { MIN_HAND_FRAMES, TeachBook } from '../src/core/teachBook';
import type { TeachStep } from '../src/core/teachPlan';

const plan: TeachStep[] = [
  { type: 'draw', expect: 'line', text: 'a' },
  { type: 'pose', pose: 'open', text: 'b' },
];
const hand = { t: 0, h: [{ s: [], w: [] }] };
const bad = { ok: false, text: 'Eğri' };
const good = { ok: true, text: 'Düz çizgi ✓' };

describe('öğretme defteri', () => {
  it('çizim bitse de, kareler gelse de adım kendiliğinden değişmez', () => {
    const b = new TeachBook(plan, 0);
    for (let i = 0; i < 5000; i++) b.record(hand);
    b.draw(bad);
    b.draw(good);
    expect(b.index).toBe(0);
    expect(b.verdict).toEqual(good);
  });

  it('sıfırlama çizimi ve kareleri siler', () => {
    const b = new TeachBook(plan, 0);
    b.record(hand);
    b.draw(bad);
    b.reset(5);
    expect(b.verdict).toBeUndefined();
    expect(b.handFrames).toBe(0);
    expect(b.finish(9)).toEqual([]);
  });

  it('boş geçilen adım kaydedilmez, kısa duruş kaydı sayılmaz', () => {
    const b = new TeachBook(plan, 0);
    b.next(1);
    for (let i = 0; i < MIN_HAND_FRAMES - 1; i++) b.record(hand);
    b.next(2);
    expect(b.step).toBeUndefined();
    expect(b.finish(3)).toEqual([]);
  });

  it('geri dönüp boş geçince eski kayıt durur; yeni çizim onu değiştirir', () => {
    const b = new TeachBook(plan, 0);
    b.draw(bad);
    b.next(1);
    b.prev(2);
    expect(b.previous?.verdict).toEqual(bad);
    b.next(3);
    b.prev(4);
    b.draw(good);
    expect(b.finish(5).map((t) => t.verdict)).toEqual([good]);
  });

  it('geri dönüp sıfırlayınca eski kayıt da gider', () => {
    const b = new TeachBook(plan, 0);
    b.draw(bad);
    b.next(1);
    b.prev(2);
    b.reset(3);
    expect(b.finish(4)).toEqual([]);
  });
});
