import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GestureEngine, type GestureEvent } from '../src/core/gestures';
import { HandTracker } from '../src/core/handTracker';
import { rawOutline } from '../src/core/outline';
import { recognizeStroke } from '../src/core/recognizer';
import { judgeDraw, type TeachStep } from '../src/core/teachPlan';
import type { RawHand } from '../src/core/types';

/**
 * Kullanıcının öğretme kipinde kaydettiği GERÇEK el verisi yeniden
 * oynatılır. Her çizim denemesi, bugünkü kodla doğru şekle dönmeli.
 * Kayıt yoksa test atlanır.
 */
interface Rec {
  screen: { w: number; h: number };
  pxPerMm: number;
  trials: Array<{ step: TeachStep; frames: Array<{ t: number; h: Array<{ s: number[][]; w: number[][] }> }> }>;
}

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'kayitlar');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^ogretme-.*\.json$/.test(f)) : [];

const toVec = (a: number[]) => ({ x: a[0]!, y: a[1]!, z: a[2]! });

describe.skipIf(files.length === 0)('gerçek kayıtlar', () => {
  for (const file of files) {
    const rec = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as Rec;
    rec.trials.forEach((trial, i) => {
      const step = trial.step;
      if (step.type !== 'draw') return;
      it(`${file} #${i + 1}: ${step.text.split('.')[0]}`, () => {
        const tracker = new HandTracker();
        const engine = new GestureEngine();
        engine.setTool('draw');
        const ends: Extract<GestureEvent, { type: 'drawEnd' }>[] = [];
        for (const f of trial.frames) {
          const raw: RawHand[] = f.h.map((h) => ({ screen: h.s.map(toVec), world: h.w.map(toVec) }));
          for (const ev of engine.update(f.t, tracker.update(f.t, raw))) if (ev.type === 'drawEnd') ends.push(ev);
        }
        // Uygulamadaki gibi: en az 12 mm köşegen.
        const minPx = 12 * rec.pxPerMm;
        // Hiçbir şey oluşturmayan kıpırtılar sayılmaz; son gerçek çizim geçerli.
        const last =
          [...ends].reverse().find((e) =>
            e.snap ? recognizeStroke(e.points, minPx).kind !== 'unknown' : rawOutline(e.points, minPx) !== null,
          ) ?? ends.at(-1);
        expect(last, 'çizim hiç bitmedi').toBeDefined();
        const got = last!.snap ? recognizeStroke(last!.points, minPx) : null;
        const verdict = judgeDraw(step.expect, last!.snap, got && got.kind !== 'unknown' ? got : null);
        expect(verdict.text).toBe(verdict.ok ? verdict.text : 'doğru şekil');
      });
    });
  }
});
