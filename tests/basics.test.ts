import { describe, expect, it } from 'vitest';
import { snap } from '../src/core/geometry';
import { makeCoverMapper } from '../src/core/mapping';

describe('snap', () => {
  it('en yakın adıma yuvarlar', () => {
    expect(snap(37.3, 1)).toBe(37);
    expect(snap(37.6, 1)).toBe(38);
    expect(snap(42, 5)).toBe(40);
    expect(snap(43, 5)).toBe(45);
  });
  it('alt sınırın altına inmez', () => {
    expect(snap(0.2, 1)).toBe(1);
    expect(snap(-10, 1, 2)).toBe(2);
  });
  it('kayan nokta artığı bırakmaz', () => {
    expect(snap(0.3, 0.1)).toBe(0.3);
  });
  it('geçersiz adımda hata verir', () => {
    expect(() => snap(1, 0)).toThrow();
  });
});

describe('makeCoverMapper', () => {
  it('4:3 kamerayı 16:9 ekrana kırparak oturtur', () => {
    const map = makeCoverMapper(640, 480, 1280, 720, false);
    const [center, topLeft] = map([
      { x: 0.5, y: 0.5, z: 0 },
      { x: 0, y: 0, z: 0 },
    ]);
    expect(center).toEqual({ x: 640, y: 360, z: 0 });
    // Ölçek 2 → görüntü 1280x960, dikeyde 120 px taşar.
    expect(topLeft).toEqual({ x: 0, y: -120, z: 0 });
  });
  it('ayna kipinde x eksenini çevirir', () => {
    const map = makeCoverMapper(1280, 720, 1280, 720, true);
    expect(map([{ x: 0.25, y: 0.5, z: 0 }])[0]!.x).toBe(960);
  });
  it('en-boy oranını korur (daire daire kalır)', () => {
    const map = makeCoverMapper(640, 480, 1920, 1080, false);
    const [a, b, c] = map([
      { x: 0.5, y: 0.5, z: 0 },
      { x: 0.6, y: 0.5, z: 0 },
      { x: 0.5, y: 0.5 + 0.1 * (640 / 480), z: 0 },
    ]);
    expect(b!.x - a!.x).toBeCloseTo(c!.y - a!.y, 6);
  });
  it('geçersiz boyutta hata verir', () => {
    expect(() => makeCoverMapper(0, 480, 100, 100, false)).toThrow();
  });
});

