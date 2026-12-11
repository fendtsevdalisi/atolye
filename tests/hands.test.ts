import { describe, expect, it } from 'vitest';
import { HandTracker, handSize, LOST_GRACE_MS } from '../src/core/handTracker';
import { classifyPose, fingerBend } from '../src/core/pose';
import { makeHand } from '../src/core/synthHand';
import { LM } from '../src/core/types';
import { rng } from './helpers';

const P = { x: 500, y: 400 };
const deg = (d: number) => (d * Math.PI) / 180;
const pose = (h: ReturnType<typeof makeHand>) => classifyPose(h.screen, h.world);

describe('sanal el', () => {
  it('21 eklem üretir, ekranda el boyu istenen ölçüde', () => {
    const h = makeHand('open', P, { size: 120 });
    expect(h.screen).toHaveLength(21);
    expect(h.world).toHaveLength(21);
    expect(handSize(h.screen)).toBeCloseTo(120, 6);
  });
  it('çapa noktasını doğru yere koyar', () => {
    expect(makeHand('point', P).screen[LM.INDEX_TIP]).toMatchObject(P);
    const pinch = makeHand('pinch', P).screen;
    expect((pinch[LM.THUMB_TIP]!.x + pinch[LM.INDEX_TIP]!.x) / 2).toBeCloseTo(P.x, 6);
  });
  it('parmak kameraya dönünce ekranda kısalır (asıl sorunun kanıtı)', () => {
    const up = makeHand('point', P).screen;
    const cam = makeHand('point', P, { indexDir: { x: 0, y: -0.15, z: -1 } }).screen;
    const len = (s: typeof up) => Math.hypot(s[LM.INDEX_TIP]!.x - s[LM.INDEX_MCP]!.x, s[LM.INDEX_TIP]!.y - s[LM.INDEX_MCP]!.y);
    expect(len(cam)).toBeLessThan(len(up) * 0.25);
  });
});

describe('parmak bükülmesi (3B)', () => {
  it('düz parmak ≈ 0°, kıvrık parmak > 140°', () => {
    expect(fingerBend(makeHand('open', P).world, 'index')).toBeLessThan(1);
    expect(fingerBend(makeHand('fist', P).world, 'index')).toBeGreaterThan(140);
  });
});

describe('classifyPose', () => {
  it.each([
    ['open', { pinching: false, pointing: false, open: true, fist: false }],
    ['point', { pinching: false, pointing: true, open: false, fist: false }],
    ['pinch', { pinching: true, pointing: false, open: false, fist: false }],
    ['fist', { pinching: false, pointing: false, open: false, fist: true }],
  ] as const)('%s', (name, want) => {
    expect(pose(makeHand(name, P))).toMatchObject(want);
  });

  it('parmak KAMERAYA DÖNÜKKEN de işaret duruşu tanınır', () => {
    for (const z of [-0.5, -1, -3]) {
      expect(pose(makeHand('point', P, { indexDir: { x: 0, y: -0.2, z } })).pointing).toBe(true);
    }
  });

  it('el her yöne döndürülse de duruşlar değişmez', () => {
    const angles = [-60, -30, 0, 30, 60];
    for (const roll of angles)
      for (const yaw of [-50, 0, 50])
        for (const pitch of [-40, 0, 40]) {
          const o = { roll: deg(roll), yaw: deg(yaw), pitch: deg(pitch) };
          expect(pose(makeHand('point', P, o)).pointing).toBe(true);
          expect(pose(makeHand('pinch', P, o)).pinching).toBe(true);
          expect(pose(makeHand('fist', P, o)).fist).toBe(true);
          expect(pose(makeHand('open', P, o)).open).toBe(true);
        }
  });

  it('el boyundan bağımsızdır (uzak/yakın el)', () => {
    for (const size of [60, 120, 300]) {
      expect(pose(makeHand('pinch', P, { size })).pinching).toBe(true);
      expect(pose(makeHand('point', P, { size })).pointing).toBe(true);
    }
  });

  it('kıstırma eşikler arasında önceki durumu korur (histerezis)', () => {
    const h = makeHand('pinch', P);
    const world = h.world.map((p) => ({ ...p }));
    const tip = world[LM.INDEX_TIP]!;
    const size = Math.hypot(
      world[LM.WRIST]!.x - world[LM.MIDDLE_MCP]!.x,
      world[LM.WRIST]!.y - world[LM.MIDDLE_MCP]!.y,
      world[LM.WRIST]!.z - world[LM.MIDDLE_MCP]!.z,
    );
    world[LM.THUMB_TIP] = { x: tip.x + 0.35 * size, y: tip.y, z: tip.z }; // 0.28 ile 0.42 arası
    const base = classifyPose(h.screen, h.world);
    expect(classifyPose(h.screen, world, { ...base, pinching: true }).pinching).toBe(true);
    expect(classifyPose(h.screen, world, { ...base, pinching: false }).pinching).toBe(false);
  });

  it('yarı bükük parmak önceki durumunu korur (titreme yok)', () => {
    // İşaret parmağını ~75° bük: açık (≤55) ile kıvrık (≥95) arası.
    const h = makeHand('point', P, { indexDir: { x: 0, y: -1, z: 0 } });
    const w = h.world.map((p) => ({ ...p }));
    const pip = w[LM.INDEX_PIP]!;
    const seg = Math.hypot(w[LM.INDEX_DIP]!.x - pip.x, w[LM.INDEX_DIP]!.y - pip.y, w[LM.INDEX_DIP]!.z - pip.z);
    const a = deg(37.5);
    w[LM.INDEX_DIP] = { x: pip.x, y: pip.y - seg * Math.cos(a), z: pip.z - seg * Math.sin(a) };
    const dip = w[LM.INDEX_DIP]!;
    w[LM.INDEX_TIP] = { x: dip.x, y: dip.y - seg * 0.8 * Math.cos(2 * a), z: dip.z - seg * 0.8 * Math.sin(2 * a) };
    const bend = fingerBend(w, 'index');
    expect(bend).toBeGreaterThan(55);
    expect(bend).toBeLessThan(95);
    const prevExt = classifyPose(h.screen, h.world);
    expect(classifyPose(h.screen, w, prevExt).fingers.index).toBe('ext');
    const prevCurl = { ...prevExt, fingers: { ...prevExt.fingers, index: 'curl' as const } };
    expect(classifyPose(h.screen, w, prevCurl).fingers.index).toBe('curl');
  });
});

describe('HandTracker', () => {
  it('iki ele ayrı, kalıcı kimlik verir; sıra değişse de kimlik değişmez', () => {
    const tr = new HandTracker();
    const left = makeHand('open', { x: 300, y: 400 });
    const right = makeHand('open', { x: 900, y: 400 });
    const [a, b] = tr.update(0, [left, right]);
    const swapped = tr.update(33, [right, left]);
    expect(a!.id).not.toBe(b!.id);
    expect(swapped[0]!.id).toBe(b!.id);
    expect(swapped[1]!.id).toBe(a!.id);
  });

  it(`kısa kayıpta (< ${LOST_GRACE_MS} ms) aynı kimlikle döner`, () => {
    const tr = new HandTracker();
    const id = tr.update(0, [makeHand('point', P)])[0]!.id;
    tr.update(66, []);
    tr.update(133, []);
    expect(tr.update(200, [makeHand('point', { x: P.x + 30, y: P.y })])[0]!.id).toBe(id);
  });

  it('uzun kayıptan sonra yeni kimlik verir ve eski konumdan kaydırmaz', () => {
    const tr = new HandTracker();
    const id1 = tr.update(0, [makeHand('open', { x: 300, y: 400 })])[0]!.id;
    tr.update(33, []);
    const back = tr.update(33 + LOST_GRACE_MS + 50, [makeHand('open', { x: 900, y: 400 })])[0]!;
    expect(back.id).not.toBe(id1);
    expect(back.landmarks[LM.MIDDLE_MCP]!.x).toBeCloseTo(900, 6);
  });

  it('titrek eli yumuşatır', () => {
    const tr = new HandTracker();
    const rand = rng(11);
    const xs: number[] = [];
    for (let i = 0; i < 120; i++) {
      const out = tr.update(i * 33.3, [makeHand('open', { x: 500 + (rand() * 2 - 1) * 4, y: 400 })])[0]!;
      if (i > 20) xs.push(out.landmarks[LM.MIDDLE_MCP]!.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(4); // ham yayılım ~8 px
  });

  it('eksik eklemli veriyi yok sayar', () => {
    const tr = new HandTracker();
    const h = makeHand('open', P);
    expect(tr.update(0, [{ screen: h.screen.slice(0, 10), world: h.world }])).toEqual([]);
  });
});
