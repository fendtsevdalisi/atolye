import { describe, expect, it } from 'vitest';
import { judgeDraw, makeTeachPlan } from '../src/core/teachPlan';

describe('öğretme planı', () => {
  it('her şekilden 3 deneme ve duruş/döndürme/ölçek adımları var', () => {
    const plan = makeTeachPlan();
    const draws = plan.filter((s) => s.type === 'draw');
    expect(draws).toHaveLength(15);
    for (const t of ['circle', 'square', 'rect', 'triangle', 'line']) {
      expect(draws.filter((s) => s.type === 'draw' && s.expect === t)).toHaveLength(3);
    }
    expect(plan.some((s) => s.type === 'pose')).toBe(true);
    expect(plan.some((s) => s.type === 'grab')).toBe(true);
    expect(plan.some((s) => s.type === 'scale')).toBe(true);
  });
});

describe('çizim değerlendirme', () => {
  const sq = { kind: 'rect', center: { x: 0, y: 0 }, width: 50, height: 50, angle: 0 } as const;
  const rc = { kind: 'rect', center: { x: 0, y: 0 }, width: 80, height: 50, angle: 0 } as const;
  it('doğru şekil ✓', () => {
    expect(judgeDraw('square', true, sq)).toEqual({ ok: true, text: 'Kare ✓' });
    expect(judgeDraw('rect', true, rc).ok).toBe(true);
  });
  it('kare istenip dikdörtgen çıkarsa ✗ ve açıklama', () => {
    expect(judgeDraw('square', true, rc)).toEqual({ ok: false, text: 'Kare bekleniyordu, dikdörtgen çıktı' });
  });
  it('parmak tutulmadıysa ✗', () => {
    expect(judgeDraw('circle', false, null).ok).toBe(false);
  });
});
