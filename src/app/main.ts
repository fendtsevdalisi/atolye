import './style.css';
import { DESIGNS } from '../core/designs';
import { GestureEngine, type GestureEvent, type Tool } from '../core/gestures';
import { HandTracker } from '../core/handTracker';
import { rawOutline } from '../core/outline';
import { recognizeStroke, type Shape2D } from '../core/recognizer';
import type { TrackedHand } from '../core/types';
import { CameraHandSource, SimHandSource, type HandFrame, type HandSource } from './handSource';
import { HandOverlay } from './overlay';
import { Workshop, type TwoHandEdit } from './scene';
import { TeachSession } from './teach';
import { VideoLog } from './videoLog';

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} yok`);
  return el as T;
};

const workshop = new Workshop($('stage'), $('labels'));
const overlay = new HandOverlay($<HTMLCanvasElement>('overlay'));
const tracker = new HandTracker();
const engine = new GestureEngine();
const video = $<HTMLVideoElement>('cam');
const hud = $('hud');
const toast = $('toast');

const sim = new URLSearchParams(location.search).has('sim');
const source: HandSource = sim ? new SimHandSource() : new CameraHandSource(video);
if (sim) video.style.display = 'none';

/** Bundan küçük çizimler (mm, köşegen) istemsiz kıpırtı sayılır. */
const MIN_DRAW_MM = 12;
const SHAPE_TR: Record<Shape2D['kind'], string> = {
  circle: 'Daire',
  rect: 'Dikdörtgen',
  triangle: 'Üçgen',
  polygon: 'Çokgen',
  freeform: 'Serbest şekil',
  line: 'Çizgi',
  curve: 'Eğri',
};

/* ---------- öğretme kipi ---------- */
const teach = new TeachSession($('teach'), {
  prepare(step) {
    workshop.resetView();
    workshop.clear();
    engine.reset();
    target = null;
    if (step.type === 'grab' || step.type === 'scale') {
      // Döndürülecek / büyütülecek bir daire koy.
      const c = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      workshop.addRecognized({ kind: 'circle', center: c, radius: window.innerHeight * 0.15 });
    }
  },
  async save(json) {
    const res = await fetch('/api/kayit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json });
    if (!res.ok) throw new Error(`sunucu ${res.status}`);
    return ((await res.json()) as { file: string }).file;
  },
  meta: () => ({
    screen: { w: window.innerWidth, h: window.innerHeight },
    pxPerMm: workshop.pxPerMm,
    camera: source instanceof CameraHandSource ? source.cameraLabel : source.name,
  }),
}, new VideoLog(() => (source instanceof CameraHandSource ? source.mediaStream : null)));

/* ---------- araç: Ç çizim, H döndür/büyüt ---------- */
// Deneme kipi senaryosu çizip döndürdüğü için ikisini birden ister.
let userTool: Tool = sim ? 'all' : 'draw';
const toolBadge = $('tool');
const TOOL_TR: Record<Tool, string> = {
  draw: '✏️ ÇİZİM  ·  H: döndür / büyüt',
  edit: '✋ DÖNDÜR · BÜYÜT  ·  Ç: çizim',
  all: 'Deneme: tüm araçlar',
};
/** Öğretme adımı aracı kendisi seçer; bitince kullanıcının seçimi geri gelir. */
function applyTool(): void {
  const step = teach.active ? teach.stepType : undefined;
  const want: Tool = !teach.active ? userTool : step === 'draw' ? 'draw' : step === 'grab' || step === 'scale' ? 'edit' : 'all';
  if (want === engine.tool && toolBadge.textContent) return;
  for (const ev of engine.setTool(want)) handle(ev);
  toolBadge.textContent = TOOL_TR[want];
  toolBadge.className = want;
}

/* ---------- durum ---------- */
let hands: TrackedHand[] = [];
let target: number | null = null; // tutulan / ölçeklenen şekil
let twoHands: TwoHandEdit | null = null;
const stats = {
  camFrames: 0,
  camFps: 0,
  renderFrames: 0,
  renderFps: 0,
  /** El bulma süresi (ms). */
  detectMs: 0,
  /** El bulma + süzgeç + hareket tanıma + sahne güncelleme (ms). */
  pipelineMs: 0,
  /** Bir karenin çizim süresi (ms). */
  drawMs: 0,
};
let lastStatT = performance.now();
/** loading: yükleniyor (HUD durum mesajı gösterir), running: ölçümler, error: hata kalır. */
let phase: 'loading' | 'running' | 'error' = 'loading';

/* ---------- kare işleme (kamera hızında) ---------- */
function onFrame(f: HandFrame): void {
  const t0 = performance.now();
  applyTool();
  teach.record(f);
  hands = tracker.update(f.t, f.hands);
  trackLoss(f.t, f.hands.length);
  for (const ev of engine.update(f.t, hands)) handle(ev);
  stats.camFrames++;
  stats.detectMs = lerpStat(stats.detectMs, f.detectMs);
  stats.pipelineMs = lerpStat(stats.pipelineMs, performance.now() - t0 + f.detectMs);
}

/**
 * İstenmeyen el kaybı: el sayısı düşer ve 1.5 sn içinde geri gelirse model
 * eli kaçırmış demektir (el kadrajdan çıkmadı). Sayılır, süresi ölçülür.
 */
const loss = { count: 0, lastMs: 0, dropAt: -1, prevN: 0 };
function trackLoss(t: number, n: number): void {
  if (n < loss.prevN) loss.dropAt = t;
  else if (n > loss.prevN && loss.dropAt >= 0) {
    const gap = t - loss.dropAt;
    if (gap <= 1500) {
      loss.count++;
      loss.lastMs = gap;
    }
    loss.dropAt = -1;
  }
  loss.prevN = n;
}

function handle(ev: GestureEvent): void {
  switch (ev.type) {
    case 'drawEnd': {
      const minSizePx = MIN_DRAW_MM * workshop.pxPerMm; // daha küçüğü istemsiz kıpırtı
      if (ev.snap) {
        // Parmak tutuldu → kusursuz şekil.
        const r = recognizeStroke(ev.points, minSizePx);
        if (r.kind === 'unknown') {
          showToast(`Çizilmedi: ${r.reason}`);
        } else {
          const text = workshop.addRecognized(r);
          if (!teach.active) showToast(`${SHAPE_TR[r.kind]} · ${text}`);
          teach.onDrawEnd(true, r);
        }
      } else {
        // Tutmadan bırakıldı → çizim olduğu gibi.
        const o = rawOutline(ev.points, minSizePx);
        if (o) {
          workshop.addRaw(o);
          teach.onDrawEnd(false, null);
        }
      }
      break;
    }
    case 'grabStart':
      // Döndür/büyüt aracında tek el ortamındır; şekle yalnız iki el dokunur.
      if (engine.tool === 'edit') break;
      target = workshop.pick(ev.p);
      if (target !== null) {
        workshop.select(target);
        workshop.beginEdit(target);
      }
      break;
    case 'grabMove':
      if (engine.tool === 'edit') workshop.orbitBy(ev.delta);
      else if (target !== null) workshop.rotateBy(target, ev.delta);
      break;
    case 'grabEnd':
      target = null;
      break;
    case 'scaleStart': {
      const id = workshop.pick(ev.center);
      if (id === null) showToast('Büyütülecek şekil yok');
      else if (workshop.isLocked(id)) showToast('Şekil kilitli: açmak için üstünde üç kez dokun');
      else {
        workshop.select(id);
        workshop.beginEdit(id);
        workshop.setActiveLabel(id);
        twoHands = workshop.beginTwoHands(id, ev.angle);
        if (twoHands) showToast(AXIS_TR[twoHands.axis]);
      }
      break;
    }
    case 'scaleMove':
      if (twoHands) workshop.applyTwoHands(twoHands, ev.ratio, ev.turn);
      break;
    case 'scaleEnd':
      workshop.setActiveLabel(null);
      twoHands = null;
      break;
    case 'zoomMove':
      workshop.zoomBy(ev.spread);
      break;
    case 'taps': {
      const id = workshop.shapeAt(ev.p);
      if (ev.count === 2) {
        workshop.select(id);
        showToast(id === null ? 'Seçim kaldırıldı' : 'Seçildi');
      } else if (id !== null) {
        workshop.select(id);
        showToast(workshop.toggleLock(id) ? '🔒 Kilitlendi' : '🔓 Kilit açıldı');
      }
      break;
    }
    case 'zoomStart':
    case 'zoomEnd':
    case 'drawStart':
    case 'drawMove':
      break;
  }
}

/* ---------- çizim döngüsü (ekran yenileme hızında) ---------- */
function frame(): void {
  const t0 = performance.now();
  workshop.render();
  overlay.draw(hands, engine.poses, engine.currentStroke, engine.mode, engine.dwellPoint, engine.dwellProgress);
  stats.drawMs = lerpStat(stats.drawMs, performance.now() - t0);
  stats.renderFrames++;

  const now = performance.now();
  if (now - lastStatT >= 500) {
    const dt = (now - lastStatT) / 1000;
    stats.camFps = stats.camFrames / dt;
    stats.renderFps = stats.renderFrames / dt;
    stats.camFrames = 0;
    stats.renderFrames = 0;
    lastStatT = now;
    const camName = source instanceof CameraHandSource ? shortLabel(source.cameraLabel) : source.name;
    if (phase === 'running') hud.textContent =
      `${camName}  ·  ${MODE_TR[engine.mode]}  ·  el ${hands.length}  ·  kayıp ${loss.count}` +
      (loss.count ? ` (son ${loss.lastMs.toFixed(0)} ms)` : '') +
      '\n' +
      `kamera ${stats.camFps.toFixed(0)} fps   ekran ${stats.renderFps.toFixed(0)} fps\n` +
      `el bulma ${stats.detectMs.toFixed(1)} ms   hareket işleme ${stats.pipelineMs.toFixed(1)} ms   çizim ${stats.drawMs.toFixed(1)} ms`;
  }
  requestAnimationFrame(frame);
}

const MODE_TR = { idle: 'hazır', draw: 'çiziyor', grab: 'döndürüyor', scale: 'ölçekliyor', zoom: 'yakınlaştırıyor', release: 'bırak' } as const;
const AXIS_TR = { x: 'yalnız en', y: 'yalnız boy', z: 'yalnız kalınlık', all: '⤢ üç boyut birlikte' } as const;

/** "Integrated USB2.0 Camera (0a1b:2c3d)" → "Integrated USB2.0 Camera" */
function shortLabel(label: string): string {
  return label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '') || 'Kamera';
}

function lerpStat(prev: number, next: number): number {
  return prev === 0 ? next : prev * 0.9 + next * 0.1;
}

let toastTimer = 0;
function showToast(msg: string): void {
  toast.textContent = msg;
  toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 1600);
}

/* ---------- klavye ---------- */
window.addEventListener('keydown', (e) => {
  if (teach.active && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // Basılı tutulan tuş adımları peş peşe atlatmasın.
    if (e.repeat) return e.preventDefault();
    if (teach.key(e.key)) return e.preventDefault();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (workshop.undo()) showToast('Geri alındı');
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (workshop.removeSelected()) showToast('Silindi');
  } else if (e.key.toLowerCase() === 't' && phase === 'running' && !teach.active) {
    teach.start();
  } else if (!e.ctrlKey && !e.metaKey && (e.key.toLowerCase() === 'ç' || e.key.toLowerCase() === 'h')) {
    userTool = e.key.toLowerCase() === 'h' ? 'edit' : 'draw';
    applyTool();
    if (teach.active) showToast('Öğretme sırasında aracı adım seçer');
  } else if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey) {
    openDesign('ornek');
  } else if (e.key === '0') {
    workshop.resetView();
    showToast('Görünüm sıfırlandı');
  } else if (e.key.toLowerCase() === 'y') {
    $('help').classList.toggle('hidden');
  } else if (e.key.toLowerCase() === 'c' && source instanceof CameraHandSource && phase === 'running') {
    source
      .switchCamera()
      .then((label) => showToast(`Kamera: ${shortLabel(label)}`))
      .catch((err: unknown) => showToast(`Kamera değişmedi: ${explain(err)}`));
  }
});

window.addEventListener('resize', () => {
  workshop.resize();
  overlay.resize();
});

/* ---------- test erişimi ---------- */
declare global {
  interface Window {
    __atolye: {
      shapes: () => ReturnType<Workshop['snapshot']>;
      mode: () => string;
      stats: typeof stats;
      simDone: () => boolean;
      pxPerMm: () => number;
      /** Şekli ekranda dx, dy piksel sürüklemiş gibi döndürür (test). */
      rotate: (id: number, dx: number, dy: number) => void;
      /** Ortamı döndürür / yakınlaştırır (test). */
      orbit: (dx: number, dy: number) => void;
      zoom: (spread: number) => void;
      /** Tasarımı adı bu öneklerle başlayan parçalar olmadan açar (kesit görünümü, test). */
      peek: (id: string, hide: string[]) => void;
    };
  }
}
window.__atolye = {
  shapes: () => workshop.snapshot(),
  mode: () => engine.mode,
  stats,
  simDone: () => (source instanceof SimHandSource ? source.done : false),
  pxPerMm: () => workshop.pxPerMm,
  rotate: (id, dx, dy) => workshop.rotateBy(id, { x: dx, y: dy }),
  orbit: (dx, dy) => workshop.orbitBy({ x: dx, y: dy }),
  zoom: (spread) => workshop.zoomBy(spread),
  peek: (id, hide) => {
    const d = DESIGNS[id]?.();
    if (d) workshop.loadDesign(d.parts.filter((p) => !hide.some((h) => p.name.startsWith(h))));
  },
};

/* ---------- hazır tasarım (?tasarim=ornek veya D tuşu) ---------- */
function openDesign(id: string): void {
  const make = DESIGNS[id];
  if (!make) return showToast(`Tasarım yok: ${id}`);
  const d = make();
  workshop.loadDesign(d.parts);
  showToast(`${d.title} · ${d.parts.length} parça`);
}

/* ---------- başlat ---------- */
applyTool();
const designParam = new URLSearchParams(location.search).get('tasarim');
if (designParam) openDesign(designParam);
requestAnimationFrame(frame);
hud.textContent = sim ? 'Deneme kipi başlıyor…' : 'Başlıyor…';
source
  .start(
    (f) => {
      if (phase === 'loading') phase = 'running';
      onFrame(f);
    },
    (msg) => {
      if (phase === 'loading') hud.textContent = msg;
    },
  )
  .catch((err: unknown) => {
    console.error(err);
    phase = 'error';
    hud.textContent = `Başlatılamadı: ${explain(err)}`;
    hud.classList.add('error');
  });

function explain(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'kamera izni verilmedi. Adres çubuğundaki kamera simgesinden izin verip sayfayı yenile.';
  if (name === 'NotFoundError') return 'kamera bulunamadı.';
  if (name === 'NotReadableError') return 'kamera başka bir uygulamada açık. O uygulamayı kapatıp sayfayı yenile.';
  return err instanceof Error ? err.message : String(err);
}
