import type { Vec2 } from './types';

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function mid(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** value'yu step katlarına yuvarlar, en az min olur. */
export function snap(value: number, step: number, min = step): number {
  if (!(step > 0)) throw new Error('step pozitif olmalı');
  const snapped = Math.round(value / step) * step;
  // Kayan nokta artığını temizle (ör. 0.30000000000000004).
  const clean = Number(snapped.toFixed(6));
  return Math.max(min, clean);
}
