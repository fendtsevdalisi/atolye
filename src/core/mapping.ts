import type { Landmarks, Vec3 } from './types';

/**
 * Kamera görüntüsü ekranı "cover" kipinde doldurur (en-boy oranı korunur,
 * taşan kısım kırpılır). Bu fonksiyon normalize [0..1] eklemleri ekran
 * pikseline çevirir. mirror=true ise ayna görüntüsü (sağ el sağda görünür).
 * z, x ile aynı ölçeğe taşınır.
 */
export function makeCoverMapper(
  videoW: number,
  videoH: number,
  viewW: number,
  viewH: number,
  mirror: boolean,
): (hand: Landmarks) => Vec3[] {
  if (!(videoW > 0 && videoH > 0 && viewW > 0 && viewH > 0)) {
    throw new Error('Boyutlar pozitif olmalı');
  }
  const scale = Math.max(viewW / videoW, viewH / videoH);
  const dispW = videoW * scale;
  const dispH = videoH * scale;
  const offX = (viewW - dispW) / 2;
  const offY = (viewH - dispH) / 2;
  return (hand) =>
    hand.map((p) => ({
      x: offX + (mirror ? 1 - p.x : p.x) * dispW,
      y: offY + p.y * dispH,
      z: p.z * dispW,
    }));
}
