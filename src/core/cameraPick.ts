export interface CameraInfo {
  deviceId: string;
  label: string;
}

/**
 * Sanal / ikinci el kameraları (telefon bağlantısı, OBS, sanal sürücüler).
 * Bunlar eli görmeyen bir görüntü verebilir; kendiliğinden seçilmezler.
 */
const VIRTUAL = /virtual|sanal|obs|droidcam|iriun|epoccam|snap camera|manycam|xsplit|phone|redmi|xiaomi|samsung|iphone|android/i;

export function isVirtualCamera(label: string): boolean {
  return VIRTUAL.test(label);
}

/**
 * Kullanılacak kamerayı seçer:
 *  1. Kullanıcının daha önce seçtiği (hâlâ takılıysa)
 *  2. İlk gerçek (sanal olmayan) kamera
 *  3. Hiç gerçek yoksa ilk kamera
 */
export function pickCamera(cameras: readonly CameraInfo[], savedId: string | null): CameraInfo | null {
  if (cameras.length === 0) return null;
  const saved = savedId ? cameras.find((c) => c.deviceId === savedId) : undefined;
  if (saved) return saved;
  return cameras.find((c) => !isVirtualCamera(c.label)) ?? cameras[0]!;
}

/** Sıradaki kamera (C tuşu ile döngü). */
export function nextCamera(cameras: readonly CameraInfo[], currentId: string | null): CameraInfo | null {
  if (cameras.length === 0) return null;
  const i = cameras.findIndex((c) => c.deviceId === currentId);
  return cameras[(i + 1) % cameras.length]!;
}
