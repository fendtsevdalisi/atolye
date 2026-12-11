import type { Shape2D } from './recognizer';

/**
 * Öğretme kipinin adımları. Her adımda kullanıcıdan bir hareket istenir,
 * ham el verisi kaydedilir. Çizim adımları anında değerlendirilir.
 */
export type TeachStep =
  | { type: 'pose'; pose: 'open' | 'fist' | 'point' | 'pinch'; text: string }
  | { type: 'draw'; expect: DrawTarget; text: string }
  | { type: 'grab'; text: string }
  | { type: 'scale'; text: string };

export type DrawTarget = 'circle' | 'square' | 'rect' | 'triangle' | 'line';

export const TARGET_TR: Record<DrawTarget, string> = {
  circle: 'Daire',
  square: 'Kare',
  rect: 'Dikdörtgen',
  triangle: 'Üçgen',
  line: 'Düz çizgi',
};

const REPEAT = 3;
const HOLD = 'Bitirince parmağını yarım saniye tut.';

export function makeTeachPlan(): TeachStep[] {
  const steps: TeachStep[] = [
    { type: 'pose', pose: 'open', text: 'Elini aç, avucun kameraya baksın' },
    { type: 'pose', pose: 'fist', text: 'Yumruk yap' },
    { type: 'pose', pose: 'point', text: 'Sadece işaret parmağını kaldır (çizim duruşu)' },
    { type: 'pose', pose: 'point', text: 'İşaret parmağını KAMERAYA doğru çevir' },
    { type: 'pose', pose: 'pinch', text: 'Başparmakla işaret parmağını birleştir (kıstır)' },
  ];
  const targets: DrawTarget[] = ['circle', 'square', 'rect', 'triangle', 'line'];
  for (const t of targets) {
    for (let i = 1; i <= REPEAT; i++) {
      steps.push({ type: 'draw', expect: t, text: `${TARGET_TR[t]} çiz (${i}/${REPEAT}). ${HOLD}` });
    }
  }
  steps.push(
    { type: 'grab', text: 'Tek elle kıstır ve sağa sola oynat (ortam döner)' },
    { type: 'grab', text: 'Tek elle kıstır ve yukarı aşağı oynat (ortam döner)' },
    { type: 'scale', text: 'İki elinle kıstır, ellerini aç (büyüt)' },
    { type: 'scale', text: 'İki elinle kıstır, ellerini yaklaştır (küçült)' },
  );
  return steps;
}

export interface DrawVerdict {
  ok: boolean;
  text: string;
}

/** Çizim denemesini değerlendirir. */
export function judgeDraw(expect: DrawTarget, snap: boolean, got: Shape2D | null): DrawVerdict {
  if (!snap) return { ok: false, text: 'Sonda parmağını tutmadın, şekil düzeltilmedi' };
  if (!got) return { ok: false, text: 'Çizim çok kısa ya da küçük kaldı' };
  const name = gotName(got);
  const ok =
    (expect === 'circle' && got.kind === 'circle') ||
    (expect === 'square' && got.kind === 'rect' && got.width === got.height) ||
    (expect === 'rect' && got.kind === 'rect' && got.width !== got.height) ||
    (expect === 'triangle' && got.kind === 'triangle') ||
    (expect === 'line' && got.kind === 'line');
  return ok
    ? { ok: true, text: `${name} ✓` }
    : { ok: false, text: `${TARGET_TR[expect]} bekleniyordu, ${name.toLowerCase()} çıktı` };
}

function gotName(s: Shape2D): string {
  switch (s.kind) {
    case 'circle':
      return 'Daire';
    case 'rect':
      return s.width === s.height ? 'Kare' : 'Dikdörtgen';
    case 'triangle':
      return 'Üçgen';
    case 'polygon':
      return `${s.corners.length} köşeli çokgen`;
    case 'freeform':
      return 'Serbest şekil';
    case 'line':
      return 'Düz çizgi';
    case 'curve':
      return 'Eğri';
  }
}
