import { describe, expect, it } from 'vitest';
import { DWELL_MS, GestureEngine, LOST_MS, type GestureEvent } from '../src/core/gestures';
import { recognizeStroke } from '../src/core/recognizer';
import { makeHand, type SynthOptions, type SynthPose } from '../src/core/synthHand';
import type { TrackedHand, Vec2 } from '../src/core/types';
import { circlePoints } from './helpers';

const hand = (id: number, pose: SynthPose, p: Vec2, o: SynthOptions = {}): TrackedHand => {
  const h = makeHand(pose, p, o);
  return { id, landmarks: h.screen, world: h.world };
};
const TOWARD_CAMERA = { x: 0, y: -0.2, z: -1 };

/** Kareleri sabit aralıkla verir (varsayılan 15 fps: laptop kamerası loşta), olayları toplar. */
function run(engine: GestureEngine, frames: TrackedHand[][], frameMs = 1000 / 15, t0 = 0): GestureEvent[] {
  return frames.flatMap((f, i) => engine.update(t0 + i * frameMs, f));
}
const types = (ev: GestureEvent[]) => ev.map((e) => e.type).filter((t) => t !== 'drawMove' && t !== 'grabMove' && t !== 'scaleMove');
const repeat = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const endOf = (ev: GestureEvent[]) => ev.find((e) => e.type === 'drawEnd') as Extract<GestureEvent, { type: 'drawEnd' }> | undefined;

describe('çizim', () => {
  it('daire çizip parmağı tutunca biter ve düzeltilir (snap)', () => {
    const g = new GestureEngine();
    const path = circlePoints({ x: 640, y: 360 }, 150, 40, 0, 370);
    const last = path[path.length - 1]!;
    const holdFrames = Math.ceil(DWELL_MS / (1000 / 15)) + 2;
    const ev = run(g, [...path.map((p) => [hand(1, 'point', p)]), ...repeat(holdFrames, () => [hand(1, 'point', last)])]);
    const end = endOf(ev);
    expect(end?.snap).toBe(true);
    const r = recognizeStroke(end!.points, 15);
    expect(r.kind).toBe('circle');
  });

  it('elini açarak bitirirse düzeltme yapılmaz (snap=false)', () => {
    const g = new GestureEngine();
    const path = circlePoints({ x: 640, y: 360 }, 150, 30, 0, 200);
    const ev = run(g, [...path.map((p) => [hand(1, 'point', p)]), ...repeat(2, () => [hand(1, 'open', path.at(-1)!, { anchorIndexTip: true })])]);
    expect(endOf(ev)?.snap).toBe(false);
  });

  it('PARMAK KAMERAYA DÖNÜNCE çizim KESİLMEZ (bildirilen hata)', () => {
    const g = new GestureEngine();
    const path = circlePoints({ x: 640, y: 360 }, 150, 40, 0, 360);
    const frames = path.map((p, i) => [hand(1, 'point', p, i >= 10 && i < 25 ? { indexDir: TOWARD_CAMERA } : {})]);
    const ev = run(g, frames);
    expect(types(ev)).toEqual(['drawStart']);
    expect(g.mode).toBe('draw');
    expect(g.currentStroke.length).toBeGreaterThan(35);
  });

  it('el döndürülerek çizilse de kesilmez', () => {
    const g = new GestureEngine();
    const path = circlePoints({ x: 640, y: 360 }, 150, 40, 0, 360);
    const frames = path.map((p, i) => [hand(1, 'point', p, { roll: Math.sin(i / 6) * 0.8, yaw: Math.cos(i / 7) * 0.7 })]);
    run(g, frames);
    expect(g.mode).toBe('draw');
  });

  it(`el ${LOST_MS} ms'den kısa kaybolursa çizim sürer`, () => {
    const g = new GestureEngine();
    const ev = run(g, [
      [hand(1, 'point', { x: 100, y: 100 })],
      [hand(1, 'point', { x: 120, y: 100 })],
      [], [], [], // 15 fps'de 200 ms
      [hand(1, 'point', { x: 160, y: 100 })],
    ]);
    expect(types(ev)).toEqual(['drawStart']);
    expect(g.mode).toBe('draw');
  });

  it(`el ${LOST_MS} ms'den uzun kaybolursa çizim biter (düzeltmesiz)`, () => {
    const g = new GestureEngine();
    const ev = run(g, [
      [hand(1, 'point', { x: 100, y: 100 })],
      [hand(1, 'point', { x: 140, y: 100 })],
      ...repeat(6, () => []), // 400 ms
    ]);
    expect(types(ev)).toEqual(['drawStart', 'drawEnd']);
    expect(endOf(ev)?.snap).toBe(false);
  });

  it('tek karelik işaret titremesi çizim başlatmaz', () => {
    const g = new GestureEngine();
    expect(run(g, [[hand(1, 'open', { x: 500, y: 400 })], [hand(1, 'point', { x: 500, y: 300 })], [hand(1, 'open', { x: 500, y: 400 })]])).toEqual([]);
  });

  it('tek karelik açık el çizimi bitirmez', () => {
    const g = new GestureEngine();
    const ev = run(g, [
      [hand(1, 'point', { x: 100, y: 100 })],
      [hand(1, 'point', { x: 140, y: 100 })],
      [hand(1, 'open', { x: 160, y: 100 }, { anchorIndexTip: true })],
      [hand(1, 'point', { x: 180, y: 100 })],
    ]);
    expect(types(ev)).toEqual(['drawStart']);
  });

  it('çizime başlarken parmağı tutmak düzeltme tetiklemez', () => {
    const g = new GestureEngine();
    run(g, repeat(20, () => [hand(1, 'point', { x: 300, y: 300 })]));
    expect(g.mode).toBe('draw');
  });

  it('düzeltmeden sonra el işaret duruşunda kalsa da yeni çizim başlamaz', () => {
    const g = new GestureEngine();
    const path = circlePoints({ x: 640, y: 360 }, 150, 40, 0, 370);
    const last = path.at(-1)!;
    const ev = run(g, [...path.map((p) => [hand(1, 'point', p)]), ...repeat(30, () => [hand(1, 'point', last)])]);
    expect(types(ev)).toEqual(['drawStart', 'drawEnd']);
    expect(g.mode).toBe('release');
    run(g, [[hand(1, 'open', last)]], 66, 10_000);
    expect(g.mode).toBe('idle');
  });

  it('çizerken kıstırma görünümü çizimi bölmez; el açılınca biter', () => {
    const g = new GestureEngine();
    const ev = run(g, [
      [hand(1, 'point', { x: 100, y: 100 })],
      [hand(1, 'point', { x: 120, y: 100 })],
      [hand(1, 'pinch', { x: 130, y: 100 })],
      [hand(1, 'pinch', { x: 140, y: 100 })],
      [hand(1, 'point', { x: 160, y: 100 })],
    ]);
    expect(types(ev)).toEqual(['drawStart']);
    expect(g.mode).toBe('draw');
  });
});

describe('döndür/büyüt aracı', () => {
  const edit = () => {
    const g = new GestureEngine();
    g.setTool('edit');
    return g;
  };
  const at = { x: 400, y: 300 };
  const pinch = repeat(3, () => [hand(1, 'pinch', at)]);
  const open = repeat(3, () => [hand(1, 'open', at)]);
  const rest = repeat(12, () => [hand(1, 'open', at)]);
  const taps = (n: number) => [...Array.from({ length: n }, () => [...pinch, ...open]).flat(), ...rest];
  const counts = (ev: GestureEvent[]) => ev.flatMap((e) => (e.type === 'taps' ? [e.count] : []));

  it('iki dokunma seçim, üç dokunma kilit; tek dokunma hiçbir şey', () => {
    expect(counts(run(edit(), taps(1), 50))).toEqual([]);
    expect(counts(run(edit(), taps(2), 50))).toEqual([2]);
    expect(counts(run(edit(), taps(3), 50))).toEqual([3]);
  });

  it('uzun kıstırma dokunma sayılmaz', () => {
    const long = [...repeat(15, () => [hand(1, 'pinch', at)]), ...open];
    expect(counts(run(edit(), [...long, ...long, ...rest], 50))).toEqual([]);
  });

  it('iki el dönünce dönüş açısı bildirilir', () => {
    const frames = repeat(8, (i) => {
      const a = (i * 10 * Math.PI) / 180;
      const d = { x: 200 * Math.cos(a), y: 200 * Math.sin(a) };
      return [hand(1, 'pinch', { x: 600 - d.x, y: 400 - d.y }), hand(2, 'pinch', { x: 600 + d.x, y: 400 + d.y })];
    });
    const last = run(edit(), frames).filter((e) => e.type === 'scaleMove').at(-1);
    expect(last?.type === 'scaleMove' && (last.turn * 180) / Math.PI).toBeCloseTo(70, 0);
  });

  it('L ile beklerken yapılan çift dokunma yakınlaştırmaz, seçer', () => {
    const g = edit();
    const hover = repeat(12, () => [hand(1, 'point', at)]);
    const ev = run(g, [...hover, ...taps(2)], 50);
    expect(counts(ev)).toEqual([2]);
    const net = ev.reduce((s, e) => (e.type === 'zoomMove' ? s + e.spread : s), 0);
    expect(net).toBeCloseTo(0, 5);
  });

  it('L duruşu sabit tutulunca yakınlaştırma başlar', () => {
    const ev = run(edit(), repeat(12, () => [hand(1, 'point', at)]));
    expect(types(ev)).toContain('zoomStart');
  });
});

describe('kopan tutuş (bildirilen hata)', () => {
  const edit = () => {
    const g = new GestureEngine();
    g.setTool('edit');
    return g;
  };
  const L = { x: 400, y: 300 };
  const R = { x: 800, y: 300 };
  const both = repeat(4, () => [hand(1, 'pinch', L), hand(2, 'pinch', R)]);

  it('büyütme bir elde kopunca, o el yeniden kıstırır kıstırmaz sürer', () => {
    const g = edit();
    const drop = repeat(4, () => [hand(1, 'pinch', L), hand(2, 'open', R)]);
    const ev = run(g, [...both, ...drop, ...both]);
    expect(types(ev).filter((t) => t === 'scaleStart')).toHaveLength(2);
    expect(g.mode).toBe('scale');
  });

  it('büyütmeden sonra tek el kıstırmayı sürdürürse ortamı tutar', () => {
    const g = edit();
    run(g, [...both, ...repeat(14, () => [hand(1, 'pinch', L), hand(2, 'open', R)])]);
    expect(g.mode).toBe('grab');
  });
});

describe('klavye aracı', () => {
  it('çizim aracında kıstırma hiçbir şey başlatmaz', () => {
    const g = new GestureEngine();
    g.setTool('draw');
    expect(run(g, repeat(6, () => [hand(1, 'pinch', { x: 400, y: 300 })]))).toEqual([]);
  });
  it('döndür/büyüt aracında işaret parmağı çizmez, kıstırma tutar', () => {
    const g = new GestureEngine();
    g.setTool('edit');
    expect(run(g, repeat(6, (i) => [hand(1, 'point', { x: 100 + i * 60, y: 100 })]))).toEqual([]);
    expect(types(run(g, repeat(3, () => [hand(1, 'pinch', { x: 400, y: 300 })]), 66, 1000))).toContain('grabStart');
  });
  it('çizerken döndürme aracına geçince yarım çizim olduğu gibi biter', () => {
    const g = new GestureEngine();
    g.setTool('draw');
    run(g, repeat(5, (i) => [hand(1, 'point', { x: 100 + i * 20, y: 100 })]));
    expect(g.setTool('edit')).toMatchObject([{ type: 'drawEnd', snap: false }]);
    expect(g.mode).toBe('idle');
  });
});

describe('tutup döndürme', () => {
  it('kıstırma hareketi toplam yer değiştirmeyi birebir verir', () => {
    const g = new GestureEngine();
    const frames = repeat(11, (i) => [hand(1, 'pinch', { x: 400 + i * 10, y: 300 - i * 5 })]);
    frames.push([hand(1, 'open', { x: 500, y: 250 })], [hand(1, 'open', { x: 500, y: 250 })]);
    const ev = run(g, frames);
    const sum = ev.reduce((s, e) => (e.type === 'grabMove' ? { x: s.x + e.delta.x, y: s.y + e.delta.y } : s), { x: 0, y: 0 });
    expect(sum.x).toBeCloseTo(100, 6);
    expect(sum.y).toBeCloseTo(-50, 6);
    expect(types(ev)).toEqual(['grabStart', 'grabEnd']);
    expect(g.mode).toBe('idle');
  });

  it('tek karelik kıstırma kaybı tutmayı bırakmaz', () => {
    const g = new GestureEngine();
    const ev = run(g, [
      [hand(1, 'pinch', { x: 400, y: 300 })],
      [hand(1, 'open', { x: 400, y: 300 })],
      [hand(1, 'pinch', { x: 420, y: 300 })],
    ]);
    expect(types(ev)).toEqual(['grabStart']);
  });

  it('el kısa kaybolup dönünce sıçrama olmaz', () => {
    const g = new GestureEngine();
    const ev = run(g, [[hand(1, 'pinch', { x: 400, y: 300 })], [], [hand(1, 'pinch', { x: 600, y: 300 })], [hand(1, 'pinch', { x: 610, y: 300 })]]);
    const moves = ev.filter((e) => e.type === 'grabMove');
    expect(moves).toHaveLength(1);
    expect(moves[0]!.type === 'grabMove' && moves[0]!.delta.x).toBeCloseTo(10, 6);
  });

  it('yumruk tutma başlatmaz', () => {
    const g = new GestureEngine();
    expect(run(g, [[hand(1, 'fist', { x: 400, y: 300 })], [hand(1, 'fist', { x: 420, y: 300 })]])).toEqual([]);
  });
});

describe('iki elle ölçekleme', () => {
  const pair = (d: number, pa: SynthPose = 'pinch', pb: SynthPose = 'pinch') => [
    hand(1, pa, { x: 640 - d / 2, y: 360 }),
    hand(2, pb, { x: 640 + d / 2, y: 360 }),
  ];

  it('eller açıldıkça oran doğru büyür', () => {
    const g = new GestureEngine();
    const ev = run(g, [pair(200), pair(250), pair(300)]);
    expect(ev[0]).toMatchObject({ type: 'scaleStart', distance: 200 });
    const last = ev.at(-1)!;
    expect(last.type === 'scaleMove' && last.ratio).toBeCloseTo(1.5, 6);
  });

  it('bir el bırakınca ölçek biter; kalan el bırakmadan döndürme başlamaz', () => {
    const g = new GestureEngine();
    const ev = run(g, [
      pair(200),
      pair(220, 'pinch', 'open'),
      pair(220, 'pinch', 'open'),
      pair(220, 'pinch', 'open'),
      pair(220, 'open', 'open'),
      pair(220, 'pinch', 'open'),
    ]);
    expect(types(ev)).toEqual(['scaleStart', 'scaleEnd', 'grabStart']);
  });

  it('tutarken ikinci el kıstırırsa ölçeğe geçer', () => {
    const g = new GestureEngine();
    const ev = run(g, [[hand(1, 'pinch', { x: 500, y: 360 })], pair(200)]);
    expect(types(ev)).toEqual(['grabStart', 'grabEnd', 'scaleStart']);
    expect(g.mode).toBe('scale');
  });
});
