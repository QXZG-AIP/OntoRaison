import {
  AmbientLight, BufferGeometry, Color, DirectionalLight, InstancedMesh,
  IcosahedronGeometry, MeshPhongMaterial, Object3D, PerspectiveCamera,
  Points, PointsMaterial, Scene, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { placeLabels, type SceneData } from './observatory';

export interface SceneController {
  focus: (id: string | null) => void;
  reset: () => void;
  dispose: () => void;
}

const colors = { class: '#43daff', metric: '#ffba56', standard: '#b793ff', view: '#55f5cc' };
const tau = Math.PI * 2;

// Preserve the editor's relationship clusters in XY. Depth separates layers;
// a stable phase offsets neighbors without jittering on every selection.
function positions(data: SceneData) {
  const xs = data.nodes.map(n => n.x);
  const ys = data.nodes.map(n => n.y);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const dx = Math.max(...xs) - minX, dy = Math.max(...ys) - minY;
  const scale = 11 / Math.max(dx, dy * 1.4, 1);
  return data.nodes.map((n, i) => {
    const z = n.kind === 'metric' ? 1.1 : n.kind === 'standard' ? 1.6 : -0.5;
    return new Vector3((n.x - minX - dx/2) * scale, (minY + dy/2 - n.y) * scale,
      data.nodes.length === 1 ? 0 : z + 1.3 * Math.sin(i * 2.4));
  });
}

export function mountScene(
  host: HTMLElement, canvas: HTMLCanvasElement, context: WebGL2RenderingContext,
  data: SceneData, select: (id: string | null) => void, fail: () => void,
): SceneController {
  const backdrop = document.createElement('canvas');
  const labels = document.createElement('canvas');
  const bg = backdrop.getContext('2d')!;
  const ink = labels.getContext('2d')!;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const world = new Scene();
  const camera = new PerspectiveCamera(43, 1, 0.1, 120);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 4;
  controls.maxDistance = 54;
  controls.rotateSpeed = 0.65;
  const points = positions(data);
  const index = new Map(data.nodes.map((node, i) => [node.id, i]));
  const dense = points.length > 120;
  const size = Math.max(0.055, Math.min(0.32, 1.04 / Math.sqrt(points.length)));
  const gem = new IcosahedronGeometry(1);
  gem.rotateZ(Math.atan(1 / 1.618));
  const crystals = new InstancedMesh(gem, new MeshPhongMaterial({
    flatShading: true, shininess: 16, specular: 0xa3edff,
  }), points.length);
  const transform = new Object3D();
  points.forEach((point, i) => {
    transform.position.copy(point);
    transform.rotation.set(.22, i * .8 + .28, .12);
    transform.scale.setScalar(size);
    transform.scale.y *= data.nodes[i].kind === 'metric' ? .84 : 1.32;
    transform.updateMatrix();
    crystals.setMatrixAt(i, transform.matrix);
  });
  const key = new DirectionalLight(0xffffff, 3.2);
  key.position.set(-3, 5, 4);
  const rim = new DirectionalLight(0xa69bff, 3.4);
  rim.position.set(4, 1, -3);
  const stars = new Points(new BufferGeometry().setFromPoints(
    Array.from({ length: dense ? 350 : 2200 }, (_, i) =>
      new Vector3().setFromSphericalCoords(46 + i % 12, Math.acos(1 - 2 * ((i * .754877) % 1)), i * 2.4)),
  ), new PointsMaterial({ color: 0xb7ddff, size: .062, transparent: true, opacity: .74 }));
  world.add(crystals, key, rim, new AmbientLight(0xdaeeff, .42), stars);
  let width = 1, height = 1, distance = 15;
  let selected = data.selected;
  let hover: string | null = null;
  let frame = 0;
  let disposed = false;
  let hitAreas: { id: string; x: number; y: number; width: number; height: number }[] = [];

  // Transparent WebGL geometry sits between the projected beams and text.
  // All three layers share one camera, and render only on interaction/resize.
  const draw = () => {
    frame = 0;
    camera.updateMatrixWorld();
    bg.clearRect(0, 0, width, height);
    ink.clearRect(0, 0, width, height);
    const project = (p: Vector3) => {
      const v = p.clone().project(camera);
      return { x: (v.x + 1) * width/2, y: (1 - v.y) * height/2, visible: Math.abs(v.z) <= 1 };
    };
    const active = hover ?? selected;
    const neighbors = new Set<string>();
    const projected = points.map(project);
    // Orbital guides occupy the same space as the graph, not the camera plane.
    for (const radius of [3.35, 5.85, 6.05, 8.3]) {
      bg.beginPath();
      for (let i = 0; i <= 144; i++) {
        const angle = i * tau / 144;
        const p = project(new Vector3(radius * Math.cos(angle), -2.95, radius * Math.sin(angle)));
        if (p.visible) bg.lineTo(p.x, p.y);
        else bg.moveTo(p.x, p.y);
      }
      bg.strokeStyle = 'rgba(85,182,255,.16)';
      bg.setLineDash(radius === 6.05 ? [1, 6] : []);
      bg.stroke();
    }
    bg.setLineDash([]);
    for (const { source, target, directed } of data.links) {
      const a = projected[index.get(source)!], b = projected[index.get(target)!];
      const hot = source === active || target === active;
      if (hot) neighbors.add(source === active ? target : source);
      if (!a.visible || !b.visible) continue;
      const color = colors[data.nodes[index.get(source)!].kind];
      bg.strokeStyle = hot ? '#9dedff' : color;
      bg.globalAlpha = hot ? 1 : active ? .43 : .69;
      bg.lineWidth = hot ? 2.1 : 1.4;
      bg.shadowBlur = hot && !dense ? 9 : 0;
      bg.shadowColor = color;
      bg.beginPath();
      bg.moveTo(a.x, a.y);
      const dx = b.x - a.x, dy = b.y - a.y;
      if (source === target) {
        bg.arc(a.x, a.y - 23, 23, Math.PI/2, Math.PI/2 + tau);
      } else {
        bg.quadraticCurveTo(a.x + dx/2 - dy*.14, a.y + dy/2 + dx*.14, b.x, b.y);
      }
      bg.stroke();
      if (directed && source !== target) {
        bg.save();
        bg.translate(a.x + dx/2 - dy*.07, a.y + dy/2 + dx*.07);
        bg.rotate(Math.atan2(dy, dx));
        bg.beginPath();
        bg.moveTo(-4, -3); bg.lineTo(3, 0); bg.lineTo(-4, 3);
        bg.stroke();
        bg.restore();
      }
    }
    bg.globalAlpha = 1;
    bg.shadowBlur = 0;
    hitAreas = [];
    ink.font = '600 14px system-ui, sans-serif';
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    const candidates = [];
    for (const [i, { id, label, kind }] of data.nodes.entries()) {
      const hot = id === selected || id === hover;
      const lit = hot || !active || neighbors.has(id);
      const color = colors[kind];
      crystals.setColorAt(i, new Color(color).multiplyScalar(lit ? 1 : .42));
      const { x, y, visible } = projected[i];
      if (!visible || x < 0 || y < 0 || x > width || y > height) continue;
      const depth = -points[i].clone().applyMatrix4(camera.matrixWorldInverse).z;
      const r = Math.max(6, size * height * 1.3 / depth);
      hitAreas.push({ id, x, y, width: Math.max(24, 2*r), height: Math.max(24, 2.7*r) });
      if (!dense || (lit && active)) {
        const glow = bg.createRadialGradient(x, y, 0, x, y, r * 3);
        glow.addColorStop(0, color + (hot ? 'cf' : lit ? '75' : '30'));
        glow.addColorStop(.5, color + (lit ? '28' : '10'));
        glow.addColorStop(1, color + '00');
        bg.fillStyle = glow;
        bg.fillRect(x - r*3, y - r*3, r*6, r*6);
      }
      if (!dense || hot) {
        ink.strokeStyle = color + (lit ? 'aa' : '40');
        ink.beginPath();
        ink.ellipse(x, y, r * 1.55, r * .48, -.36, 0, Math.PI);
        ink.stroke();
      }
      if (hot) {
        ink.strokeStyle = color;
        ink.beginPath(); ink.arc(x, y, r * 1.55, 0, tau); ink.stroke();
        ink.setLineDash([3, 5]);
        ink.beginPath(); ink.arc(x, y, r * 1.85, 0, tau); ink.stroke();
        ink.setLineDash([]);
      }
      candidates.push({ id, x, y, radius: r * (hot ? 1.85 : 1.25),
        priority: selected === id ? 3 : hover === id ? 2 : neighbors.has(id) ? 1 : 0,
        width: Math.min(196, ink.measureText(label).width + 18) });
    }
    for (const { id, x, y, width: w, priority } of placeLabels(candidates, width, height)) {
      const n = data.nodes[index.get(id)!];
      hitAreas.push({ id, x, y, width: w, height: 24 });
      ink.fillStyle = priority >= 2 ? '#10374f' : '#061323d9';
      ink.strokeStyle = colors[n.kind] + (priority > 0 ? 'cd' : '42');
      ink.beginPath(); ink.roundRect(x - w/2, y - 12, w, 24, 6); ink.fill(); ink.stroke();
      ink.fillStyle = priority >= 2 ? '#ffffff' : colors[n.kind];
      let label = n.label;
      if (ink.measureText(label).width > w - 17) {
        label = Array.from(label).slice(0, 24).join('');
        while (label && ink.measureText(label + '…').width > w - 17) label = label.slice(0, -1);
        label += '…';
      }
      ink.fillText(label, x, y);
    }
    crystals.instanceColor!.needsUpdate = true;
    renderer.render(world, camera);
  };
  const schedule = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(() => {
      try { draw(); } catch { fail(); }
    });
  };
  const focus = (id: string | null) => {
    selected = id;
    hover = null;
    const point = id ? points[index.get(id)!] : null;
    controls.target.copy(point ?? new Vector3());
    camera.position.copy(controls.target).add(new Vector3(-.09, .16, 1).normalize()
      .multiplyScalar(distance * (point ? .92 : 1)));
    controls.update();
    schedule();
  };
  const resize = () => {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    camera.aspect = width / height;
    distance = Math.max(14, 18 / camera.aspect);
    controls.maxDistance = Math.max(54, distance * 1.5);
    camera.far = controls.maxDistance + 80;
    camera.updateProjectionMatrix();
    const ratio = Math.min(devicePixelRatio, dense ? 1 : 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    for (const ctx of [bg, ink]) {
      ctx.canvas.width = Math.round(width * ratio);
      ctx.canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    schedule();
  };
  const hit = (e: PointerEvent) => hitAreas.find(a =>
    Math.abs(e.offsetX - a.x) <= a.width/2 && Math.abs(e.offsetY - a.y) <= a.height/2)?.id ?? null;
  let down: { x: number; y: number; id: string | null } | null = null;
  const stopHover = () => { hover = null; canvas.style.cursor = 'grab'; schedule(); };
  const events = new AbortController();
  const opts = { signal: events.signal };
  canvas.addEventListener('webglcontextlost', fail, opts);
  canvas.addEventListener('pointerdown', e => {
    // Remember the original hit: hover-off may reposition labels before up.
    down = e.isPrimary ? { x: e.clientX, y: e.clientY, id: hit(e) } : null;
    stopHover();
    canvas.style.cursor = 'grabbing';
  }, opts);
  canvas.addEventListener('pointerup', e => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
      selected = down.id;
      select(selected);
    }
    down = null;
    stopHover();
  }, opts);
  canvas.addEventListener('pointercancel', () => { down = null; stopHover(); }, opts);
  canvas.addEventListener('pointermove', e => {
    if (e.buttons) return;
    const id = hit(e);
    if (hover === id) return;
    hover = id;
    canvas.style.cursor = id ? 'pointer' : 'grab';
    schedule();
  }, opts);
  canvas.addEventListener('pointerleave', stopHover, opts);
  host.append(backdrop, canvas, labels);
  controls.addEventListener('change', schedule);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  focus(selected);
  return {
    focus,
    reset: () => { focus(null); select(null); },
    dispose() {
      disposed = true;
      events.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      controls.removeEventListener('change', schedule);
      controls.dispose();
      crystals.dispose();
      crystals.geometry.dispose();
      crystals.material.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      host.replaceChildren();
    },
  };
}
