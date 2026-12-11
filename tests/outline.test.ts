import { pickAxis, stretchOutline } from '../src/core/outline';
import { describe, expect, it } from 'vitest';
import {
  outlineDims,
  rawOutline,
  scaleOutline,
  shapeToMm,
  shapeToOutline,
  snappedScale,
  snapShapeMm,
} from '../src/core/outline';
import { circlePoints } from './helpers';

describe('dış hat ve ölçüler', () => {
  it('daire: Ø yazısı ve ana ölçü = çap', () => {
    const o = shapeToOutline({ kind: 'circle', center: { x: 0, y: 0 }, radius: 60 });
    expect(o.closed).toBe(true);
    expect(outlineDims(o)).toEqual({ primary: 120, text: 'Ø 120 mm' });
  });
  it('dikdörtgen: G × Y; kare: □', () => {
    const r = shapeToOutline({ kind: 'rect', center: { x: 0, y: 0 }, width: 80, height: 40, angle: 0.3 });
    expect(outlineDims(r).text).toBe('80 × 40 mm');
    const s = shapeToOutline({ kind: 'rect', center: { x: 0, y: 0 }, width: 50, height: 50, angle: 0 });
    expect(outlineDims(s).text).toBe('□ 50 mm');
  });
  it('üçgen: üç kenar', () => {
    const o = shapeToOutline({ kind: 'triangle', corners: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 40 }] });
    expect(outlineDims(o)).toEqual({ primary: 50, text: '△ 30 · 50 · 40 mm' });
  });
  it('çizgi: boy; açık hat', () => {
    const o = shapeToOutline({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 30, y: 40 } });
    expect(o.closed).toBe(false);
    expect(outlineDims(o).text).toBe('50 mm');
  });
});

describe('birim çevirme ve yuvarlama', () => {
  const toMm = (p: { x: number; y: number }) => ({ x: p.x / 2, y: -p.y / 2 }); // 2 px = 1 mm, y ters

  it('px → mm: yarıçap ölçeklenir, dikdörtgen açısı y dönüşüyle ters olur', () => {
    const c = shapeToMm({ kind: 'circle', center: { x: 100, y: 50 }, radius: 61 }, toMm, 2);
    expect(c).toEqual({ kind: 'circle', center: { x: 50, y: -25 }, radius: 30.5 });
    const r = shapeToMm({ kind: 'rect', center: { x: 0, y: 0 }, width: 100, height: 40, angle: 0.2 }, toMm, 2);
    expect(r).toMatchObject({ width: 50, height: 20, angle: -0.2 });
  });

  it('daire çapı, dikdörtgen kenarları, çizgi boyu tam mm olur', () => {
    // Yuvarlanan ÇAP: 60.4 → 60, 60.6 → 61.
    expect(snapShapeMm({ kind: 'circle', center: { x: 0, y: 0 }, radius: 30.2 }, 1, 2)).toMatchObject({ radius: 30 });
    expect(snapShapeMm({ kind: 'circle', center: { x: 0, y: 0 }, radius: 30.3 }, 1, 2)).toMatchObject({ radius: 30.5 });
    expect(snapShapeMm({ kind: 'rect', center: { x: 0, y: 0 }, width: 80.6, height: 39.2, angle: 0 }, 1, 2)).toMatchObject({ width: 81, height: 39 });
    const l = snapShapeMm({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 30.4, y: 0 } }, 1, 2);
    expect(l.kind === 'line' && l.b.x - l.a.x).toBeCloseTo(30, 9);
  });

  it('ölçekleme ana ölçüyü 1 mm adıma oturtur', () => {
    const o = shapeToOutline({ kind: 'circle', center: { x: 0, y: 0 }, radius: 60 });
    const k = snappedScale(120, 120 * 1.4137, 1, 2);
    expect(outlineDims(scaleOutline(o, k)).primary).toBeCloseTo(170, 6);
  });
});

describe('düzeltilmeyen çizim', () => {
  it('kapanan çizim levha, açık çizim tel olur', () => {
    expect(rawOutline(circlePoints({ x: 300, y: 300 }, 100, 60, 0, 360), 15)).toMatchObject({ kind: 'freeform', closed: true });
    expect(rawOutline(circlePoints({ x: 300, y: 300 }, 100, 30, 0, 150), 15)).toMatchObject({ kind: 'curve', closed: false });
  });
  it('çok küçük çizim yok sayılır', () => {
    expect(rawOutline(circlePoints({ x: 0, y: 0 }, 3, 20), 15)).toBeNull();
  });
});

describe('eksenel büyütme', () => {
  const box = shapeToOutline({ kind: 'rect', center: { x: 0, y: 0 }, width: 40, height: 20, angle: 0 });
  const front = { x: { x: 1, y: 0 }, y: { x: 0, y: -1 }, z: { x: 0, y: 0 } };
  const side = { x: { x: 0.1, y: 0 }, y: { x: 0, y: -1 }, z: { x: 1, y: 0 } };
  it('karşıdan: yan yana → en, alt alta → boy, çapraz → üçü', () => {
    expect(pickAxis(0.1, front)).toBe('x');
    expect(pickAxis(Math.PI, front)).toBe('x');
    expect(pickAxis(-Math.PI / 2, front)).toBe('y');
    expect(pickAxis(Math.PI / 4, front)).toBe('all');
  });
  it('yandan: yan yana → kalınlık', () => {
    expect(pickAxis(0, side)).toBe('z');
    expect(pickAxis(Math.PI / 2, side)).toBe('y');
  });
  it('yalnız seçilen eksen büyür', () => {
    expect(outlineDims(stretchOutline(box, 'x', 1.5, 1, 2)).text).toBe('60 × 20 mm');
    expect(outlineDims(stretchOutline(box, 'y', 2, 1, 2)).text).toBe('□ 40 mm');
    expect(outlineDims(stretchOutline(box, 'all', 2, 1, 2)).text).toBe('80 × 40 mm');
  });
});
