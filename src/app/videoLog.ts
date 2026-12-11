/** Bir video parçası dosyası ve el karelerindeki saatle eşleştirmek için başlangıç anı. */
export interface VideoSegment {
  file: string;
  /** Kaydın başladığı an (performance.now(), ms) — HandFrame.t ile aynı saat. */
  startT: number;
}

const TYPES = ['video/mp4;codecs=avc1.640028', 'video/webm;codecs=h264', 'video/webm;codecs=vp8'];
const BITS = 6_000_000;
const CHUNK_MS = 1000;

/**
 * Kamera görüntüsünü kaydeder ve saniyede bir parça parça diske ekletir;
 * sayfa kapansa bile o ana kadarki video durur. Her şey bu bilgisayarda kalır.
 */
export class VideoLog {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private queue: Promise<void> = Promise.resolve();
  private segments: VideoSegment[] = [];
  private count = 0;
  private id = '';
  error = '';

  constructor(private readonly getStream: () => MediaStream | null) {}

  get recording(): boolean {
    return this.recorder?.state === 'recording' && !this.error;
  }

  start(): void {
    this.halt();
    this.id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    this.segments = [];
    this.count = 0;
    this.error = '';
    this.open();
  }

  /** Her karede çağrılır: kamera değiştiyse yeni parçaya geçer. */
  follow(): void {
    if (this.id && this.getStream() !== this.stream) {
      this.halt();
      this.open();
    }
  }

  /** Kaydı bitirir, tüm parçalar yazılınca dosya listesini döner. */
  async stop(): Promise<VideoSegment[]> {
    const rec = this.recorder;
    this.id = '';
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((done) => {
        rec.addEventListener('stop', () => done(), { once: true });
        rec.stop();
      });
    }
    this.recorder = null;
    await this.queue;
    return this.segments;
  }

  private halt(): void {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    this.recorder = null;
  }

  private open(): void {
    this.stream = this.getStream();
    if (!this.stream) return;
    try {
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(this.stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: BITS });
      const ext = rec.mimeType.startsWith('video/mp4') || mimeType?.startsWith('video/mp4') ? 'mp4' : 'webm';
      const name = `${this.id}-${++this.count}`;
      const segment: VideoSegment = { file: `kayitlar/video-${name}.${ext}`, startT: performance.now() };
      rec.ondataavailable = (e) => {
        if (e.data.size === 0) return;
        // Parçalar sırayla eklenmeli.
        this.queue = this.queue.then(async () => {
          try {
            const res = await fetch(`/api/video?ad=${name}&tur=${ext}`, { method: 'POST', body: e.data });
            if (!res.ok) throw new Error(`sunucu ${res.status}`);
          } catch (err) {
            this.error = err instanceof Error ? err.message : String(err);
          }
        });
      };
      rec.onerror = () => (this.error = 'video kaydedici durdu');
      rec.start(CHUNK_MS);
      this.recorder = rec;
      this.segments.push(segment);
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
    }
  }
}
