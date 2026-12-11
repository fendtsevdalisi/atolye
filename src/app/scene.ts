import * as THREE from 'three';
import {
  outlineDims,
  pickAxis,
  shapeToMm,
  shapeToOutline,
  snapShapeMm,
  stretchOutline,
  type Axis,
  type Outline,
} from '../core/outline';
import type { Shape2D } from '../core/recognizer';
import { snap } from '../core/geometry';
import type { Vec2 } from '../core/types';

/** Ekranın dikeyde gösterdiği alan (mm). Ölçek bundan çıkar. */
const VIEW_HEIGHT_MM = 300;
const FOV = 35;
const PLATE_THICKNESS_MM = 8;
const WIRE_RADIUS_MM = 2;
export const MIN_SIZE_MM = 2;
export const SIZE_STEP_MM = 1;

const COLOR = {
  bg: 0x05080d,
  grid: 0x0e2a3a,
  gridMain: 0x16455c,
  body: 0x1ec8ff,
  edge: 0x7fe3ff,
  selected: 0xffb547,
  locked: 0xff6b6b,
};

/** Ortam dönüşü: ekran genişliğinin yarısı kadar sürükleme ≈ 270°. */
const ORBIT_GAIN = 1.5;
/** Yakınlaştırma sınırları (başlangıç uzaklığının katı). */
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 6;
/** Başparmak-işaret açıklığındaki birim değişimin yakınlaştırma etkisi. */
const ZOOM_GAIN = 1.8;
const MAX_PITCH = THREE.MathUtils.degToRad(85);
/** İki elle döndürürken 45°'nin katlarına bu kadar yakınsa oraya oturur (derece). */
const TURN_MAGNET_DEG = 4;

/** Kaydedilebilir şekil durumu (geri alma için). */
export interface ShapeState {
  id: number;
  /** Dış hat, mm, merkeze göre. */
  outline: Outline;
  /** Levha kalınlığı (mm). Tellerde kullanılmaz. */
  depth: number;
  locked: boolean;
  /** Hazır tasarım parçası: ölçü etiketi yalnız seçilince görünür (kalabalık olmasın). */
  quiet?: boolean;
  /** Aynı gruptaki parçalar (hazır tasarım) birlikte döner ve birlikte büyür. */
  group?: number;
  /** Gövde rengi (yoksa varsayılan mavi). */
  color?: number;
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

interface Shape {
  state: ShapeState;
  group: THREE.Group;
  body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  edges: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  label: HTMLDivElement;
  /** Etiket konumu için örnek kenar noktaları (mm). */
  rim: Vec2[];
  radius: number;
}

/** İki elle düzenlemenin başlangıç durumu. */
export interface TwoHandEdit {
  id: number;
  axis: Axis;
  outline: Outline;
  depth: number;
  quaternion: THREE.Quaternion;
  /** Grup düzenlemesi: dönüş merkezi ve üyelerin başlangıç durumu. */
  pivot: THREE.Vector3;
  members: { id: number; position: THREE.Vector3; quaternion: THREE.Quaternion; outline: Outline; depth: number }[];
}

/** 3B atölye sahnesi. 1 birim = 1 mm. */
export class Workshop {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly shapes = new Map<number, Shape>();
  private nextId = 1;
  private nextGroup = 1;
  private _selected: number | null = null;
  private activeLabel: number | null = null;
  private history: ShapeState[][] = [];
  private viewW = 1;
  private viewH = 1;
  private readonly tmp = new THREE.Vector3();
  private readonly homeDist = VIEW_HEIGHT_MM / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  private dist = this.homeDist;
  private yaw = 0;
  private pitch = 0;

  constructor(
    private readonly host: HTMLElement,
    private readonly labelLayer: HTMLElement,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(COLOR.bg);
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 10, 5000);
    this.placeCamera();

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(200, 300, 500);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x66ccff, 0.8);
    rim.position.set(-300, -200, -200);
    this.scene.add(rim);

    this.scene.add(makeGrid());
    this.resize();
  }

  get selected(): number | null {
    return this._selected;
  }

  /** Ekrandaki 1 mm'nin piksel karşılığı (bakılan merkezde). */
  get pxPerMm(): number {
    return (this.viewH / VIEW_HEIGHT_MM) * (this.homeDist / this.dist);
  }

  /* ------------------------------ ortam ------------------------------ */

  /** Ortamı döndürür. */
  orbitBy(deltaPx: Vec2): void {
    const k = (ORBIT_GAIN * 2 * Math.PI) / this.viewW;
    this.yaw -= deltaPx.x * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + deltaPx.y * k, -MAX_PITCH, MAX_PITCH);
    this.placeCamera();
  }

  /** spread > 0 (parmaklar ayrıldı) → ortam küçülür. */
  zoomBy(spread: number): void {
    const d = this.dist * Math.exp(spread * ZOOM_GAIN);
    this.dist = THREE.MathUtils.clamp(d, this.homeDist * ZOOM_MIN, this.homeDist * ZOOM_MAX);
    this.placeCamera();
  }

  resetView(): void {
    this.yaw = this.pitch = 0;
    this.dist = this.homeDist;
    this.placeCamera();
  }

  private placeCamera(): void {
    this.camera.position.setFromSphericalCoords(this.dist, Math.PI / 2 - this.pitch, this.yaw);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
  }

  resize(): void {
    this.viewW = this.host.clientWidth || window.innerWidth;
    this.viewH = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(this.viewW, this.viewH, false);
    this.camera.aspect = this.viewW / this.viewH;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Ekran pikseli → bakışa dik, merkezden geçen çizim düzleminde nokta
   * (mm, düzlemin sağ/yukarı eksenlerinde). Ortam döndürülmüşken de çizilir.
   */
  screenToPlane(p: Vec2): Vec2 {
    const ndc = new THREE.Vector3((p.x / this.viewW) * 2 - 1, -(p.y / this.viewH) * 2 + 1, 0.5);
    ndc.unproject(this.camera);
    const dir = ndc.sub(this.camera.position).normalize();
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    const t = -this.camera.position.dot(forward) / dir.dot(forward);
    const hit = this.camera.position.clone().addScaledVector(dir, t);
    const q = this.camera.quaternion;
    return {
      x: hit.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(q)),
      y: hit.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(q)),
    };
  }

  worldToScreen(v: THREE.Vector3): Vec2 {
    const p = this.tmp.copy(v).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.viewW, y: ((1 - p.y) / 2) * this.viewH };
  }

  /** Tanınmış (düzeltilmiş) şekli ekler; ölçüler tam mm'ye yuvarlanır. */
  addRecognized(shapePx: Shape2D): string {
    let mm = snapShapeMm(shapeToMm(shapePx, (p) => this.screenToPlane(p), this.pxPerMm), SIZE_STEP_MM, MIN_SIZE_MM);
    // Eğik dikdörtgen ve çizginin açısı şeklin dönüşüne taşınır ki eksenleri kendi kenarları olsun.
    let roll = 0;
    if (mm.kind === 'rect') {
      roll = mm.angle;
      mm = { ...mm, angle: 0 };
    } else if (mm.kind === 'line') {
      roll = Math.atan(Math.tan(Math.atan2(mm.b.y - mm.a.y, mm.b.x - mm.a.x)));
      const m = { x: (mm.a.x + mm.b.x) / 2, y: (mm.a.y + mm.b.y) / 2 };
      const half = Math.hypot(mm.b.x - mm.a.x, mm.b.y - mm.a.y) / 2;
      mm = { kind: 'line', a: { x: m.x - half, y: m.y }, b: { x: m.x + half, y: m.y } };
    }
    return this.addOutline(shapeToOutline(mm), roll);
  }

  /** Düzeltilmeyen çizimi (ekran px) olduğu gibi ekler. */
  addRaw(outlinePx: Outline): string {
    return this.addOutline({ ...outlinePx, points: outlinePx.points.map((p) => this.screenToPlane(p)) }, 0);
  }

  /** Ekrandaki noktanın üstündeki (yakınındaki) şekil. */
  shapeAt(p: Vec2): number | null {
    let best: number | null = null;
    let bestD = Infinity;
    for (const [id, s] of this.shapes) {
      const c = this.worldToScreen(s.group.position);
      const reach = s.radius * this.pxPerMm * 1.2 + 30;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < reach && d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  /** Düzenlenecek şekil: seçili olan; seçim yoksa noktaya en yakın kilitsiz şekil. */
  pick(p: Vec2): number | null {
    if (this._selected !== null) return this._selected;
    let best: number | null = null;
    let bestD = Infinity;
    for (const [id, s] of this.shapes) {
      if (s.state.locked) continue;
      const c = this.worldToScreen(s.group.position);
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  isLocked(id: number): boolean {
    return this.shapes.get(id)?.state.locked ?? false;
  }

  /** Kilidi açar / kapatır; yeni durumu döner. */
  toggleLock(id: number): boolean {
    const s = this.shapes.get(id);
    if (!s) return false;
    this.pushHistory();
    s.state.locked = !s.state.locked;
    this.rebuildGeometry(s);
    this.select(this._selected);
    return s.state.locked;
  }

  select(id: number | null): void {
    this._selected = id;
    for (const [sid, s] of this.shapes) {
      const on = sid === id;
      s.edges.material.color.setHex(s.state.locked ? COLOR.locked : on ? COLOR.selected : COLOR.edge);
      s.body.material.emissiveIntensity = (on ? 0.35 : 0.18) * (s.state.outline.wire3d ? 0.6 : 1);
      s.label.classList.toggle('selected', on);
    }
  }

  /** Bir düzenleme başlamadan önce çağrılır (geri almak için). */
  beginEdit(id: number): void {
    if (this.shapes.has(id)) this.pushHistory();
  }

  rotateBy(id: number, deltaPx: Vec2): void {
    const s = this.shapes.get(id);
    if (!s || s.state.locked) return;
    const k = (2 * Math.PI) / this.viewW; // ekran genişliği = 360°
    const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deltaPx.x * k);
    const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), deltaPx.y * k);
    const q = qy.premultiply(qx); // önce y, sonra x
    const members = this.groupOf(s);
    const pivot = this.pivotOf(members);
    for (const m of members) {
      m.group.position.sub(pivot).applyQuaternion(q).add(pivot);
      m.state.position = m.group.position.toArray() as [number, number, number];
      this.setQuaternion(m, m.group.quaternion.clone().premultiply(q));
    }
  }

  /** Şekil ve grup arkadaşları (grupsuzsa yalnız kendisi). */
  private groupOf(s: Shape): Shape[] {
    const g = s.state.group;
    return g === undefined ? [s] : [...this.shapes.values()].filter((m) => m.state.group === g);
  }

  /** Grubun dönüş merkezi: üyelerin konumlarının sınır kutusu ortası. */
  private pivotOf(members: readonly Shape[]): THREE.Vector3 {
    const box = new THREE.Box3();
    for (const m of members) box.expandByPoint(m.group.position);
    return box.getCenter(new THREE.Vector3());
  }

  /**
   * İki elle düzenleme başlatır: o anki ölçü ve duruş temel alınır, ellerin
   * hizasına göre büyüyecek eksen seçilir.
   */
  beginTwoHands(id: number, handAngle: number): TwoHandEdit | null {
    const s = this.shapes.get(id);
    if (!s) return null;
    const c = this.worldToScreen(s.group.position);
    const probe = 20; // mm
    const seen = (x: number, y: number, z: number): Vec2 => {
      const end = new THREE.Vector3(x, y, z).multiplyScalar(probe).applyQuaternion(s.group.quaternion);
      const q = this.worldToScreen(end.add(s.group.position));
      const k = probe * this.pxPerMm;
      return { x: (q.x - c.x) / k, y: (q.y - c.y) / k };
    };
    const axes = { x: seen(1, 0, 0), y: seen(0, 1, 0), z: s.state.outline.closed ? seen(0, 0, 1) : { x: 0, y: 0 } };
    const members = this.groupOf(s);
    return {
      id,
      axis: pickAxis(handAngle, axes),
      outline: s.state.outline,
      depth: s.state.depth,
      quaternion: s.group.quaternion.clone(),
      pivot: this.pivotOf(members),
      members: members.map((m) => ({
        id: m.state.id,
        position: m.group.position.clone(),
        quaternion: m.group.quaternion.clone(),
        outline: m.state.outline,
        depth: m.state.depth,
      })),
    };
  }

  /** ratio: eller arası uzaklığın değişimi; turn: ellerin dönüşü (ekranda saat yönü +). */
  applyTwoHands(edit: TwoHandEdit, ratio: number, turn: number): void {
    const s = this.shapes.get(edit.id);
    if (!s || s.state.locked) return;
    let deg = THREE.MathUtils.radToDeg(turn);
    const near = Math.round(deg / 45) * 45;
    deg = Math.abs(deg - near) <= TURN_MAGNET_DEG ? near : Math.round(deg);
    // Bakış ekseni etrafında; ekranda saat yönü, dünyada eksi açıdır.
    const viewAxis = this.camera.getWorldDirection(new THREE.Vector3()).negate();
    const spin = new THREE.Quaternion().setFromAxisAngle(viewAxis, -THREE.MathUtils.degToRad(deg));
    const stretched = stretchOutline(edit.outline, edit.axis, ratio, SIZE_STEP_MM, MIN_SIZE_MM);
    // Gruplu ve üç boyut birden: tüm tasarım aynı oranla büyür (tutulan parçanın ölçüsü tam mm'ye oturur).
    const groupScale = edit.members.length > 1 && edit.axis === 'all';
    const k = groupScale ? Math.max(...extentOf(stretched)) / Math.max(...extentOf(edit.outline), 1e-6) : 1;
    for (const m of edit.members) {
      const ms = this.shapes.get(m.id);
      if (!ms) continue;
      const pos = m.position.clone().sub(edit.pivot).multiplyScalar(k).applyQuaternion(spin).add(edit.pivot);
      ms.group.position.copy(pos);
      ms.state.position = pos.toArray() as [number, number, number];
      this.setQuaternion(ms, m.quaternion.clone().premultiply(spin));
      if (m.id === edit.id && !groupScale) {
        ms.state.outline = stretched;
        if (edit.axis === 'z' || edit.axis === 'all') ms.state.depth = snap(edit.depth * ratio, SIZE_STEP_MM, MIN_SIZE_MM);
        this.rebuildGeometry(ms);
      } else if (groupScale) {
        ms.state.outline = scaleAround(m.outline, k);
        ms.state.depth = Math.max(MIN_SIZE_MM, m.depth * k);
        this.rebuildGeometry(ms);
      }
    }
  }

  private setQuaternion(s: Shape, q: THREE.Quaternion): void {
    q.normalize();
    s.group.quaternion.copy(q);
    s.state.quaternion = [q.x, q.y, q.z, q.w];
  }

  /** Canlı ölçü etiketini büyük göster (ölçekleme sırasında). */
  setActiveLabel(id: number | null): void {
    this.activeLabel = id;
    for (const [sid, s] of this.shapes) s.label.classList.toggle('active', sid === id);
  }

  removeSelected(): boolean {
    if (this._selected === null || !this.shapes.has(this._selected) || this.isLocked(this._selected)) return false;
    this.pushHistory();
    this.destroy(this._selected);
    this.select(null);
    return true;
  }

  /** Tüm şekilleri kaldırır (geri alınabilir). */
  clear(): void {
    if (this.shapes.size === 0) return;
    this.pushHistory();
    for (const id of [...this.shapes.keys()]) this.destroy(id);
    this.select(null);
  }

  undo(): boolean {
    const prev = this.history.pop();
    if (!prev) return false;
    this.restore(prev);
    return true;
  }

  snapshot(): ShapeState[] {
    return [...this.shapes.values()].map((s) => structuredClone(s.state));
  }

  /** Şekillerin ölçü metinleri (test erişimi için). */
  labels(): string[] {
    return [...this.shapes.values()].map((s) => s.label.textContent ?? '');
  }

  render(): void {
    for (const [id, s] of this.shapes) this.placeLabel(id, s);
    this.renderer.render(this.scene, this.camera);
  }

  /* ------------------------------------------------------------------ */

  /** o: çizim düzleminde (sağ/yukarı, mm); roll: o düzlemde ek dönüş. */
  private addOutline(o: Outline, roll: number): string {
    this.pushHistory();
    // Merkeze taşı: konum gruba, dış hat merkeze göre.
    const c = boundsCenter(o.points);
    const local = shiftOutline(o, c);
    const view = this.camera.quaternion;
    const pos = new THREE.Vector3(c.x, c.y, 0).applyQuaternion(view);
    const q = view.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll));
    const state: ShapeState = {
      id: this.nextId++,
      outline: local,
      depth: PLATE_THICKNESS_MM,
      locked: false,
      position: [pos.x, pos.y, pos.z],
      quaternion: [q.x, q.y, q.z, q.w],
    };
    this.build(state);
    this.select(state.id);
    return outlineDims(local).text;
  }

  /**
   * Hazır tasarımı açar: sahne temizlenir, görünüm sıfırlanır, parçalar
   * karşıdan bakan düzleme dizilir. Tek adımda geri alınabilir.
   */
  loadDesign(parts: readonly { outline: Outline; depth: number; color?: number; z?: number }[]): void {
    this.pushHistory();
    for (const id of [...this.shapes.keys()]) this.destroy(id);
    this.resetView();
    const group = this.nextGroup++;
    for (const part of parts) {
      const c = boundsCenter(part.outline.points);
      this.build({
        id: this.nextId++,
        outline: shiftOutline(part.outline, c),
        depth: part.depth,
        locked: false,
        quiet: true,
        group,
        ...(part.color !== undefined ? { color: part.color } : {}),
        position: [c.x, c.y, part.z ?? 0],
        quaternion: [0, 0, 0, 1],
      });
    }
    this.select(null);
  }

  private pushHistory(): void {
    this.history.push(this.snapshot());
    if (this.history.length > 100) this.history.shift();
  }

  private restore(states: ShapeState[]): void {
    for (const id of [...this.shapes.keys()]) this.destroy(id);
    for (const st of states) this.build(structuredClone(st));
    const ids = [...this.shapes.keys()];
    const keep = this._selected !== null && this.shapes.has(this._selected) ? this._selected : ids.at(-1) ?? null;
    this.select(keep);
  }

  private build(state: ShapeState): void {
    const group = new THREE.Group();
    group.position.fromArray(state.position);
    group.quaternion.fromArray(state.quaternion);

    const tint = state.color ?? COLOR.body;
    // Tel (bobin) opak metaldir: saydam levhaların altında kaybolmasın.
    const metal = !!state.outline.wire3d;
    const body = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshPhysicalMaterial(
        metal
          ? { color: tint, emissive: tint, emissiveIntensity: 0.12, metalness: 0.75, roughness: 0.3 }
          : {
              color: tint,
              emissive: tint,
              emissiveIntensity: 0.18,
              metalness: 0.2,
              roughness: 0.35,
              transparent: true,
              opacity: 0.55,
              depthWrite: false,
              side: THREE.DoubleSide,
            },
      ),
    );
    const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: COLOR.edge }));
    group.add(body, edges);
    this.scene.add(group);

    const label = document.createElement('div');
    label.className = state.quiet ? 'dim-label quiet' : 'dim-label';
    this.labelLayer.appendChild(label);

    const shape: Shape = { state, group, body, edges, label, rim: [], radius: 1 };
    this.rebuildGeometry(shape);
    this.shapes.set(state.id, shape);
  }

  /** Geometriyi dış hattan yeniden üretir (ölçekleme sırasında da). */
  private rebuildGeometry(s: Shape): void {
    const o = s.state.outline;
    const step = Math.max(1, Math.floor(o.points.length / 32));
    s.rim = o.points.filter((_, i) => i % step === 0);
    s.radius = Math.max(...o.points.map((p) => Math.hypot(p.x, p.y)), 1);
    let geo: THREE.BufferGeometry;
    if (o.wire3d) {
      const curve = new THREE.CatmullRomCurve3(o.wire3d.map((p) => new THREE.Vector3(p.x, p.y, p.z)), false, 'centripetal');
      geo = new THREE.TubeGeometry(curve, Math.min(8000, o.wire3d.length * 2), s.state.depth / 2, 6, false);
    } else if (o.closed) {
      const shape = new THREE.Shape(o.points.map((p) => new THREE.Vector2(p.x, p.y)));
      for (const h of o.holes ?? []) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, p.y))));
      geo = new THREE.ExtrudeGeometry(shape, { depth: s.state.depth, bevelEnabled: false, curveSegments: 1 });
      geo.translate(0, 0, -s.state.depth / 2);
    } else {
      const v = o.points.map((p) => new THREE.Vector3(p.x, p.y, 0));
      const curve =
        v.length === 2 ? new THREE.LineCurve3(v[0]!, v[1]!) : new THREE.CatmullRomCurve3(v, false, 'centripetal');
      const seg = v.length === 2 ? 1 : Math.min(256, v.length * 3);
      geo = new THREE.TubeGeometry(curve, seg, WIRE_RADIUS_MM, 12, false);
    }
    s.body.geometry.dispose();
    s.edges.geometry.dispose();
    s.body.geometry = geo;
    // Telin kenar çizgisi karmaşa yapar; yalnız levhalarda.
    s.edges.geometry = o.wire3d ? new THREE.BufferGeometry() : new THREE.EdgesGeometry(geo, 30);
    const thick = o.closed ? ` · kalınlık ${s.state.depth}` : '';
    s.label.textContent = (s.state.locked ? '🔒 ' : '') + outlineDims(o).text + thick;
  }

  private destroy(id: number): void {
    const s = this.shapes.get(id);
    if (!s) return;
    this.scene.remove(s.group);
    s.body.geometry.dispose();
    s.edges.geometry.dispose();
    s.body.material.dispose();
    s.edges.material.dispose();
    s.label.remove();
    this.shapes.delete(id);
  }

  /** Etiketi şeklin ekrandaki gerçek sağ kenarına bağlar (döndürülmüş olsa da). */
  private placeLabel(id: number, s: Shape): void {
    const c = this.worldToScreen(s.group.position);
    let maxX = -Infinity;
    let minY = Infinity;
    for (const p of s.rim) {
      this.tmp.set(p.x, p.y, 0).applyQuaternion(s.group.quaternion).add(s.group.position);
      const q = this.worldToScreen(this.tmp);
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
    }
    const active = id === this.activeLabel;
    const x = active ? c.x : maxX + 14;
    const y = active ? minY - 22 : c.y;
    s.label.style.transform = `translate(${x}px, ${y}px) translate(${active ? '-50%' : '0'}, -50%)`;
  }
}

function extentOf(o: Outline): [number, number] {
  const xs = o.points.map((p) => p.x);
  const ys = o.points.map((p) => p.y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

/** Yerel (merkezli) dış hattı delikleriyle k kat büyütür. */
function scaleAround(o: Outline, k: number): Outline {
  const mv = (p: Vec2) => ({ x: p.x * k, y: p.y * k });
  return {
    ...o,
    points: o.points.map(mv),
    ...(o.holes ? { holes: o.holes.map((h) => h.map(mv)) } : {}),
    ...(o.wire3d ? { wire3d: o.wire3d.map((q) => ({ x: q.x * k, y: q.y * k, z: q.z * k })) } : {}),
  };
}

/** Dış hattı (delikleriyle) c kadar geri kaydırır: c yeni merkez olur. */
function shiftOutline(o: Outline, c: Vec2): Outline {
  const mv = (p: Vec2) => ({ x: p.x - c.x, y: p.y - c.y });
  return {
    ...o,
    points: o.points.map(mv),
    ...(o.holes ? { holes: o.holes.map((h) => h.map(mv)) } : {}),
    ...(o.wire3d ? { wire3d: o.wire3d.map((q) => ({ ...mv(q), z: q.z })) } : {}),
  };
}

function boundsCenter(pts: readonly Vec2[]): Vec2 {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

function makeGrid(): THREE.Group {
  const g = new THREE.Group();
  const minor = new THREE.GridHelper(2000, 200, COLOR.grid, COLOR.grid); // 10 mm
  const major = new THREE.GridHelper(2000, 20, COLOR.gridMain, COLOR.gridMain); // 100 mm
  for (const grid of [minor, major]) {
    grid.rotation.x = Math.PI / 2; // XY düzlemine yatır
    // Levhaların hemen arkası: ızgara kareleri ekranda gerçek 10 mm'ye denk gelir.
    grid.position.z = -(PLATE_THICKNESS_MM / 2 + 1);
    const mat = grid.material as THREE.Material;
    mat.transparent = true;
    mat.opacity = grid === minor ? 0.35 : 0.6;
    mat.depthWrite = false;
    g.add(grid);
  }
  return g;
}
