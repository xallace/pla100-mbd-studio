/* PLA-100 Product Definition Studio · 3D viewer (three.js r128, orthographic).
   Draws the 174 STEP solids from data/mesh.js, paints linked faces, places PMI labels and picks faces.
   Colours come from the design tokens (DESIGN.md §7); no sRGB output encoding (dark scene). */
"use strict";
const $ = id => document.getElementById(id);
const MODEL = window.PLA_CATALOG;
const { FACE, PART } = PLAModel.indexCatalog(MODEL);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const posText = PLAModel.posText;
const typeName = PLAModel.typeName;
const statusName = PLAModel.STATUS_NAME;
const nice = (v, digits = 2) => Number(v).toLocaleString('en-US', { maximumFractionDigits: digits });
const v3 = a => new THREE.Vector3(...a);

/* tokens, with the frozen values as fallback when /design/xallace-ui.css is not loaded (file://) */
const TOKEN_FALLBACK = {
  '--st-ok': '#58b691', '--st-warn': '#ed864b', '--st-info': '#56a8e4', '--accent': '#ff7d61',
  '--draw-paper': '#0a101a', '--draw-ink': '#e9edf5', '--draw-ink-soft': '#a8b3c5', '--draw-dim': '#7f8b9f',
  '--text-dim': '#7f8b9f', '--bg-app': '#090d16'
};
const token = name => (getComputedStyle(document.documentElement).getPropertyValue(name).trim() || TOKEN_FALLBACK[name]);
const statusColor = {};
const ink = {};
function readTokens() {
  Object.assign(statusColor, {
    specified: token('--st-ok'), review: token('--st-warn'), reference: token('--st-info'),
    draft: token('--draw-ink'), unlinked: token('--text-dim')
  });
  Object.assign(ink, {
    paper: token('--draw-paper'), ink: token('--draw-ink'), soft: token('--draw-ink-soft'),
    dim: token('--draw-dim'), accent: token('--accent'), edge: token('--bg-app')
  });
}
readTokens();
const rgbOf = css => { const c = new THREE.Color(css); return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]; };
const SVG_FONT = '"Iosevka Charon Mono", monospace';

async function unpackMesh() {
  const binary = atob(window.PLA_MESH_GZ_B64);
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return fflate.gunzipSync(bytes);
}

class AxisViewer {
  constructor(bytes, onFace, onRecord) {
    this.canvas = $('sceneCanvas');
    this.host = $('viewport');
    this.onFace = onFace;
    this.onRecord = onRecord;
    this.mode = 'iso';
    this.isolated = 0;
    this.body = 0;
    this.section = 'off';
    this.explosion = 0;
    this.focusSet = new Set();
    this.face = 0;
    this.showTags = true;
    this.showEdges = true;
    this.showPlane = false;
    this.labelRecords = [];
    this.tagEls = [];
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-240, 240, 150, -150, 0.02, 8000);
    this.camera.up.set(0, 0, 1);
    this.renderer = null;
    try {
      if (new URLSearchParams(location.search).has('canvas')) throw new Error('Software view requested');
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
      this.renderer.setClearColor(new THREE.Color(ink.paper), 0);
      this.renderer.localClippingEnabled = true;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    } catch (err) {
      // A failed GL context cannot be switched to 2D; replace just the canvas.
      const fresh = document.createElement('canvas');
      fresh.id = this.canvas.id;
      this.canvas.replaceWith(fresh);
      this.canvas = fresh;
      this.context = fresh.getContext('2d');
      this.scratch = document.createElement('canvas');
      this.scratchContext = this.scratch.getContext('2d');
    }
    this.controls = new THREE.OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = false;
    this.controls.minZoom = 0.04;
    this.controls.maxZoom = 300;
    this.controls.addEventListener('change', () => this.request());
    // dimmed lights: colours are output as authored (no sRGB re-encoding)
    this.scene.add(new THREE.HemisphereLight(new THREE.Color(ink.ink), new THREE.Color(ink.dim), 0.62));
    for (const [where, power] of [[[-160, -240, 340], 0.62], [[140, 130, 180], 0.28]]) {
      const light = new THREE.DirectionalLight(new THREE.Color(ink.ink), power);
      light.position.copy(v3(where));
      this.scene.add(light);
    }
    const grid = new THREE.GridHelper(800, 40, new THREE.Color(ink.dim), new THREE.Color(ink.dim));
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.6;
    grid.material.transparent = true;
    grid.material.opacity = 0.14;
    grid.material.depthWrite = false;
    this.scene.add(grid);
    this.material = new THREE.MeshPhongMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, shininess: 30, specular: new THREE.Color(ink.dim).multiplyScalar(0.25) });
    this.material.polygonOffset = true;
    this.material.polygonOffsetFactor = 1;
    this.material.polygonOffsetUnits = 1;
    this.outlineMaterial = new THREE.LineBasicMaterial({ color: new THREE.Color(ink.edge), transparent: true, opacity: 0.6, depthWrite: false });
    this.items = MODEL.meshes.map((m, i) => {
      const geom = new THREE.BufferGeometry();
      const pts = new Float32Array(bytes.buffer, bytes.byteOffset + m.positionOffset, m.vertexCount * 3);
      const normals = new Int16Array(bytes.buffer, bytes.byteOffset + m.normalOffset, m.vertexCount * 3);
      const index = m.wide ? new Uint32Array(bytes.buffer, bytes.byteOffset + m.indexOffset, m.indexCount) : new Uint16Array(bytes.buffer, bytes.byteOffset + m.indexOffset, m.indexCount);
      const base = new THREE.Color(PART.get(m.pos).color);
      const colors = new Float32Array(m.vertexCount * 3);
      for (let j = 0; j < colors.length; j += 3) base.toArray(colors, j);
      geom.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
      geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geom.setIndex(new THREE.BufferAttribute(index, 1));
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
      const mesh = new THREE.Mesh(geom, this.material);
      mesh.userData.mid = i;
      this.scene.add(mesh);
      const edgeIndices = m.wide ? new Uint32Array(bytes.buffer, bytes.byteOffset + m.edgeOffset, m.edgeCount * 2) : new Uint16Array(bytes.buffer, bytes.byteOffset + m.edgeOffset, m.edgeCount * 2);
      const outlineGeometry = new THREE.BufferGeometry();
      outlineGeometry.setAttribute('position', geom.getAttribute('position'));
      outlineGeometry.setIndex(new THREE.BufferAttribute(edgeIndices, 1));
      const outline = new THREE.LineSegments(outlineGeometry, this.outlineMaterial);
      outline.renderOrder = 1;
      mesh.add(outline);
      return { mesh, meta: m, base, pts, normals, index, colors, edgeIndices, outline };
    });
    this.ray = new THREE.Raycaster();
    this.canvas.addEventListener('pointerdown', e => { this.press = [e.clientX, e.clientY, e.button]; });
    this.canvas.addEventListener('pointerup', e => {
      if (this.press && this.press[2] === 0 && Math.hypot(e.clientX - this.press[0], e.clientY - this.press[1]) < 4) this.pick(e);
      this.press = null;
    });
    this.canvas.addEventListener('pointercancel', () => { this.press = null; });
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.host);
    window.addEventListener('resize', () => this.request());   // xallace-type.js fires one resize after the web fonts load
    this.fit('iso');
    $('renderMode').textContent = this.renderer ? 'WebGL · 3D' : 'Canvas · 3D';
    $('loader').hidden = true;
  }
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.width = w;
    this.height = h;
    if (this.renderer) this.renderer.setSize(w, h, false);
    else {
      const scale = Math.min(1, 840 / w, 510 / h);
      this.canvas.width = Math.max(1, Math.round(w * scale));
      this.canvas.height = Math.max(1, Math.round(h * scale));
    }
    this.setFrustum(this.span || 250);
    this.request();
  }
  setFrustum(height) {
    this.span = height;
    this.camera.top = height / 2;
    this.camera.bottom = -height / 2;
    this.camera.right = height * this.width / (2 * this.height);
    this.camera.left = -this.camera.right;
    this.camera.updateProjectionMatrix();
  }
  bounds(faceIds = null) {
    const box = new THREE.Box3();
    const add = (obj, offset) => {
      box.expandByPoint(v3(obj.min).add(offset));
      box.expandByPoint(v3(obj.max).add(offset));
    };
    if (faceIds) {
      for (const id of faceIds) {
        const f = FACE.get(id), item = this.items[f.mesh];
        if (item.mesh.visible) add(f, item.mesh.position);
      }
    }
    if (box.isEmpty()) {
      for (const item of this.items) if (item.mesh.visible) add(item.meta, item.mesh.position);
    }
    return box;
  }
  fit(mode = this.mode, faces = null) {
    this.mode = mode;
    const box = this.bounds(faces), centre = box.getCenter(new THREE.Vector3()), extent = box.getSize(new THREE.Vector3());
    const directions = { iso: [-0.65, -1.3, 0.8], top: [0, 0, 1], front: [0, -1, 0], end: [-1, 0, 0], bottom: [0, 0, -1] };
    const axis = v3(directions[mode] || directions.iso).normalize();
    this.camera.up.copy(v3(mode === 'top' ? [0, 1, 0] : mode === 'bottom' ? [0, -1, 0] : [0, 0, 1]));
    this.camera.position.copy(centre).addScaledVector(axis, Math.max(130, extent.length() * 2 + 90));
    this.camera.lookAt(centre);
    this.camera.updateMatrixWorld(true);
    this.controls.target.copy(centre);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const proj = v => Math.abs(v.x) * extent.x + Math.abs(v.y) * extent.y + Math.abs(v.z) * extent.z;
    this.camera.zoom = 1;
    this.setFrustum(Math.max(2.4, proj(up), proj(right) * this.height / this.width) * 1.17);
    this.controls.update();
    this.request();
  }
  setScope(position, solid = 0) {
    this.isolated = position;
    this.body = solid;
    for (const item of this.items) {
      item.mesh.visible = (!position || item.meta.pos === position) && (!solid || item.meta.solid === solid);
    }
    this.setExplosion(position ? 0 : this.explosion);
    this.updateClip();
    this.fit();
  }
  setExplosion(value) {
    this.explosion = this.isolated ? 0 : value;
    for (const item of this.items) {
      item.mesh.position.copy(v3(PART.get(item.meta.pos).delta)).multiplyScalar(this.explosion / 100);
      item.mesh.updateMatrixWorld(true);
    }
    this.updateClip();
    this.request();
  }
  setSection(mode) {
    this.section = mode;
    this.updateClip();
    this.request();
  }
  updateClip() {
    const centre = this.bounds().getCenter(new THREE.Vector3());
    // Keep the far half when looking from the default drive-end view.
    const sections = { a: [[0, 1, 0], 0], b: [[1, 0, 0], -MODEL.stepPoseX], c: [[1, 0, 0], 25.5], x: [[1, 0, 0], -centre.x], y: [[0, 1, 0], -centre.y], z: [[0, 0, -1], centre.z] };
    const def = sections[this.section];
    this.clip = def ? new THREE.Plane(v3(def[0]), def[1]) : null;
    this.material.clippingPlanes = this.clip ? [this.clip] : [];
    this.material.needsUpdate = true;
    this.outlineMaterial.clippingPlanes = this.material.clippingPlanes;
    this.outlineMaterial.needsUpdate = true;
    const tag = this.section === 'off' ? (this.explosion ? `EXPLODED ${this.explosion}%` : 'NOMINAL POSE') : `SECTION ${this.section.toUpperCase()} · UNCAPPED`;
    $('stageMode').innerHTML = `AP214 <span>/</span> ${tag}`;
  }
  paint(id, color) {
    const f = FACE.get(id), item = this.items[f.mesh];
    for (let k = f.first * 3, end = k + f.count * 3; k < end; k++) color.toArray(item.colors, item.index[k] * 3);
    item.mesh.geometry.getAttribute('color').needsUpdate = true;
  }
  select(record, face) {
    for (const id of this.focusSet) this.paint(id, this.items[FACE.get(id).mesh].base);
    this.activeRecord = record;
    this.face = face || 0;
    this.focusSet = new Set(record?.faces || []);
    if (face) this.focusSet.add(face);
    const col = new THREE.Color(record ? statusColor[record.status] : ink.accent);
    for (const id of this.focusSet) this.paint(id, col);
    this.request();
  }
  setTags(list) {
    this.labelRecords = list;
    $('tags').replaceChildren();
    this.tagEls = list.map(r => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tag ${r.status}`;
      btn.textContent = `${r.id}  ${r.callout}`;
      btn.setAttribute('aria-label', `${r.id}: ${r.title}`);
      btn.onclick = () => this.onRecord(r.id);
      $('tags').append(btn);
      return btn;
    });
    this.request();
  }
  recordAnchor(record) {
    for (const id of record.faces) {
      const f = FACE.get(id), item = this.items[f.mesh];
      if (!item.mesh.visible) continue;
      const p = v3(f.anchor).add(item.mesh.position);
      if (!this.clip || this.clip.distanceToPoint(p) >= -0.001) return p;
    }
    if (!record.faces.length && record.scope) {
      const item = this.items.find(it => it.meta.pos === record.scope && it.mesh.visible);
      if (item) return v3(item.meta.min).add(v3(item.meta.max)).multiplyScalar(0.5).add(item.mesh.position);
    }
    return null;
  }
  screen(point) {
    const p = point.clone().project(this.camera);
    return [(p.x + 1) * this.width / 2, (1 - p.y) * this.height / 2];
  }
  overlays() {
    const w = this.width, h = this.height, boxes = [];
    const svg = [];
    if (this.showPlane) {
      const rec = this.activeRecord;
      const f = this.face ? FACE.get(this.face) : null;
      const origin = rec ? this.recordAnchor(rec) : f && this.items[f.mesh].mesh.visible ? v3(f.anchor).add(this.items[f.mesh].mesh.position) : null;
      if (origin) {
        const dimension = rec?.dimensionGraphic;
        if (dimension && !this.explosion) {
          const p1 = v3(dimension.a), p2 = v3(dimension.b), offset = v3(dimension.offset);
          const a = this.screen(p1), b = this.screen(p2), c = this.screen(p1.add(offset)), d = this.screen(p2.add(offset));
          const dist = Math.hypot(d[0] - c[0], d[1] - c[1]);
          if (dist > 4) {
            const ux = (d[0] - c[0]) / dist, uy = (d[1] - c[1]) / dist;
            const seg = (l, r) => `M${l[0]} ${l[1]}L${r[0]} ${r[1]}`;
            const arrows = (p, sign) => [-1, 1].map(side => seg(p, [p[0] + sign * ux * 6 - side * uy * 2.5, p[1] + sign * uy * 6 + side * ux * 2.5])).join(' ');
            svg.push(`<path d="${seg(a, c)} ${seg(b, d)} ${seg(c, d)} ${arrows(c, 1)} ${arrows(d, -1)}" stroke="${ink.accent}"/><text x="${(c[0] + d[0]) / 2}" y="${(c[1] + d[1]) / 2 - 7}" fill="${ink.ink}" stroke="${ink.paper}" stroke-width="3" paint-order="stroke" font-size="11" text-anchor="middle" font-family='${SVG_FONT}'>${esc(dimension.label)}</text>`);
          }
        }
        const axes = rec?.annotationPlane || 'XY';
        const unit = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
        const size = Math.max(1, this.span / this.camera.zoom * 0.24);
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => this.screen(origin.clone().addScaledVector(v3(unit[axes[0]]), a * size).addScaledVector(v3(unit[axes[1]]), b * size * 0.68)));
        svg.push(`<polygon points="${corners.map(p => p.join(',')).join(' ')}" fill="${ink.accent}" fill-opacity=".08" stroke="${ink.accent}" stroke-dasharray="5 4"/><text x="${corners[2][0] + 4}" y="${corners[2][1] - 4}" fill="${ink.soft}" stroke="${ink.paper}" stroke-width="3" paint-order="stroke" font-size="10" font-family='${SVG_FONT}'>${axes} annotation plane</text>`);
      }
    }
    for (const [i, r] of this.labelRecords.entries()) {
      const btn = this.tagEls[i];
      const anchor = this.showTags ? this.recordAnchor(r) : null;
      const screen = anchor ? this.screen(anchor) : null;
      if (!screen || screen[0] < 0 || screen[0] > w || screen[1] < 0 || screen[1] > h) { btn.hidden = true; continue; }
      btn.hidden = false;
      const [x, y] = screen, bw = btn.offsetWidth, bh = btn.offsetHeight;
      const candidates = i % 2 ? [[12, 27], [-bw - 12, 27], [10, -44], [-bw - 10, -44], [14, 58]] : [[12, -43], [-bw - 12, -43], [18, 26], [-bw - 16, 24], [15, -74]];
      let best = null, penalty = Infinity;
      for (const [dx, dy] of candidates) {
        const a = Math.max(5, Math.min(w - bw - 5, x + dx)), b = Math.max(30, Math.min(h - bh - 20, y + dy));
        const overlap = boxes.reduce((sum, rect) => sum + Math.max(0, Math.min(a + bw + 5, rect[0] + rect[2]) - Math.max(a - 5, rect[0])) * Math.max(0, Math.min(b + bh + 5, rect[1] + rect[3]) - Math.max(b - 5, rect[1])), 0);
        if (overlap < penalty) { best = [a, b]; penalty = overlap; }
        if (!overlap) break;
      }
      const [a, b] = best;
      btn.style.transform = `translate(${a}px,${b}px)`;
      boxes.push([a, b, bw, bh]);
      const endX = Math.min(a + bw, Math.max(a, x)), endY = (y < b) ? b : b + bh;
      svg.push(`<path d="M${x.toFixed(1)} ${y.toFixed(1)} L${endX.toFixed(1)} ${endY.toFixed(1)}" stroke="${statusColor[r.status]}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="${ink.paper}" stroke="${statusColor[r.status]}"/>`);
    }
    $('leaders').innerHTML = svg.join('');
  }
  pick(event) {
    const r = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector2((event.clientX - r.left) / r.width * 2 - 1, 1 - (event.clientY - r.top) / r.height * 2);
    this.camera.updateMatrixWorld(true);
    this.ray.setFromCamera(p, this.camera);
    const hit = this.ray.intersectObjects(this.items.filter(it => it.mesh.visible).map(it => it.mesh), false).find(h => !this.clip || this.clip.distanceToPoint(h.point) >= -0.0001);
    if (!hit) return;
    const meta = MODEL.meshes[hit.object.userData.mid];
    const id = meta.faces.find(fid => { const f = FACE.get(fid); return hit.faceIndex >= f.first && hit.faceIndex < f.first + f.count; });
    if (id) this.onFace(id);
  }
  request() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      if (!this.host.clientWidth) return;
      this.camera.updateMatrixWorld(true);
      if (this.renderer) this.renderer.render(this.scene, this.camera);
      else this.softwareRender();
      this.overlays();
    });
  }
  softwareRender() {
    // Orthographic software depth buffer. It uses the same triangles, selection and cut plane as WebGL.
    const w = this.canvas.width, h = this.canvas.height, ctx = this.context;
    if (!this.frame || this.frame.width !== w || this.frame.height !== h) {
      this.frame = ctx.createImageData(w, h);
      this.depth = new Float32Array(w * h);
      this.scratch.width = w;
      this.scratch.height = h;
    }
    this.frame.data.fill(0);
    this.depth.fill(Infinity);
    const pixel = this.frame.data, depth = this.depth;
    const transform = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const draw = (ax, ay, az, bx, by, bz, cx, cy, cz, red, green, blue) => {
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-6) return;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / det;
        const v = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = cz + u * (az - cz) + v * (bz - cz), p = y * w + x;
        if (z >= depth[p]) continue;
        depth[p] = z;
        pixel[4 * p] = red; pixel[4 * p + 1] = green; pixel[4 * p + 2] = blue; pixel[4 * p + 3] = 255;
      }
    };
    const highlight = rgbOf(this.activeRecord ? statusColor[this.activeRecord.status] : ink.accent);
    for (const it of this.items) {
      if (!it.mesh.visible) continue;
      const pts = it.pts, norm = it.normals, indices = it.index, offset = it.mesh.position;
      const pr = it.proj || (it.proj = new Float32Array(it.meta.vertexCount * 4));
      for (let a = 0, b = 0; a < pts.length; a += 3, b += 4) {
        const x = pts[a] + offset.x, y = pts[a + 1] + offset.y, z = pts[a + 2] + offset.z;
        pr[b] = (transform[0] * x + transform[4] * y + transform[8] * z + transform[12] + 1) * w * 0.5;
        pr[b + 1] = (1 - transform[1] * x - transform[5] * y - transform[9] * z - transform[13]) * h * 0.5;
        pr[b + 2] = transform[2] * x + transform[6] * y + transform[10] * z + transform[14];
        pr[b + 3] = this.clip ? this.clip.normal.x * x + this.clip.normal.y * y + this.clip.normal.z * z + this.clip.constant : 1;
      }
      const base = rgbOf(PART.get(it.meta.pos).color);
      for (const id of it.meta.faces) {
        const f = FACE.get(id), rgb = this.focusSet.has(id) ? highlight : base;
        for (let t = f.first * 3, end = t + f.count * 3; t < end; t += 3) {
          const i = indices[t], j = indices[t + 1], k = indices[t + 2], a = i * 4, b = j * 4, c = k * 4;
          const ca = pr[a + 3], cb = pr[b + 3], cc = pr[c + 3];
          if (Math.max(ca, cb, cc) < 0) continue;
          const shade = 0.48 + 0.54 * Math.abs((-0.32 * (norm[i * 3] + norm[j * 3] + norm[k * 3]) - 0.42 * (norm[i * 3 + 1] + norm[j * 3 + 1] + norm[k * 3 + 1]) + 0.84 * (norm[i * 3 + 2] + norm[j * 3 + 2] + norm[k * 3 + 2])) / 98301);
          const red = rgb[0] * shade, green = rgb[1] * shade, blue = rgb[2] * shade;
          if (Math.min(ca, cb, cc) >= 0) {
            draw(pr[a], pr[a + 1], pr[a + 2], pr[b], pr[b + 1], pr[b + 2], pr[c], pr[c + 1], pr[c + 2], red, green, blue);
          } else {
            const polygon = [];
            for (const [left, right] of [[a, b], [b, c], [c, a]]) {
              const dl = pr[left + 3], dr = pr[right + 3];
              if (dl >= 0) polygon.push([pr[left], pr[left + 1], pr[left + 2]]);
              if ((dl >= 0) !== (dr >= 0)) {
                const u = dl / (dl - dr);
                polygon.push([0, 1, 2].map(d => pr[left + d] + u * (pr[right + d] - pr[left + d])));
              }
            }
            for (let q = 1; q < polygon.length - 1; q++) draw(...polygon[0], ...polygon[q], ...polygon[q + 1], red, green, blue);
          }
        }
      }
    }
    if (this.showEdges) {
      const [er, eg, eb] = rgbOf(ink.edge);
      for (const item of this.items) {
        if (!item.mesh.visible) continue;
        const pr = item.proj, lines = item.edgeIndices;
        for (let e = 0; e < lines.length; e += 2) {
          const a = lines[e] * 4, b = lines[e + 1] * 4;
          if (pr[a + 3] < 0 && pr[b + 3] < 0) continue;
          const dx = pr[b] - pr[a], dy = pr[b + 1] - pr[a + 1], len = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
          if (!len || len > 4 * (w + h)) continue;
          for (let n = 0; n <= len; n++) {
            const u = n / len, x = Math.floor(pr[a] + dx * u), y = Math.floor(pr[a + 1] + dy * u);
            if (x < 0 || x >= w || y < 0 || y >= h || (pr[a + 3] + (pr[b + 3] - pr[a + 3]) * u) < 0) continue;
            const k = y * w + x, z = pr[a + 2] + (pr[b + 2] - pr[a + 2]) * u;
            if (z > depth[k] + 0.00003) continue;
            pixel[k * 4] = er; pixel[k * 4 + 1] = eg; pixel[k * 4 + 2] = eb; pixel[k * 4 + 3] = 255;
          }
        }
      }
    }
    ctx.clearRect(0, 0, w, h);
    const [gr, gg, gb] = rgbOf(ink.dim);
    ctx.lineWidth = 0.65; ctx.strokeStyle = `rgba(${gr},${gg},${gb},0.18)`; ctx.beginPath();
    for (let q = -380; q <= 380; q += 20) {
      for (const pair of [[[q, -380, -0.6], [q, 380, -0.6]], [[-380, q, -0.6], [380, q, -0.6]]]) {
        const a = this.screen(v3(pair[0])), b = this.screen(v3(pair[1]));
        ctx.moveTo(a[0] * w / this.width, a[1] * h / this.height); ctx.lineTo(b[0] * w / this.width, b[1] * h / this.height);
      }
    }
    ctx.stroke();
    this.scratchContext.putImageData(this.frame, 0, 0);
    ctx.drawImage(this.scratch, 0, 0);
  }
}
