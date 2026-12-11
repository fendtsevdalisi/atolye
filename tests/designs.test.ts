import { describe, expect, it } from 'vitest';
import { DESIGNS, flangeDesign } from '../src/core/designs';

const radius = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

describe('örnek flanş', () => {
  const [flange, bush, shaft] = flangeDesign().parts;

  it('adres çubuğundan açılabilir', () => {
    expect(DESIGNS.ornek!().id).toBe('ornek');
  });

  it('flanşta bir mil deliği ve 6 cıvata deliği var, hepsi gövdenin içinde', () => {
    expect(flange!.outline.holes).toHaveLength(7);
    for (const h of flange!.outline.holes!) for (const p of h) expect(radius(p)).toBeLessThan(60);
  });

  it('burç deliğe, mil burca tam oturur', () => {
    expect(radius(bush!.outline.points[0]!)).toBeCloseTo(radius(flange!.outline.holes![0]![0]!));
    expect(radius(shaft!.outline.points[0]!)).toBeCloseTo(radius(bush!.outline.holes![0]![0]!));
  });
});
