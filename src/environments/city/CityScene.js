import { AdditiveBlending, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3, LatheGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signAtlas, SIGN_WORDS } from '../../core/textures.js';
import { makeRng } from '../../utils/MathUtils.js';
import { plantMaterials, plantModel } from '../jungle/plants.js';
import { Cars, parkedCars } from '../shared/cars.js';
import { LodField } from '../shared/LodField.js';
import { plumes } from '../shared/plumes.js';
import { addRubber, asphalt, barriers, bridges, built, lampPost, roadsideSigns, tunnels } from '../shared/roadwork.js';
import { airUniforms, patch, WORLD_POS } from '../shared/shading.js';
import { signalAt } from './CityLife.js';
import { facadeMaterial } from './facade.js';
import { GLOW, lightMap, streetFloor } from './streets.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), UP = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1);
const box = (w, h, d, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
const tube = (r0, r1, h, x = 0, y = 0, z = 0, n = 12) => new CylinderGeometry(r0, r1, h, n).translate(x, y, z);
const std = (o) => new MeshStandardMaterial(o), lit = (color, k) => std({ color: 0x050506, emissive: color, emissiveIntensity: k });
const SIGN_HUES = [[1, 0.54, 0.24], [0.31, 0.88, 0.92], [1, 0.37, 0.42], [0.56, 0.72, 1], [1, 0.76, 0.36], [0.36, 0.94, 0.75], [0.31, 0.88, 0.92], [1, 0.54, 0.24]];

/** Break one plot into stacked blocks: slabs, towers on podiums, stepped towers, pairs and low rows. */
function massing(b) {
  const pick = (b.seed * 7.31) % 1, part = (x, z, hx, hz, y, h, style = b.style) => ({ x, z, hx, hz, y, h, style, seed: (b.seed * 3.7 + y * 0.013 + x * 0.001) % 1 });
  if (b.h < 24 || pick < 0.22) return [part(b.x, b.z, b.hx, b.hz, 0, b.h)];
  if (pick < 0.5) { const base = 11.98 + (b.seed > 0.5 ? 3.6 : 0); return [part(b.x, b.z, b.hx, b.hz, 0, base, b.style === 2 ? 3 : b.style), part(b.x, b.z, b.hx * 0.74, b.hz * 0.74, base, b.h - base, b.style === 1 ? 0 : b.style)]; }
  if (pick < 0.78) return [[1, 0, 0.45], [0.8, 0.45, 0.32], [0.56, 0.77, 0.23]].map(([k, y, h]) => part(b.x, b.z, b.hx * k, b.hz * k, y * b.h, h * b.h));
  const s = b.seed > 0.5 ? 1 : -1; // two volumes that slide past each other
  return [part(b.x - b.hx * 0.32, b.z - b.hz * 0.2 * s, b.hx * 0.68, b.hz * 0.8, 0, b.h), part(b.x + b.hx * 0.45, b.z + b.hz * 0.12 * s, b.hx * 0.55, b.hz * 0.88, 0, b.h * 0.68, (b.style + 3) % 5)];
}

const ADS = [['SHIFT', 'YOUR SHAPE', '#ff7a1f', '#1a0a04'], ['ORBITAL', 'COFFEE', '#56dfea', '#04161a'], ['NOVA 9', 'TONIGHT', '#ff5f6b', '#1a0508'], ['VOLT CO', 'CHARGE IN 4 MIN', '#ffd25c', '#171004'], ['MERIDIAN', 'SKY LINES', '#8fb8ff', '#050a1a'], ['KINETIC', 'MOVE MORE', '#5df0c0', '#04140e'], ['AXLE BAR', 'OPEN LATE', '#ff9a4a', '#160a03'], ['HELIX', 'NEW CHASSIS', '#e9f1ff', '#0a0d14']];
function adSheet() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.textBaseline = 'middle';
  ADS.forEach(([a, b, hue, back], i) => {
    ctx.save();
    ctx.translate((i % 2) * 512, Math.floor(i / 2) * 256);
    ctx.beginPath(); ctx.rect(0, 0, 512, 256); ctx.clip();
    ctx.fillStyle = back; ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = hue; ctx.fillStyle = hue;
    for (let k = 0; k < 9; k++) { // a different pattern for each advert
      ctx.globalAlpha = 0.14 + k * 0.05; ctx.lineWidth = 3 + (k % 3) * 3; ctx.beginPath();
      if (i % 4 === 0) { ctx.moveTo(300 + k * 26, 0); ctx.lineTo(210 + k * 26, 256); } else if (i % 4 === 1) ctx.arc(420, 128, 16 + k * 17, 0, 7); else if (i % 4 === 2) { ctx.moveTo(0, 200 + k * 9); ctx.bezierCurveTo(150, 90 + k * 14, 330, 280 - k * 12, 512, 60 + k * 17); } else ctx.rect(330 + k * 9, 30 + k * 10, 150 - k * 14, 190 - k * 18);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.font = '700 104px "Saira Condensed", sans-serif'; ctx.fillText(a, 26, 104, 450);
    ctx.fillStyle = '#f4f6f8'; ctx.font = '500 46px "Saira Condensed", sans-serif'; ctx.fillText(b, 30, 186, 450);
    ctx.restore();
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildCity(kit) {
  const { env, scene, quality, sunDir } = kit, { track, look } = env, rng = makeRng(77), S = env.street / 2;
  const parts = env.buildings.flatMap((b) => massing(b).map((p) => ({ ...p, of: b }))), blades = [];
  for (const b of env.buildings) if (b.sign) {
    const k = b.seed > 0.5 ? 1 : -1;
    blades.push({ x: b.x + k * (b.hx + 1.75), y: 6 + b.seed * 6, z: b.z + b.hz * 0.7, h: Math.min(13, b.h * 0.55), tile: Math.floor(b.seed * SIGN_WORDS.length), k, color: SIGN_HUES[Math.floor(b.seed * SIGN_WORDS.length)] });
  }
  const light = lightMap(env, [...env.sideLamps, ...env.lamps.filter((l) => l.y < 2)], blades);
  kit.owned.push(light.value);

  streetFloor(kit, light, env);
  const road = kit.roadSurface(asphalt({
    name: 'city', width: track.width, lanes: 4, centre: true, wet: 1, dust: 0x4a4c50, dusty: 0.12, beads: 0.06,
    extra: [['#include <aomap_fragment>', '@\n { vec4 g = at.y < 3.0 ? texture2D(cityLight, at.xz / 860.0 + 0.5) : vec4(0.0, 0.0, 0.0, 1.0); reflectedLight.indirectDiffuse += (diffuseColor.rgb + 0.01 + 0.05 * roadGloss) * g.rgb * 0.55; }']],
  }));
  patch(road.material, 'city-light', { uniforms: { cityLight: light }, fragmentHead: 'uniform sampler2D cityLight;' });
  addRubber(road.geometry, track);
  road.renderOrder = 4;

  // --- buildings
  const wall = facadeMaterial(kit), unit = box(2, 1, 2, 0, 0.5, 0);
  kit.culled(unit, wall, parts.map((p) => ({ x: p.x, y: p.y, z: p.z, size: [p.hx, p.h, p.hz], color: new Color(p.seed, p.style, p.y < 1 ? 1 : 0) })), { keep: 60 });
  const roofs = parts.map((p) => ({ x: p.x, y: p.y + p.h, z: p.z, size: [p.hx, 1, p.hz] }));
  const trim = built({ color: 0x6a6e76, roughness: 0.8 }, 0, 0.3, { grime: 0.9 }), dark = built({ color: 0x3a3f47, metalness: 0.4, roughness: 0.6 }, 0, 0.3), metal = std({ color: 0x59616b, metalness: 0.6, roughness: 0.45 });
  const frame = (t, h, y) => mergeGeometries([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => box(x ? t : 2 + t, h, z ? t : 2 + t, x, y, z)));
  kit.culled(frame(0.05, 1.1, 0.35), trim, roofs, { to: 420, keep: 60 });
  kit.culled(frame(0.09, 0.35, 0.05), dark, parts.filter((p) => p.y < 1).map((p) => ({ x: p.x, y: 4.72, z: p.z, size: [p.hx, 1, p.hz] })), { to: 260, keep: 40, cast: false });
  roofPlant(kit, parts, { metal, dark, trim }, rng);
  balconies(kit, parts, { trim, metal });
  awnings(kit, parts);

  // Lines of light: corners and crowns of the taller towers
  const tall = parts.filter((p) => p.h > 26 && p.y + p.h > p.of.h - 1), glow = [0x35c8dc, 0xff7a1f, 0xdfe8ff];
  glow.forEach((c, i) => {
    const some = tall.filter((p) => Math.floor(p.seed * 31) % 5 === i);
    kit.culled(frame(0.02, 0.4, 1.0), lit(c, 1.5), some.map((p) => ({ x: p.x, y: p.y + p.h, z: p.z, size: [p.hx, 1, p.hz] })), { cast: false, keep: 40 });
    kit.culled(box(0.16, 1, 0.16, 0, 0.5, 0), lit(c, 1.2), some.flatMap((p) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ({ x: p.x + a * (p.hx + 0.05), y: p.y, z: p.z + b * (p.hz + 0.05), size: [1, p.h, 1] }))), { cast: false, keep: 40 });
  });
  signs(kit, blades, { dark });
  screens(kit, env, { dark });

  // --- street furniture, trees, lamps, signals
  furniture(kit, { metal, dark });
  const mats = plantMaterials(kit.time, sunDir, quality.samples >= 4), trees = env.props.filter((p) => p.kind === 'tree').map((p) => ({ ...p, y: 0.5, scale: 0.46 + p.seed * 0.18, yaw: p.seed * 6 }));
  const wood = new LodField(scene, trees.concat(env.trees.map((t) => ({ ...t, scale: t.scale * 0.9 }))), plantModel('broad').map((g, i) => ({ to: [40, 100, 420][i], parts: [{ geometry: g.wood, material: mats.wood, depth: mats.woodDepth, cast: i < 2 }, { geometry: g.leaves, material: mats.leaf, depth: mats.depth, cast: i < 2 }] })));
  kit.updaters.push((dt, t, at, camera) => wood.update(camera));
  kit.owned.push(mats.depth, mats.woodDepth);
  kit.lamps(env.lamps, 0xffc98a);
  const { post, head } = lampPost();
  kit.culled(post, metal, env.sideLamps, { to: 330, cast: false });
  kit.culled(head, lit(0xffc98a, 2), env.sideLamps, { to: 700, cast: false });
  signals(kit, { dark, S });

  // --- people and cars
  kit.cityCars = new Cars(kit, env.life.cars, { light: true });
  parkedCars(kit, env.parked);
  people(kit);
  skyTraffic(kit);
  skyline(kit, wall, rng);
  const vents = [[-2.2, -210], [4, -70], [-137, 100], [143, -140], [-206, -150], [60, 214]].map(([x, z]) => ({ x, y: 0.1, z, size: 2.4, rise: 7, drift: 3, rate: 0.28, power: 1 }));
  plumes(kit, vents, { color: 0x8c93a4, puffs: 10, opacity: 0.22 });
  kit.updaters.push(() => kit.cityCars.update());

  barriers(kit, { neon: 0x35c8dc });
  bridges(kit, { color: 0x59616d, accent: 0x35c8dc });
  tunnels(kit, { lining: 0x9aa2ad, lamp: 0xe8f0ff, rim: 0x35c8dc, material: built({ color: 0x4e545e, side: DoubleSide }, 0, 0.12, { grime: 0.9 }) });
  roadsideSigns(kit, { boards: 5, glow: 1 });
  kit.gantry('NEXUS CITY');
  kit.air = airUniforms({ color: look.fog.color, sun: 0x9fb4e8, sunDir, density: 0.0014, mist: 0.0022, height: 30, clear: 25 });
}

/** Lift houses, fans, ducts, water tanks, masts and warning lights. */
function roofPlant(kit, parts, { metal, dark, trim }, rng) {
  const top = parts.filter((p) => p.y + p.h > p.of.h * 0.66), units = [], huts = [], tanks = [], masts = [];
  for (const p of top) {
    const y = p.y + p.h, spot = (k) => ({ x: p.x + rng.range(-k, k) * p.hx, y, z: p.z + rng.range(-k, k) * p.hz, yaw: Math.floor(rng() * 4) * (Math.PI / 2), scale: rng.range(0.85, 1.3) });
    huts.push({ x: p.x + p.hx * 0.25, y, z: p.z - p.hz * 0.2, yaw: 0, size: [Math.min(3.4, p.hx * 0.4), 3 + p.seed * 2, Math.min(3, p.hz * 0.35)] });
    for (let i = 0; i < 2 + p.hx * p.hz * 0.02; i++) units.push(spot(0.72));
    if (p.style === 1 || p.seed > 0.72) tanks.push(spot(0.5));
    if (p.h + p.y > 58) masts.push({ x: p.x - p.hx * 0.3, y, z: p.z, scale: rng.range(0.8, 1.5) });
  }
  kit.culled(box(2, 1, 2, 0, 0.5, 0), trim, huts, { to: 500 });
  kit.culled(mergeGeometries([box(2.4, 1.3, 1.7, 0, 0.95, 0), box(2.5, 0.1, 1.8, 0, 1.62, 0), tube(0.55, 0.55, 0.25, -0.55, 1.75, 0), tube(0.55, 0.55, 0.25, 0.6, 1.75, 0), box(0.12, 0.5, 1.5, -1, 0.2, 0), box(0.12, 0.5, 1.5, 1, 0.2, 0), box(3.4, 0.45, 0.45, 2.6, 0.7, 0)]), metal, units, { to: 260, cast: false });
  const legs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => box(0.16, 2.8, 0.16, a, 1.4, b));
  kit.culled(mergeGeometries([tube(1.7, 1.7, 3, 0, 4.2, 0, 16), new CylinderGeometry(0.1, 1.85, 1.1, 16).translate(0, 6.2, 0), ...legs, ...[3.2, 4.2, 5.2].map((y) => tube(1.75, 1.75, 0.08, 0, y, 0, 16))]), built({ color: 0x6b4a34 }, 0, 0.6, { grime: 1 }), tanks, { to: 420 });
  kit.culled(mergeGeometries([tube(0.06, 0.22, 14, 0, 7, 0, 6), box(1.8, 0.06, 0.06, 0, 9, 0), box(1.2, 0.06, 0.06, 0, 10.6, 0), new SphereGeometry(0.7, 10, 6, 0, 6.3, 0, 1.4).rotateX(1.1).translate(0.4, 4, 0.3)]), dark, masts, { to: 700, cast: false });
  const beacon = lit(0xff2a1a, 2);
  kit.culled(box(0.4, 0.4, 0.4, 0, 14.2, 0), beacon, masts, { cast: false });
  kit.updaters.push((dt, t) => { beacon.emissiveIntensity = Math.sin(t * 2) > 0.3 ? 2.4 : 0.1; });
}
function balconies(kit, parts, { trim, metal }) {
  const list = [];
  for (const p of parts) {
    if (p.style > 1 || p.h > 60 || (p.seed * 11) % 1 < 0.35) continue;
    const bay = p.style ? 2.6 : 3, ground = p.y < 1 ? 4.8 : 0;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const W = nx ? p.hz : p.hx, n = Math.max(1, Math.floor((W * 2 - 1) / bay)), w = (W * 2 - 1) / n, every = 2 + Math.floor((p.seed * 53) % 2);
      for (let c = 0; c < n; c++) if (c % every === 1) for (let y = ground; y < p.h - 3; y += 3.6) list.push({ x: p.x + nx * p.hx + nz * (-W + 0.5 + (c + 0.5) * w), y: p.y + y + 0.78, z: p.z + nz * p.hz - nx * (-W + 0.5 + (c + 0.5) * w), yaw: Math.atan2(nx, nz) });
    }
  }
  const rail = [box(2.3, 0.06, 0.06, 0, 1.02, 1.18), ...[1, -1].map((k) => box(0.06, 0.06, 1.2, k * 1.13, 1.02, 0.6)), ...Array.from({ length: 12 }, (_, i) => box(0.03, 0.96, 0.03, -1.12 + i * 0.2035, 0.55, 1.18)), ...[1, -1].flatMap((k) => [0.25, 0.6, 0.95].map((z) => box(0.03, 0.96, 0.03, k * 1.13, 0.55, z)))];
  for (const [g, m, to] of [[box(2.4, 0.16, 1.25, 0, 0, 0.62), trim, 210], [mergeGeometries(rail), metal, 85]]) kit.culled(g, m, list, { to, cast: false, keep: 30 });
}
/** Canopies over some of the shop fronts, lined up with the bays the wall shader draws. */
function awnings(kit, parts) {
  const list = [], hues = [0x9a2f22, 0x1f5a55, 0xb98a35, 0x2a3f63].map((c) => new Color(c));
  for (const p of parts) if (p.y < 1) for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const W = nx ? p.hz : p.hx, n = Math.max(1, Math.floor((W * 2) / 6 + 0.5)), w = (W * 2) / n;
    for (let c = 0; c < n; c++) {
      const roll = (p.seed * 97 + c * 0.37 + nx * 0.21 + nz * 0.43 + 9) % 1;
      if (roll < 0.4) list.push({ x: p.x + nx * p.hx + nz * (-W + (c + 0.5) * w), y: 3.45, z: p.z + nz * p.hz - nx * (-W + (c + 0.5) * w), yaw: Math.atan2(nx, nz), size: [(w - 0.9) / 2, 1, 1], color: hues[Math.floor(roll * 40) % 4] });
    }
  }
  kit.culled(mergeGeometries([new BoxGeometry(2, 0.05, 1.5).rotateX(0.3).translate(0, -0.2, 0.75), box(2, 0.22, 0.04, 0, -0.52, 1.46)]), std({ roughness: 0.85, side: DoubleSide }), list, { to: 190, cast: false, keep: 30 });
}
function signs(kit, blades, { dark }) {
  const pos = [], uv = [], nor = [];
  for (const b of blades) for (const face of [1, -1]) {
    const u0 = b.tile / 8, u1 = (b.tile + 1) / 8, z = b.z + face * 0.17, P = [[-1.35, 0], [1.35, 0], [1.35, 1], [-1.35, 1]].map(([x, y]) => [b.x + x * face, b.y + y * b.h, z]), T = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...P[i]); uv.push(...T[i]); nor.push(0, 0, face); }
  }
  const g = new PlaneGeometry().toNonIndexed();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  kit.add(g, std({ color: 0x050607, emissive: 0xffffff, emissiveMap: signAtlas(), emissiveIntensity: 1.25 }));
  kit.instanced(box(1, 1, 1, 0, 0.5, 0), dark, blades, (b) => m4.makeScale(2.9, b.h + 0.3, 0.3).setPosition(b.x, b.y - 0.15, b.z), { cast: false });
  kit.instanced(box(1, 0.14, 0.14), dark, blades.flatMap((b) => [0.15, 0.85].map((k) => ({ ...b, y: b.y + b.h * k }))), (b) => m4.makeScale(1.9, 1, 1).setPosition(b.x - b.k * 0.9, b.y, b.z), { cast: false });
}
/** Large animated adverts on walls that face the circuit. */
function screens(kit, env, { dark }) {
  const { track } = env, list = [], sheet = adSheet();
  kit.owned.push(sheet);
  for (const b of env.buildings) {
    if (b.h < 26 || list.length >= 14) continue;
    let best = null;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const near = track.nearXZ(b.x + nx * (b.hx + 8), b.z + nz * (b.hz + 8), 13); if (near && (!best || near.dist < best.d)) best = { nx, nz, d: near.dist }; }
    if (!best || (b.seed * 19) % 1 < 0.35 || list.some((o) => Math.hypot(o.x - b.x, o.z - b.z) < 48)) continue;
    const w = Math.min((best.nx ? b.hz : b.hx) * 1.5, 17);
    list.push({ x: b.x + best.nx * (b.hx + 0.35), y: 13 + b.seed * 5, z: b.z + best.nz * (b.hz + 0.35), yaw: Math.atan2(best.nx, best.nz), w, seed: b.seed });
  }
  const g = new PlaneGeometry(1, 0.5), at = (lift) => (o) => m4.compose(v.set(o.x + Math.sin(o.yaw) * lift, o.y, o.z + Math.cos(o.yaw) * lift), q.setFromAxisAngle(UP, o.yaw), new Vector3(o.w, o.w, 1));
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from(list, (o) => o.seed * 40), 1));
  kit.instanced(g, new ShaderMaterial({
    uniforms: { sheet: { value: sheet }, time: kit.time },
    vertexShader: 'attribute float seed; varying vec2 u; varying float s, far; void main(){ u = uv; s = seed; vec4 p = viewMatrix * instanceMatrix * vec4(position, 1.0); far = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform sampler2D sheet; uniform float time; varying vec2 u; varying float s, far;
      vec3 ad(float n, vec2 p){ n = mod(n, 8.0); return texture2D(sheet, vec2((mod(n, 2.0) + p.x) * 0.5, 1.0 - (floor(n * 0.5) + 1.0 - p.y) * 0.25)).rgb; }
      void main(){ float t = time / 7.0 + s, k = smoothstep(0.9, 1.0, fract(t)), n = floor(t); float cut = step(1.0 - u.x + 0.12 * sin(u.y * 9.0), k * 1.3);
        vec3 c = mix(ad(n + floor(s), u + vec2(0.012 * sin(time * 0.7), 0.0)), ad(n + 1.0 + floor(s), u), cut); vec2 cell = abs(fract(u * vec2(180.0, 90.0)) - 0.5);
        c *= mix(1.0, 1.25 - smoothstep(0.2, 0.5, max(cell.x, cell.y)) * 0.9, smoothstep(45.0, 12.0, far)); c += 0.012; gl_FragColor = vec4(c * 1.25, 1.0); }`,
  }), list, at(0.32), { cast: false });
  kit.instanced(box(1.04, 0.54, 0.5), dark, list, at(0), { cast: false });
}

function furniture(kit, { metal, dark }) {
  const slat = (y, z) => box(1.7, 0.05, 0.11, 0, y, z), soil = std({ color: 0x1c140e, roughness: 1 }), wood = built({ color: 0x7a5638 }, 0, 0.8), stone = built({ color: 0x85827c }, 0, 0.5), red = std({ color: 0xa3241a, roughness: 0.5 }), glass = std({ color: 0x9fb4c0, roughness: 0.06, transparent: true, opacity: 0.22, side: DoubleSide });
  const MODELS = {
    tree: [[frameBox(1.2, 0.5, 0.12), stone], [box(1, 0.1, 1, 0, 0.42, 0), soil]],
    bin: [[mergeGeometries([tube(0.3, 0.26, 0.85, 0, 0.45, 0), tube(0.33, 0.33, 0.06, 0, 0.9, 0), new TorusGeometry(0.2, 0.05, 6, 12).rotateX(Math.PI / 2).translate(0, 0.96, 0)]), dark]],
    bench: [[mergeGeometries([slat(0.45, -0.18), slat(0.45, -0.04), slat(0.45, 0.1), slat(0.68, -0.28), slat(0.84, -0.32)]), wood], [mergeGeometries([-0.7, 0.7].flatMap((x) => [box(0.06, 0.45, 0.4, x, 0.22, -0.04), box(0.06, 0.5, 0.05, x, 0.68, -0.32)])), dark]],
    kiosk: [[mergeGeometries([box(1.1, 2.5, 0.9, 0, 1.25, 0), box(1.3, 0.12, 1.1, 0, 2.55, 0)]), dark], [mergeGeometries([box(0.9, 1.5, 0.02, 0, 1.5, 0.46), box(0.9, 1.5, 0.02, 0, 1.5, -0.46)]), lit(0x4fb6cc, 0.3)]],
    shelter: [[mergeGeometries([box(4, 0.12, 1.6, 0, 2.55, 0), ...[-1.9, 1.9].map((x) => box(0.1, 2.5, 0.1, x, 1.25, -0.65)), box(2.6, 0.08, 0.4, 0, 0.5, -0.45), box(3.9, 0.08, 0.06, 0, 0.3, -0.66)]), metal], [mergeGeometries([box(3.8, 2.1, 0.03, 0, 1.4, -0.66), box(0.03, 2.1, 1.1, -1.92, 1.4, -0.1)]), glass], [mergeGeometries([box(0.05, 1.8, 1, 1.92, 1.35, -0.1), box(3.4, 0.03, 0.1, 0, 2.47, 0.2)]), lit(0xffd9a8, 0.45)]],
    bollards: [[mergeGeometries([-1.1, 0, 1.1].flatMap((x) => [tube(0.09, 0.1, 0.9, x, 0.45, 0, 10)])), dark], [mergeGeometries([-1.1, 0, 1.1].map((x) => tube(0.095, 0.095, 0.08, x, 0.78, 0, 10))), lit(0xffb066, 0.9)]],
    hydrant: [[mergeGeometries([tube(0.13, 0.16, 0.6, 0, 0.3, 0), new SphereGeometry(0.15, 10, 6).translate(0, 0.62, 0), tube(0.07, 0.07, 0.44).rotateZ(Math.PI / 2).translate(0, 0.42, 0)]), red]],
  };
  for (const [kind, parts] of Object.entries(MODELS)) for (const [g, m] of parts) kit.culled(g, m, kit.env.props.filter((p) => p.kind === kind).map((p) => ({ ...p, y: 0.05 })), { to: 150, keep: 25, cast: kind === 'shelter' || kind === 'kiosk' });
}
const frameBox = (w, h, t) => mergeGeometries([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => box(x ? t : w, h, z ? t : w, (x * (w - t)) / 2, h / 2, (z * (w - t)) / 2)));

/** Mast-arm traffic lights that follow the same clock as the cars. */
function signals(kit, { dark, S }) {
  const { env } = kit, list = [], heads = [];
  for (let c = -env.grid; c <= env.grid; c++) for (let r = -env.grid; r <= env.grid; r++) for (const dir of [0, 1, 2, 3]) {
    const yaw = (dir * Math.PI) / 2, fx = Math.sin(yaw), fz = Math.cos(yaw), x = c * env.pitch - fx * (S + 0.8) + fz * -(S + 0.8), z = r * env.pitch - fz * (S + 0.8) - fx * -(S + 0.8);
    const near = env.track.nearXZ(x, z, 16);
    if (near && near.dist < env.track.half + 3.4) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) > env.grid * env.pitch + S) continue;
    list.push({ x, y: 0, z, yaw });
    heads.push({ c, r, alongX: dir % 2 === 1, x: x + fz * 5.2, z: z - fx * 5.2, fx, fz, yaw });
  }
  const rail = near5();
  kit.culled(rail, dark, list, { to: 240, cast: false });
  const bulbs = new InstancedMesh(new SphereGeometry(0.13, 10, 6), std({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 2 }), heads.length * 3), on = { red: new Color(1, 0.05, 0.03), amber: new Color(1, 0.45, 0.02), green: new Color(0.03, 1, 0.42) }, off = new Color(0.01, 0.01, 0.01);
  patch(bulbs.material, 'bulb', { fragment: [['#include <emissivemap_fragment>', '@\n totalEmissiveRadiance *= vColor.rgb;']] });
  heads.forEach((h, i) => [0.36, 0, -0.36].forEach((y, k) => bulbs.setMatrixAt(i * 3 + k, m4.makeTranslation(h.x - h.fx * 0.2, 5.7 + y, h.z - h.fz * 0.2))));
  const was = [];
  const show = () => heads.forEach((h, i) => { const now = signalAt(env.life.time, h.c, h.r, h.alongX); if (was[i] === now) return; was[i] = now; ['red', 'amber', 'green'].forEach((name, k) => bulbs.setColorAt(i * 3 + k, now === name ? on[name] : off)); bulbs.instanceColor.needsUpdate = true; });
  show();
  bulbs.frustumCulled = false;
  kit.scene.add(bulbs);
  kit.updaters.push(show);
}
const near5 = () => mergeGeometries([tube(0.1, 0.14, 6.3, 0, 3.15, 0, 8), tube(0.06, 0.08, 5.6).rotateZ(Math.PI / 2).translate(2.7, 6.2, 0), box(0.4, 1.2, 0.3, 5.2, 5.7, 0), box(0.62, 1.4, 0.04, 5.2, 5.7, 0.14), box(0.3, 0.55, 0.25, 0.2, 2.6, 0)]);

/** Walking figures: one mesh, legs and arms swung by the shader. */
function people(kit) {
  const list = kit.env.life.people, g = [], limb = [], cloth = [], tone = [];
  const add = (geometry, [swing, pivot], dress, color) => { const n = geometry.attributes.position.count, c = new Color(color); g.push(geometry); for (let i = 0; i < n; i++) { limb.push(swing, pivot); cloth.push(dress); tone.push(c.r, c.g, c.b); } };
  const part = (r0, r1, h, x, y, z = 0, sz = 1) => new CylinderGeometry(r0, r1, h, 8, 1).scale(1, 1, sz).translate(x, y, z);
  add(new SphereGeometry(0.115, 10, 8).scale(0.92, 1.15, 1).translate(0, 1.62, 0), [0, 0], 0, 0xb98a6a);
  add(new SphereGeometry(0.124, 10, 6, 0, 6.3, 0, 1.75).translate(0, 1.645, -0.015), [0, 0], 0, 0x1a1310);
  add(part(0.21, 0.165, 0.56, 0, 1.2, 0, 0.62), [0, 0], 1, 0xffffff);
  add(part(0.165, 0.18, 0.16, 0, 0.88, 0, 0.68), [0, 0], 0, 0x20242c);
  for (const k of [1, -1]) {
    add(part(0.085, 0.06, 0.84, k * 0.09, 0.46), [k, 0.88], 0, 0x20242c);
    add(new BoxGeometry(0.1, 0.08, 0.26).translate(k * 0.09, 0.04, 0.05), [k, 0.88], 0, 0x0e0e10);
    add(part(0.055, 0.045, 0.56, k * 0.25, 1.16), [-k * 0.8, 1.42], 1, 0xffffff);
    add(new SphereGeometry(0.05, 6, 5).translate(k * 0.25, 0.86, 0), [-k * 0.8, 1.42], 0, 0xb98a6a);
  }
  const body = mergeGeometries(g);
  body.setAttribute('limb', new Float32BufferAttribute(limb, 2));
  body.setAttribute('cloth', new Float32BufferAttribute(cloth, 1));
  body.setAttribute('tone', new Float32BufferAttribute(tone, 3));
  const m = patch(std({ roughness: 0.9 }), 'walker', {
    uniforms: { walkTime: kit.time }, vertexHead: 'uniform float walkTime; attribute vec2 limb; attribute float cloth; attribute vec3 tone;\n',
    vertex: [['#include <color_vertex>', 'vColor = vec4(mix(tone, tone * instanceColor, cloth), 1.0);'],
      ['#include <begin_vertex>', '@\n { float ph = walkTime * 7.2 + float(gl_InstanceID) * 1.7, a = sin(ph) * 0.55 * limb.x; float y = transformed.y - limb.y; if (limb.x != 0.0) { transformed.y = limb.y + y * cos(a) - transformed.z * sin(a); transformed.z = transformed.z * cos(a) + y * sin(a); } transformed.y += abs(cos(ph)) * 0.025; }']],
  });
  const mesh = new InstancedMesh(body, m, list.length), hues = [0x8f3b2c, 0x2f5a70, 0xb79a5c, 0x4d5a44, 0xd0ccc2, 0x3a3440, 0x7b7f86, 0xa85f2f].map((c) => new Color(c));
  list.forEach((p, i) => mesh.setColorAt(i, hues[Math.floor(p.seed * 97) % hues.length]));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  kit.scene.add(mesh);
  kit.updaters.push((dt, t, cam) => {
    let n = 0;
    for (const p of list) {
      if ((p.position.x - cam.x) ** 2 + (p.position.z - cam.z) ** 2 > 19600) continue;
      mesh.setColorAt(n, hues[Math.floor(p.seed * 97) % hues.length]);
      mesh.setMatrixAt(n++, m4.compose(v.copy(p.position), q.setFromAxisAngle(UP, p.yaw), new Vector3(1, 1 - p.dodge * 0.12, 1).multiplyScalar(0.95 + p.seed * 0.12)));
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  });
}
/** Streams of aircraft lights between the towers. */
function skyTraffic(kit) {
  const n = 170, rng = makeRng(6), g = new PlaneGeometry(1, 1), form = new Float32Array(n * 4);
  const mesh = new InstancedMesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { time: kit.time },
    vertexShader: `attribute vec4 form; uniform float time; varying vec2 u; varying float w, a; void main(){ float dir = mod(form.x, 2.0) * 2.0 - 1.0, s = mod(form.y * 1400.0 + time * (26.0 + form.z * 10.0) * dir, 1400.0) - 700.0; bool ns = form.x > 1.5;
      vec3 p = vec3(ns ? (form.x - 2.5) * 210.0 + 35.0 : s, form.w + form.z * 5.0, ns ? s : (form.x - 0.5) * 280.0 - 35.0); vec4 c = viewMatrix * vec4(p, 1.0); u = uv * 2.0 - 1.0; w = (ns ? viewMatrix[2].z : viewMatrix[0].z) * dir; a = smoothstep(700.0, 560.0, abs(s)); c.xy += position.xy * (1.6 - 0.0004 * c.z); gl_Position = projectionMatrix * c; }`,
    fragmentShader: 'varying vec2 u; varying float w, a; void main(){ float d = max(0.0, 1.0 - length(u)); gl_FragColor = vec4(mix(vec3(1.0, 0.16, 0.08), vec3(0.85, 0.93, 1.0), step(0.0, w)) * d * d * d * 2.2 * a, 1.0); }',
  }), n);
  for (let i = 0; i < n; i++) { form.set([i % 4, rng(), rng(), [44, 58, 72, 92][i % 4]], i * 4); mesh.setMatrixAt(i, m4.identity()); }
  g.setAttribute('form', new InstancedBufferAttribute(form, 4));
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  mesh.layers.set(1);
  kit.scene.add(mesh);
}
/** Districts beyond the playable blocks, thinning out with a cluster of giants on one side. */
function skyline(kit, wall, rng) {
  const list = [], lines = [];
  for (let i = 0; i < 260; i++) {
    const a = rng() * Math.PI * 2, r = 405 + rng() ** 1.4 * 640, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) < 385) continue;
    const down = Math.max(0, Math.cos(a - 0.9)) ** 5, h = rng.range(14, 46) + rng() ** 2 * 70 + down * rng.range(30, 170), w = rng.range(9, 17) + down * 5;
    list.push({ x, z, y: 0, size: [w, h, rng.range(9, 17) + down * 5], color: new Color(rng(), down > 0.4 ? (rng() < 0.6 ? 2 : 4) : rng.int(0, 4), 0) });
    if (h > 110 || rng() < 0.07) { list.push({ x, z, y: h, size: [w * 0.62, h * 0.3, w * 0.62], color: new Color(rng(), 2, 0) }); lines.push({ x, z, y: h, w }); }
  }
  kit.culled(box(2, 1, 2, 0, 0.5, 0), wall, list, { cast: false, to: 2000, keep: 60 }).renderOrder = 3;
  kit.culled(mergeGeometries([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => box(x ? 0.04 : 2, 1, z ? 0.04 : 2, x, 0, z))), lit(0x35c8dc, 1.6), lines.map((o) => ({ x: o.x, y: o.y, z: o.z, size: [o.w, 1, o.w] })), { cast: false, to: 2000 });
  // Three landmark spires: tapering glass with a lit spine and a ring
  const spires = [[430, 470, 330], [560, 380, 270], [380, 610, 250]].map(([x, z, h]) => ({ x, z, h }));
  const at = (o) => m4.makeScale(1, o.h, 1).setPosition(o.x, 0, o.z);
  const faceted = new LatheGeometry([[26, 0], [24, 0.1], [17, 0.45], [14, 0.72], [6, 0.94], [0.6, 1], [0.1, 1.12]].map((p) => new Vector2(...p)), 6).toNonIndexed();
  faceted.computeVertexNormals();
  kit.instanced(faceted, built({ color: 0x2a333f, metalness: 0.7, roughness: 0.3 }, 0, 0.05), spires, at, { cast: false });
  kit.instanced(mergeGeometries([0, 1, 2, 3, 4, 5].flatMap((i) => [[26, 0, 24, 0.1], [24, 0.1, 17, 0.45], [17, 0.45, 14, 0.72], [14, 0.72, 6, 0.94]].map(([r0, y0, r1, y1]) => new PlaneGeometry(0.9, 1, 1, 1).translate(0, 0.5, 0).applyMatrix4(new Matrix4().set(1, 0, 0, 0, 0, y1 - y0, 0, y0, 0, r1 - r0, 1, r0 + 0.2, 0, 0, 0, 1)).rotateY((i / 6) * Math.PI * 2)))), std({ color: 0x050506, emissive: 0x6fd9ea, emissiveIntensity: 1.3, side: DoubleSide }), spires, at, { cast: false });
  kit.instanced(new TorusGeometry(24, 1.1, 8, 40).rotateX(Math.PI / 2), lit(0xff8a3c, 1.5), spires, (o) => m4.makeTranslation(o.x, o.h * 0.7, o.z), { cast: false });
}
