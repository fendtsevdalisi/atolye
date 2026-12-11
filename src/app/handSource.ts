import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { nextCamera, pickCamera, type CameraInfo } from '../core/cameraPick';
import { makeCoverMapper } from '../core/mapping';
import { makeSimScript, SIM_FRAME_MS } from '../core/simScript';
import type { RawHand } from '../core/types';

export interface HandFrame {
  /** performance.now() zaman damgası (ms). */
  t: number;
  /** Her el için 21 eklem, ekran pikselinde. */
  hands: RawHand[];
  /** El bulma süresi (ms). */
  detectMs: number;
}

export interface HandSource {
  readonly name: string;
  start(onFrame: (f: HandFrame) => void, onStatus?: (msg: string) => void): Promise<void>;
  stop(): void;
}

/**
 * El modeli güven eşikleri. Adres çubuğundan denenebilir:
 * ?bul=0.5&var=0.3&takip=0.3
 */
const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => {
  const v = Number(q.get(k));
  return q.has(k) && v > 0 && v < 1 ? v : d;
};
export const TRACKING = { detect: num('bul', 0.5), presence: num('var', 0.3), track: num('takip', 0.3) };

/** Gerçek kamera + MediaPipe el takibi (ekran kartında). */
export class CameraHandSource implements HandSource {
  readonly name = 'Kamera';
  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private running = false;
  private lastTs = -1;

  constructor(private readonly video: HTMLVideoElement) {}

  async start(onFrame: (f: HandFrame) => void, onStatus?: (msg: string) => void): Promise<void> {
    const base = import.meta.env.BASE_URL;
    onStatus?.('El modeli yükleniyor…');
    const fileset = await FilesetResolver.forVisionTasks(`${base}wasm`);
    this.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      // Bulma (yeni el) orta sıkılıkta; bulunmuş eli TAKİP ETME gevşek:
      // el yana dönünce, sırtı ya da kenarı kameraya bakınca model daha az
      // emin olur. Katı eşikte (0.6) el dönerken kayboluyordu.
      minHandDetectionConfidence: TRACKING.detect,
      minHandPresenceConfidence: TRACKING.presence,
      minTrackingConfidence: TRACKING.track,
    });

    // Isıtma: ilk çağrıda ekran kartı programları derlenir (ölçüldü: ~5 sn).
    // Bunu kamera açılmadan yap ki çalışırken ilk karede donma olmasın.
    onStatus?.('El modeli ekran kartında hazırlanıyor…');
    const warm = document.createElement('canvas');
    warm.width = 640;
    warm.height = 360;
    warm.getContext('2d')?.fillRect(0, 0, 640, 360);
    for (let i = 0; i < 3; i++) {
      this.lastTs = performance.now();
      this.landmarker.detectForVideo(warm, this.lastTs);
      await new Promise((r) => setTimeout(r, 0)); // arayüz güncellensin
    }

    onStatus?.('Kamera açılıyor…');

    // İzin ve kamera adları için önce herhangi bir kamerayı aç; sonra
    // sanal olmayan (ya da kullanıcının seçtiği) kameraya geç.
    await this.open(undefined);
    this.cameras = await listCameras();
    const chosen = pickCamera(this.cameras, localStorage.getItem(CAMERA_KEY));
    if (chosen && chosen.deviceId !== this.currentId) await this.open(chosen.deviceId);
    this.running = true;
    this.onFrame = onFrame;
    this.loop();
  }

  /** Sıradaki kameraya geçer ve seçimi hatırlar. Yeni kameranın adını döner. */
  async switchCamera(): Promise<string> {
    this.cameras = await listCameras();
    const next = nextCamera(this.cameras, this.currentId);
    if (!next) return this.cameraLabel;
    await this.open(next.deviceId);
    localStorage.setItem(CAMERA_KEY, next.deviceId);
    this.loop();
    return this.cameraLabel;
  }

  /** Açık kamera akışı (video kaydı için). */
  get mediaStream(): MediaStream | null {
    return this.stream;
  }

  get cameraLabel(): string {
    return this.stream?.getVideoTracks()[0]?.label ?? '';
  }

  private cameras: CameraInfo[] = [];
  private onFrame: ((f: HandFrame) => void) | null = null;
  private loopToken = 0;

  private get currentId(): string | null {
    return this.stream?.getVideoTracks()[0]?.getSettings().deviceId ?? null;
  }

  private async open(deviceId: string | undefined): Promise<void> {
    this.stream?.getTracks().forEach((tr) => tr.stop());
    this.stream = await withTimeout(navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 60 },
      },
    }), CAMERA_TIMEOUT_MS);
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  /** Kamera karesi geldikçe el bulmayı çalıştırır. Kamera değişince eski döngü kendiliğinden biter. */
  private loop(): void {
    const token = ++this.loopToken;
    const onFrame = this.onFrame;
    if (!onFrame) return;
    const step = () => {
      if (token !== this.loopToken || !this.running || !this.landmarker) return;
      const t = performance.now();
      // MediaPipe kesin artan zaman damgası ister.
      const ts = t > this.lastTs ? t : this.lastTs + 0.01;
      this.lastTs = ts;
      const res = this.landmarker.detectForVideo(this.video, ts);
      const detectMs = performance.now() - t;

      const map = makeCoverMapper(
        this.video.videoWidth,
        this.video.videoHeight,
        window.innerWidth,
        window.innerHeight,
        true,
      );
      const hands: RawHand[] = res.landmarks.map((h, i) => ({ screen: map(h), world: res.worldLandmarks[i] ?? [] }));
      onFrame({ t, hands, detectMs });
      this.video.requestVideoFrameCallback(step);
    };
    this.video.requestVideoFrameCallback(step);
  }

  stop(): void {
    this.running = false;
    this.stream?.getTracks().forEach((tr) => tr.stop());
    this.landmarker?.close();
    this.landmarker = null;
  }
}

const CAMERA_KEY = 'atolye.camera';
/** Kamera bu sürede açılmazsa (başka uygulama/sekme kullanıyorsa) hata ver. */
const CAMERA_TIMEOUT_MS = 10000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new DOMException('Kamera açılamadı (zaman aşımı)', 'NotReadableError')),
      ms,
    );
    p.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        window.clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function listCameras(): Promise<CameraInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d) => ({ deviceId: d.deviceId, label: d.label }));
}

/**
 * Kamerasız deneme kipi: senaryoyu sanal zamanla oynatır (her kare tam
 * SIM_FRAME_MS). Tarayıcı zamanlayıcıyı kıssa bile sonuç aynı çıkar.
 * Tüm hat (süzgeç, hareket makinesi, sahne) gerçekten çalışır.
 */
export class SimHandSource implements HandSource {
  readonly name = 'Deneme';
  private timer: number | null = null;
  done = false;

  async start(onFrame: (f: HandFrame) => void): Promise<void> {
    const script = makeSimScript(window.innerWidth, window.innerHeight);
    let frameNo = 0;
    this.timer = window.setInterval(() => {
      const t = frameNo++ * SIM_FRAME_MS;
      const hands = script.frame(t);
      if (hands === null) {
        this.done = true;
        this.stop();
        return;
      }
      onFrame({ t, hands, detectMs: 0 });
    }, SIM_FRAME_MS);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }
}
