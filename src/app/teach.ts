import type { Shape2D } from '../core/recognizer';
import { TeachBook, type Trial } from '../core/teachBook';
import { judgeDraw, makeTeachPlan, type TeachStep } from '../core/teachPlan';
import type { HandFrame } from './handSource';
import type { VideoLog } from './videoLog';

export interface TeachHooks {
  /** Adım açılınca ya da sıfırlanınca sahneyi temizle; grab/scale adımı için ortaya şekil koy. */
  prepare(step: TeachStep): void;
  /** Kayıt bittiğinde dosyaya yaz; yazılan dosya adını döner. */
  save(json: string): Promise<string>;
  meta(): Record<string, unknown>;
}

const KEYS = 'Boşluk / →  sonraki   ·   R  sıfırla   ·   ←  önceki   ·   Esc  kaydet ve çık';

/**
 * Öğretme oturumu: ekrana talimat yazar, ham el verisini kaydeder, çizimleri
 * anında değerlendirir. Adım yalnız kullanıcı tuşa basınca değişir.
 */
export class TeachSession {
  private book: TeachBook | null = null;
  /** Kaydedilecek denemeler; yazma başarısız olursa tekrar denemek için tutulur. */
  private pending: Trial[] | null = null;
  private saving = false;
  private hideTimer = 0;
  private sub: HTMLElement | null = null;
  active = false;

  constructor(
    private readonly panel: HTMLElement,
    private readonly hooks: TeachHooks,
    private readonly video: VideoLog,
  ) {}

  start(): void {
    window.clearTimeout(this.hideTimer);
    this.active = true;
    this.pending = null;
    this.book = new TeachBook(makeTeachPlan(), performance.now());
    this.panel.classList.remove('hidden');
    this.video.start();
    this.open();
  }

  /** Şu anki adımın türü (araç buna göre seçilir). */
  get stepType(): TeachStep['type'] | undefined {
    return this.book?.step?.type;
  }

  /** Öğretme sırasındaki tuşlar. Tuş kullanıldıysa true. */
  key(key: string): boolean {
    if (!this.active) return false;
    const k = key.toLowerCase();
    const next = k === ' ' || k === 'enter' || k === 'arrowright';
    const reset = k === 'r' || k === 'delete' || k === 'backspace';
    if (!next && !reset && k !== 'arrowleft' && k !== 'escape') return false;
    if (this.saving) return true;

    if (this.pending) {
      // Yazılamadı: Boşluk tekrar dener, Esc vazgeçer.
      if (next) void this.write();
      else if (k === 'escape') this.close();
      return true;
    }
    const book = this.book!;
    const now = performance.now();
    if (k === 'escape') this.finish();
    else if (reset) {
      book.reset(now);
      this.open();
    } else if (next) {
      book.next(now);
      if (book.step) this.open();
      else this.finish();
    } else if (book.index > 0) {
      book.prev(now);
      this.open();
    }
    return true;
  }

  /** Her kamera karesinde çağrılır. */
  record(f: HandFrame): void {
    if (!this.active || !this.book || this.pending) return;
    this.video.follow();
    this.book.record({
      t: round(f.t, 1),
      h: f.hands.map((h) => ({
        s: h.screen.map((p) => [round(p.x, 1), round(p.y, 1), round(p.z, 1)]),
        w: h.world.map((p) => [round(p.x, 5), round(p.y, 5), round(p.z, 5)]),
      })),
    });
    if (this.book.step && this.book.step.type !== 'draw') this.status();
  }

  /** Ekranda bir şey oluşturan çizim bitti (main'den). got: düzeltilmiş şekil ya da null. */
  onDrawEnd(snap: boolean, got: Shape2D | null): void {
    const step = this.book?.step;
    if (!this.active || this.pending || step?.type !== 'draw') return;
    this.book!.draw(judgeDraw(step.expect, snap, got));
    this.status();
  }

  private open(): void {
    const book = this.book!;
    this.hooks.prepare(book.step!);
    const rec = this.video.recording ? '  ·  ● video kaydı' : this.video.error ? `  ·  VİDEO KAYDI YOK: ${this.video.error}` : '';
    this.show(`Öğretme ${book.index + 1}/${book.plan.length}${rec}`, book.step!.text, KEYS);
    this.status();
  }

  /** Alt satır: bu adımda şu ana kadar ne alındı. */
  private status(): void {
    const book = this.book!;
    const old = book.previous;
    let text: string;
    let tone: 'ok' | 'bad' | '' = '';
    if (book.step!.type === 'draw') {
      const v = book.verdict;
      if (v) {
        text = `${v.text}  —  beğendiysen Boşluk, beğenmediysen R`;
        tone = v.ok ? 'ok' : 'bad';
      } else if (old) {
        text = `Önceki kaydın duruyor: ${old.verdict?.text ?? ''}  (yeniden çizersen değişir)`;
      } else text = 'Çiz, acele yok. Boş geçersen bu adım atlanır.';
    } else {
      const n = book.handFrames;
      if (book.hasData) {
        text = `Kaydediliyor ● ${n} kare  —  yeterince yaptıysan Boşluk`;
        tone = 'ok';
      } else if (old) text = 'Önceki kaydın duruyor (hareketi yeniden yaparsan değişir)';
      else text = n > 0 ? 'Kaydediliyor ●' : 'Elin görünmüyor';
    }
    this.setSub(text, tone);
  }

  private finish(): void {
    const trials = this.book!.finish(performance.now());
    if (trials.length === 0) {
      this.close();
      return;
    }
    this.pending = trials;
    void this.write();
  }

  private async write(): Promise<void> {
    const trials = this.pending!;
    const draws = trials.filter((t) => t.step.type === 'draw');
    const summary = `${trials.length} adım · çizimler: ${draws.filter((t) => t.verdict?.ok).length}/${draws.length} doğru`;
    this.saving = true;
    this.show('Öğretme', 'Kaydediliyor…', '');
    this.setSub(summary, '');
    try {
      const videos = await this.video.stop();
      const file = await this.hooks.save(
        JSON.stringify({ version: 1, date: new Date().toISOString(), ...this.hooks.meta(), videos, trials }),
      );
      this.show('Öğretme', 'Bitti, teşekkürler', '');
      const vid = this.video.error ? ` · video eksik: ${this.video.error}` : videos.length ? ' · video kaydedildi' : '';
      this.setSub(`${summary} · ${file}${vid}`, 'ok');
      this.pending = null;
      this.active = false;
      this.hideTimer = window.setTimeout(() => this.panel.classList.add('hidden'), 8000);
    } catch (err) {
      this.show('Öğretme', 'Kayıt yazılamadı', 'Boşluk  tekrar dene   ·   Esc  kaydetmeden çık');
      this.setSub(err instanceof Error ? err.message : String(err), 'bad');
    } finally {
      this.saving = false;
    }
  }

  private close(): void {
    void this.video.stop();
    this.active = false;
    this.pending = null;
    this.panel.classList.add('hidden');
  }

  private show(progress: string, title: string, keys: string): void {
    const el = (cls: string, text: string) => {
      const d = document.createElement('div');
      d.className = cls;
      d.textContent = text;
      return d;
    };
    this.sub = el('teach-sub', '');
    this.panel.replaceChildren(el('teach-progress', progress), el('teach-title', title), this.sub, el('teach-keys', keys));
  }

  private setSub(text: string, tone: 'ok' | 'bad' | ''): void {
    if (!this.sub) return;
    this.sub.textContent = text;
    this.sub.className = `teach-sub ${tone}`;
  }
}

function round(v: number, d: number): number {
  const k = 10 ** d;
  return Math.round(v * k) / k;
}
