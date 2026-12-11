import type { Outline } from './outline';
import type { Vec2 } from './types';

/** Hazır tasarımın bir parçası: dış hat dünya koordinatında (mm, merkez = 0,0). */
export interface DesignPart {
  name: string;
  outline: Outline;
  /** Levha kalınlığı (mm); tellerde tel çapı. */
  depth: number;
  /** Gövde rengi (yoksa varsayılan). */
  color?: number;
  /** Levhanın orta düzleminin yüksekliği (mm, varsayılan 0). */
  z?: number;
}

export interface Design {
  id: string;
  title: string;
  parts: DesignPart[];
}

export const COLORS = {
  steel: 0x9fb4c8,
  brass: 0xc9a227,
  shaft: 0xcfd6dd,
};

const ARC_STEPS = 128; // tam daire için köşe sayısı

/** a0'dan a1'e (radyan) r yarıçaplı yay noktaları; uçlar dahil. */
function arc(r: number, a0: number, a1: number): Vec2[] {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) / (2 * Math.PI)) * ARC_STEPS) + 1);
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / (n - 1);
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  });
}

function circlePts(r: number, cx = 0, cy = 0): Vec2[] {
  return arc(r, 0, 2 * Math.PI)
    .slice(0, -1)
    .map((p) => ({ x: p.x + cx, y: p.y + cy }));
}

export function disk(name: string, r: number, depth: number, extra: Partial<DesignPart> = {}): DesignPart {
  return { name, depth, outline: { kind: 'circle', closed: true, points: circlePts(r) }, ...extra };
}

export function ring(name: string, rIn: number, rOut: number, depth: number, extra: Partial<DesignPart> = {}): DesignPart {
  // Delik ters yönde dolaşır (three.js deliği böyle bekler).
  return {
    name,
    depth,
    outline: { kind: 'circle', closed: true, points: circlePts(rOut), holes: [circlePts(rIn).reverse()] },
    ...extra,
  };
}

/** Örnek: 6 cıvata delikli flanş, pirinç burç ve ortasından geçen mil (mm). */
export function flangeDesign(): Design {
  const bolts = Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return circlePts(5, 45 * Math.cos(a), 45 * Math.sin(a)).reverse();
  });
  return {
    id: 'ornek',
    title: 'Örnek flanş',
    parts: [
      {
        name: 'Flanş',
        depth: 10,
        color: COLORS.steel,
        outline: { kind: 'circle', closed: true, points: circlePts(60), holes: [circlePts(20).reverse(), ...bolts] },
      },
      ring('Burç', 12, 20, 24, { color: COLORS.brass }),
      disk('Mil', 12, 90, { color: COLORS.shaft }),
    ],
  };
}

/** Adres çubuğundaki ?tasarim=... adları. Kendi tasarımını buraya ekle. */
export const DESIGNS: Record<string, () => Design> = {
  ornek: flangeDesign,
};
