import type { Mode } from '../core/gestures';
import type { Pose } from '../core/pose';
import { HAND_CONNECTIONS, type TrackedHand, type Vec2 } from '../core/types';

/** Ellerin, imlecin ve çizilen izin 2B katmanı. */
export class HandOverlay {
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) throw new Error('2B tuval açılamadı');
    this.ctx = ctx;
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.w = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(
    hands: readonly TrackedHand[],
    poses: ReadonlyMap<number, Pose>,
    stroke: readonly Vec2[],
    mode: Mode,
    dwellAt: Vec2 | null = null,
    dwell = 0,
  ): void {
    const c = this.ctx;
    c.clearRect(0, 0, this.w, this.h);

    if (stroke.length > 1) {
      c.save();
      c.strokeStyle = '#7fe3ff';
      c.lineWidth = 4;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.shadowColor = '#1ec8ff';
      c.shadowBlur = 16;
      c.beginPath();
      c.moveTo(stroke[0]!.x, stroke[0]!.y);
      for (let i = 1; i < stroke.length; i++) c.lineTo(stroke[i]!.x, stroke[i]!.y);
      c.stroke();
      c.restore();
    }

    for (const hand of hands) {
      const lm = hand.landmarks;
      const pose = poses.get(hand.id);
      c.strokeStyle = 'rgba(127, 227, 255, 0.35)';
      c.lineWidth = 2;
      c.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        c.moveTo(lm[a]!.x, lm[a]!.y);
        c.lineTo(lm[b]!.x, lm[b]!.y);
      }
      c.stroke();
      c.fillStyle = 'rgba(127, 227, 255, 0.7)';
      for (const p of lm) {
        c.beginPath();
        c.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        c.fill();
      }

      if (!pose) continue;
      if (pose.pinching) {
        const color = mode === 'scale' ? '#ffb547' : '#7fe3ff';
        c.fillStyle = color;
        c.shadowColor = color;
        c.shadowBlur = 18;
        c.beginPath();
        c.arc(pose.pinchPoint.x, pose.pinchPoint.y, 9, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
      } else {
        c.strokeStyle = 'rgba(127, 227, 255, 0.6)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(pose.pinchPoint.x, pose.pinchPoint.y, 9, 0, Math.PI * 2);
        c.stroke();
      }
      if (mode === 'zoom') {
        c.strokeStyle = '#ffb547';
        c.setLineDash([6, 6]);
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(lm[4]!.x, lm[4]!.y);
        c.lineTo(lm[8]!.x, lm[8]!.y);
        c.stroke();
        c.setLineDash([]);
      }
      if (pose.pointing) {
        c.fillStyle = '#ffffff';
        c.shadowColor = '#7fe3ff';
        c.shadowBlur = 14;
        c.beginPath();
        c.arc(pose.indexTip.x, pose.indexTip.y, 6, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
      }
    }

    // Parmak tutuluyor: düzeltmeye kalan süreyi gösteren dolan halka.
    if (dwellAt && dwell > 0.05) {
      c.save();
      c.lineWidth = 4;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(127, 227, 255, 0.25)';
      c.beginPath();
      c.arc(dwellAt.x, dwellAt.y, 22, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = '#ffb547';
      c.shadowColor = '#ffb547';
      c.shadowBlur = 12;
      c.beginPath();
      c.arc(dwellAt.x, dwellAt.y, 22, -Math.PI / 2, -Math.PI / 2 + dwell * Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // Ölçeklemede iki kıstırma noktası arasında çizgi.
    if (mode === 'scale') {
      const pinch = [...poses.values()].filter((p) => p.pinching);
      if (pinch.length >= 2) {
        c.strokeStyle = 'rgba(255, 181, 71, 0.6)';
        c.setLineDash([6, 6]);
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(pinch[0]!.pinchPoint.x, pinch[0]!.pinchPoint.y);
        c.lineTo(pinch[1]!.pinchPoint.x, pinch[1]!.pinchPoint.y);
        c.stroke();
        c.setLineDash([]);
      }
    }
  }
}
