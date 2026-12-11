import { describe, expect, it } from 'vitest';
import { GestureEngine, type GestureEvent } from '../src/core/gestures';
import { HandTracker } from '../src/core/handTracker';
import { recognizeStroke } from '../src/core/recognizer';
import { makeSimScript } from '../src/core/simScript';

/**
 * Uçtan uca: deneme senaryosu → el takibi + süzgeç → hareket makinesi →
 * tanıma. Tarayıcıdaki deneme kipiyle aynı hat. Laptop kamerasının gerçek
 * hızları (15 ve 30 fps) ve 60 fps denenir.
 */
function runScript(W: number, H: number, fps: number) {
  const script = makeSimScript(W, H);
  const tracker = new HandTracker();
  const engine = new GestureEngine();
  const events: GestureEvent[] = [];
  for (let i = 0; ; i++) {
    const t = (i * 1000) / fps;
    const raw = script.frame(t);
    if (raw === null) break;
    events.push(...engine.update(t, tracker.update(t, raw)));
  }
  return { script, events, engine };
}

describe.each([
  [1920, 917, 15],
  [1920, 917, 30],
  [1280, 720, 60],
  [2560, 1440, 30],
])('deneme senaryosu %ix%i @ %i fps', (W, H, fps) => {
  const { script, events, engine } = runScript(W, H, fps);
  const seq = events.map((e) => e.type).filter((t) => !t.endsWith('Move'));
  const draws = events.filter((e): e is Extract<GestureEvent, { type: 'drawEnd' }> => e.type === 'drawEnd');

  it('hareketler doğru sırayla ve eksiksiz tanınır', () => {
    expect(seq).toEqual([
      'drawStart', 'drawEnd', // daire
      'drawStart', 'drawEnd', // kare (parmak bir süre kameraya dönük)
      'grabStart', 'grabEnd',
      'scaleStart', 'scaleEnd',
      'drawStart', 'drawEnd', // eğri
    ]);
    expect(engine.mode).toBe('idle');
  });

  it('tutulan çizimler düzeltilir, tutulmayan düzeltilmez', () => {
    expect(draws.map((d) => d.snap)).toEqual([true, true, false]);
  });

  it('titrek daire kusursuz daireye döner: çap %3, merkez 2 px içinde', () => {
    const r = recognizeStroke(draws[0]!.points, 15);
    expect(r.kind).toBe('circle');
    if (r.kind !== 'circle') return;
    const exp = script.expected.circle;
    expect(Math.abs(2 * r.radius - exp.diameterPx) / exp.diameterPx).toBeLessThan(0.03);
    expect(Math.hypot(r.center.x - exp.center.x, r.center.y - exp.center.y)).toBeLessThan(2);
  });

  it('kameraya dönük parmakla çizilen kare tam kare olur: kenar %3 içinde, açı 0', () => {
    const r = recognizeStroke(draws[1]!.points, 15);
    expect(r.kind).toBe('rect');
    if (r.kind !== 'rect') return;
    const exp = script.expected.square;
    expect(r.width).toBe(r.height);
    expect(Math.abs(r.width - exp.sidePx) / exp.sidePx).toBeLessThan(0.03);
    expect(r.angle).toBe(0);
  });

  it('döndürme toplam kayması %2 içinde', () => {
    let dx = 0;
    for (const e of events) if (e.type === 'grabMove') dx += e.delta.x;
    expect(Math.abs(dx - script.expected.rotateDx) / script.expected.rotateDx).toBeLessThan(0.02);
  });

  it('ölçek oranı %1 içinde (×1.5)', () => {
    const last = events.filter((e) => e.type === 'scaleMove').at(-1);
    expect(last?.type === 'scaleMove' && Math.abs(last.ratio - 1.5)).toBeLessThan(0.015);
  });
});
