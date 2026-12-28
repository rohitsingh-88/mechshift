import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, LatheGeometry, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion, TorusGeometry, Vector2, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../utils/MathUtils.js';
import { LodField } from './shared/LodField.js';
import { plumes } from './shared/plumes.js';
import { addRubber, asphalt, barriers, bridges, brokenEdges, built, buildingSurfaces, NOISE, roadsideSigns, tunnels } from './shared/roadwork.js';
import { airUniforms, patch, RELIEF, WORLD_POS } from './shared/shading.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), s3 = new Vector3(), UP = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1);
const box = (w, h, d, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
const tube = (r0, r1, h, x = 0, y = 0, z = 0, n = 18, open = false) => new CylinderGeometry(r0, r1, h, n, 1, open).translate(x, y, z);
const beam = (a, b, r, n = 6) => {
  const p = new Vector3(...a), d = new Vector3(...b).sub(p), l = d.length();
  return new CylinderGeometry(r, r, l, n).applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.clone().normalize())).translate(p.x + d.x / 2, p.y + d.y / 2, p.z + d.z / 2);
};
const lit = (color, k) => new MeshStandardMaterial({ color: 0x060504, emissive: color, emissiveIntensity: k });
const FACE = `vec3 at = ${WORLD_POS}, faceN = abs(normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz)); float dist = length(vViewPosition);
  bool top = faceN.y > 0.6; vec2 f = top ? at.xz : vec2(faceN.x > faceN.z ? at.z : at.x, at.y);`;
const HASH = 'float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }';

/** Corrugated cladding with lit window bands, roller doors, a concrete plinth and rust running down it. */
const cladding = () => patch(new MeshStandardMaterial({ roughness: 0.8, metalness: 0.25 }), 'cladding', {
  uniforms: { builtTex: buildingSurfaces() }, fragmentHead: `${NOISE}${RELIEF}${HASH}`,
  fragment: [['#include <map_fragment>', `${FACE}
    vec3 lamp = vec3(0.0); vec4 grain = texture(builtTex, vec3(f * 0.31, 0.0)); float panel = hash2(floor(f / vec2(3.0, 7.0)) + floor(at.xz / 34.0));
    float ribs = 0.5 + 0.5 * sin(f.x * 21.0), near = smoothstep(70.0, 18.0, dist), h = ribs * near; float rough = 0.72, metal = 0.25;
    vec3 col = diffuseColor.rgb * (0.78 + panel * 0.34) * (0.8 + grain.r * 0.75) * (1.0 - 0.16 * near * (1.0 - ribs));
    float run = builtNoise(vec2(f.x * 0.16, f.y * 0.014)), rust = smoothstep(0.6, 0.85, run * 0.75 + builtNoise(f * 0.05) * 0.4);
    if (top) { col = vec3(0.09, 0.085, 0.08) * (0.6 + grain.r); h = grain.a * 0.3; metal = 0.0; }
    else {
      col = mix(col, vec3(0.17, 0.066, 0.025) * (0.6 + grain.r * 1.6), rust * 0.8); rough = mix(rough, 0.95, rust);
      float floorId = floor((f.y + 1.6) / 8.0), y = mod(f.y + 1.6, 8.0); vec2 pane = vec2(fract(f.x / 1.5), fract((y - 5.4) / 1.05));
      float band = step(5.4, y) * step(y, 7.5) * step(0.32, hash2(vec2(floor(f.x / 12.0), floorId + 3.0)));
      float bar = max(step(0.93, pane.x) + step(pane.x, 0.07), step(0.93, pane.y) + step(pane.y, 0.07));
      float on = step(0.45, hash2(vec2(floor(f.x / 6.0), floorId))), broken = step(0.9, hash2(floor(vec2(f.x / 1.5, f.y / 1.05))));
      vec3 warm = mix(vec3(1.0, 0.50, 0.18), vec3(1.0, 0.78, 0.45), hash2(vec2(floorId, floor(f.x / 6.0)))) * (0.35 + 0.65 * builtNoise(f * vec2(0.05, 0.09)));
      col = mix(col, bar > 0.5 ? vec3(0.03) : vec3(0.02, 0.026, 0.03), band); lamp = warm * band * on * (1.0 - min(bar, 1.0)) * (1.0 - broken * 0.85) * 1.15;
      rough = mix(rough, bar > 0.5 ? 0.6 : 0.16, band); h = mix(h, bar * 0.8, band);
      float bay = abs(mod(f.x, 18.0) - 9.0), door = step(bay, 2.9) * step(f.y, 5.3) * step(0.5, hash2(vec2(floor(f.x / 18.0), 7.0) + floor(at.zx / 40.0)));
      float slat = 0.5 + 0.5 * sin(f.y * 32.0), edge = step(2.6, bay) + step(5.0, f.y);
      vec3 hazard = mix(vec3(0.62, 0.36, 0.02), vec3(0.015), step(0.5, fract((f.x + f.y) * 1.1)));
      col = mix(col, edge > 0.5 ? hazard : vec3(0.13, 0.15, 0.16) * (0.7 + 0.35 * slat), door); h = mix(h, slat * near, door);
      float plinth = step(f.y, 1.15) * (1.0 - door); col = mix(col, vec3(0.24) * (0.5 + grain.r * 1.4), plinth); h = mix(h, grain.a * 0.6, plinth); rough = mix(rough, 0.95, plinth);
      col *= 0.45 + 0.55 * smoothstep(-0.4, 3.0, f.y);
    }
    diffuseColor.rgb = col;`],
  ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough + grain.a * 0.12 - 0.06, 0.05, 1.0);'],
  ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.045 * near);'],
  ['#include <emissivemap_fragment>', '@\n totalEmissiveRadiance += lamp;']],
});

/** Shipping container paint: corrugated sides, corner castings, door bars and scrapes. */
const containerPaint = () => patch(new MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), 'container', {
  uniforms: { builtTex: buildingSurfaces() }, vertexHead: 'varying vec3 vLocal;\n', vertex: [['#include <begin_vertex>', '@\n vLocal = position;']],
  fragmentHead: `varying vec3 vLocal;${NOISE}${RELIEF}`,
  fragment: [['#include <color_fragment>', `@
    ${FACE} vec4 grain = texture(builtTex, vec3(f * 0.4, 0.0)); vec3 l = vLocal; float near = smoothstep(80.0, 20.0, dist), end = step(6.05, abs(l.x));
    float across = end > 0.5 ? l.z : l.x, ribs = smoothstep(0.2, 0.45, abs(fract(across * 3.4) - 0.5)); if (top) ribs = smoothstep(0.2, 0.45, abs(fract(l.x * 2.2) - 0.5));
    float frame = max(step(end > 0.5 ? 1.08 : 5.92, abs(across)), step(1.16, abs(l.y - 1.3))) * (top ? 0.0 : 1.0), h = mix(ribs, 1.2, frame) * near;
    float rust = smoothstep(0.55, 0.82, builtNoise(vec2(f.x * 0.21, f.y * 0.03)) * 0.7 + builtNoise(f * 0.09) * 0.45);
    diffuseColor.rgb *= (0.55 + grain.r * 1.7) * (1.0 - 0.28 * near * (1.0 - ribs) * (1.0 - frame)) * (0.8 + frame * 0.1);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.06, 0.024), rust * 0.6);
    float rod = end * step(abs(abs(l.z) - 0.42), 0.035) * (1.0 - frame); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42), rod * 0.8);`],
  ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.05 * near);']],
});

/** Yard slabs: joints, tyre arcs, oil, painted bays, sunken rails and standing water. */
const yard = () => patch(new MeshStandardMaterial({ roughness: 1 }), 'yard', {
  uniforms: { builtTex: buildingSurfaces() }, fragmentHead: `${NOISE}${RELIEF}${HASH}`,
  fragment: [['#include <map_fragment>', `
    vec3 at = ${WORLD_POS}; float dist = length(vViewPosition); vec4 a = texture(builtTex, vec3(at.xz * 0.21, 0.0)), b = texture(builtTex, vec3(at.zx * 0.037, 3.0));
    vec2 slab = at.xz / 6.8, id = floor(slab), e = abs(fract(slab) - 0.5); float px = max(fwidth(slab.x) + fwidth(slab.y), 0.003);
    float joint = smoothstep(0.494 - px, 0.499, max(e.x, e.y)) * smoothstep(120.0, 40.0, dist), tone = hash2(id), broad = builtNoise(at.xz * 0.013), mid = builtNoise(at.zx * 0.045);
    vec3 col = mix(vec3(0.15, 0.145, 0.138), vec3(0.24, 0.232, 0.215), tone * 0.5 + broad * 0.5) * (0.5 + a.r * 1.9); float h = a.a * 0.5, rough = 1.0;
    float gravel = smoothstep(0.56, 0.68, broad * 0.7 + mid * 0.4); vec4 g = texture(builtTex, vec3(at.xz * 0.24, 5.0)); col = mix(col, g.rgb * vec3(1.05, 1.0, 0.95), gravel); h = mix(h, g.a, gravel);
    col *= 1.0 - joint * 0.6 * (1.0 - gravel);
    float oil = smoothstep(0.62, 0.8, builtNoise(at.xz * 0.09) * 0.7 + mid * 0.4); col *= 1.0 - oil * 0.6; rough = mix(rough, 0.75, oil);
    float bay = step(0.72, hash2(floor(at.xz / 34.0))) * smoothstep(0.02, 0.0, abs(fract(at.x / 3.4) - 0.5) - 0.02) * step(0.45, fract(at.z / 13.6)); float wear = smoothstep(0.3, 0.6, a.a * 0.5 + mid * 0.6);
    col = mix(col, vec3(0.46, 0.33, 0.06), bay * wear * 0.8 * (1.0 - gravel));
    float lane = mod(at.x + 17.0, 136.0) - 68.0, rail = smoothstep(0.09, 0.05, abs(abs(lane) - 0.75)), bed = smoothstep(1.5, 1.3, abs(lane)), tie = step(fract(at.z / 0.72), 0.4) * bed;
    col = mix(col, vec3(0.055, 0.042, 0.035) * (0.7 + tie), bed * 0.75); col = mix(col, vec3(0.42, 0.38, 0.34), rail); rough = mix(rough, 0.3, rail);
    float low = broad * 0.5 + mid * 0.5 + a.a * 0.08 - joint * 0.05, pool = smoothstep(0.40, 0.35, low), damp = smoothstep(0.50, 0.38, low);
    col *= 1.0 - damp * 0.45; rough = mix(rough, 0.75, damp * 0.8); rough = mix(rough, 0.05, pool); h = mix(h, 0.3, pool); diffuseColor.rgb = col;`],
  ['#include <roughnessmap_fragment>', 'float roughnessFactor = rough;'],
  ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.05 * smoothstep(45.0, 8.0, dist) * (1.0 - pool));'],
  ['#include <dithering_fragment>', '@\n gl_FragColor.a = 1.0 - max(pool, damp * 0.3);']],
});

/** Roof with north-light teeth: x and z in units of the hall, height in metres. Second geometry is the glass. */
function sawtooth() {
  const roof = [], glass = [], T = 4;
  for (let i = 0; i < T; i++) {
    const x0 = -1 + (i * 2) / T, x1 = x0 + 2 / T, H = 3.4, tri = (z) => [[x0, 0, z], [x1, 0, z], [x0, H, z]];
    const quad = (list, a, b, c, d) => list.push(...a, ...b, ...c, ...a, ...c, ...d);
    quad(roof, [x0, H, 1], [x1, 0, 1], [x1, 0, -1], [x0, H, -1]);
    roof.push(...tri(1).flat(), ...[...tri(-1)].reverse().flat());
    quad(glass, [x0, 0, -1], [x0, 0, 1], [x0, H, 1], [x0, H, -1]);
  }
  return [roof, glass].map((p) => { const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g; });
}
function furnace(detail) {
  const n = detail ? 24 : 10, steel = [], frame = [], glow = [];
  steel.push(new LatheGeometry([[5.2, 0], [5.2, 5], [6, 8.5], [5.6, 11], [3.4, 23], [2.6, 24], [2.6, 26.5], [1.2, 28.5], [1.2, 31]].map((p) => new Vector2(...p)), n));
  for (const z of [-5.6, 0, 5.6]) steel.push(new LatheGeometry([[1.9, 0], [1.9, 17], [1.7, 18.2], [1, 19.2], [0, 19.6]].map((p) => new Vector2(...p)), n * 0.6 | 0).translate(-7.4, 0, z));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) steel.push(beam([x * 1.6, 27, z * 1.6], [x * 2.6, 32, z * 2.6], 0.42, 8), beam([x * 2.6, 32, z * 2.6], [-5, 24, z * 3], 0.42, 8));
  steel.push(beam([-5, 24, 3], [-7.4, 17, 0], 0.6, 8), new TorusGeometry(6.6, 0.55, 8, n).rotateX(Math.PI / 2).translate(0, 7, 0));
  for (const [x, z] of [[8, 8], [8, -8], [-3.4, 8], [-3.4, -8]]) frame.push(box(0.5, 27, 0.5, x, 13.5, z));
  for (const y of [9, 15, 21, 27]) {
    for (const z of [8, -8]) frame.push(box(11.4, 0.4, 0.4, 2.3, y, z));
    for (const x of [8, -3.4]) frame.push(box(0.4, 0.4, 16, x, y, 0));
    if (detail) for (const [a, b, c] of [[2.3, 7.4, 0], [2.3, -7.4, 0], [7.4, 0, 1]]) frame.push(box(c ? 1.4 : 11, 0.12, c ? 15 : 1.4, a, y + 0.3, b), box(c ? 0.06 : 11, 0.06, c ? 15 : 0.06, a + (c ? 0.9 : 0), y + 1.4, b + (c ? 0 : Math.sign(b) * 0.9)));
  }
  if (detail) for (const z of [8, -8]) for (const y of [0, 9, 15, 21]) frame.push(beam([8, y, z], [-3.4, y + (y ? 6 : 9), z], 0.13), beam([-3.4, y, z], [8, y + (y ? 6 : 9), z], 0.13));
  for (const z of [-0.9, 0.9]) frame.push(beam([8.6, 0.3, z - 6], [1.2, 30, z], 0.32));
  frame.push(beam([8.6, 1.4, -6], [1.2, 31, 0], 0.75, 4));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; glow.push(box(1.1, 0.7, 0.3, 0, 3.4, 5.15).rotateY(a), box(0.35, 0.35, 0.3, 0, 6.4, 5.55).rotateY(a)); }
  glow.push(new TorusGeometry(1.35, 0.16, 6, n).rotateX(Math.PI / 2).translate(0, 29.4, 0));
  return { steel: mergeGeometries(steel), frame: mergeGeometries(frame), glow: mergeGeometries(glow) };
}
/** Three moving parts of a welding arm, each measured from its own joint. */
const ARM = () => [
  mergeGeometries([box(2.2, 0.5, 2.2, 0, 0.25, 0), tube(0.8, 0.95, 1.2, 0, 1, 0), box(1.1, 1.5, 1, 0, 2, 0)]),
  mergeGeometries([box(0.7, 4.6, 0.8, 0, 2.2, 0), tube(0.62, 0.62, 1.3).rotateZ(Math.PI / 2), tube(0.5, 0.5, 1.2).rotateZ(Math.PI / 2).translate(0, 4.4, 0), box(0.25, 3.4, 0.25, 0.5, 2.2, 0.3)]),
  mergeGeometries([box(0.5, 0.6, 4, 0, 0, 2), box(0.75, 0.8, 1.1, 0, 0, -0.5), tube(0.24, 0.3, 1).rotateX(Math.PI / 2).translate(0, 0, 4.3), box(0.1, 0.5, 0.7, 0.25, -0.2, 4.9), box(0.1, 0.5, 0.7, -0.25, -0.2, 4.9)]),
];

export function buildIronworks(kit) {
  const { env, scene, sunDir } = kit, { track, look } = env, rng = makeRng(17), of = (kind) => env.plant.filter((p) => p.kind === kind);
  kit.add(new PlaneGeometry(3600, 3600).rotateX(-Math.PI / 2), yard()).renderOrder = 5;
  const road = kit.roadSurface(asphalt({ name: 'works', width: track.width, lanes: 4, centre: true, wet: 0.85, dust: 0x6a5c50, dusty: 0.45, beads: 0.05 }));
  addRubber(road.geometry, track);
  road.renderOrder = 4;

  // Halls
  const halls = of('hall'), wall = cladding(), paints = [0x8fa3ad, 0xb09a78, 0x5f8597, 0x9a5a44, 0xa9aca4].map((c) => new Color(c));
  const sized = (list, size, colors, y = () => 0) => list.map((p) => ({ x: p.x, y: y(p), z: p.z, size: size(p), color: colors?.[Math.floor(p.seed * 97) % colors.length] }));
  const paint = (mesh, list, colors) => list.forEach((p, i) => mesh.setColorAt(i, colors[Math.floor(p.seed * 97) % colors.length]));
  kit.culled(box(2, 1, 2, 0, 0.5, 0), wall, sized(halls, (p) => [p.w, p.h, p.d], paints));
  const [teeth, panes] = sawtooth(), onRoof = sized(halls, (p) => [p.w, 1, p.d], null, (p) => p.h);
  kit.culled(teeth, built({ color: 0x5a5753, metalness: 0.3, side: DoubleSide }, 0, 0.2, { grime: 1 }), onRoof);
  kit.culled(panes, new MeshStandardMaterial({ color: 0x14171a, roughness: 0.25, emissive: 0xffa050, emissiveIntensity: 0.55, side: DoubleSide }), onRoof, { cast: false });
  const steel = built({ color: 0x99a2a8, metalness: 0.5, roughness: 0.6 }, 0, 0.3, { grime: 1 }), dark = built({ color: 0x565d64, metalness: 0.4, roughness: 0.7 }, 0, 0.3), rusty = built({ color: 0x8c5b41, metalness: 0.3, roughness: 0.85 }, 5, 0.2, { grime: 0.8 });
  const ducts = halls.flatMap((p) => [0.25, 0.7].map((k, i) => ({ x: p.x + (i ? 1 : -1) * p.w * k, z: p.z + (p.d + 0.7) * (p.seed > 0.5 ? 1 : -1), h: p.h + 3 + p.seed * 3 })));
  kit.culled(mergeGeometries([tube(0.55, 0.55, 1, 0, 0.5, 0, 12), ...[0.2, 0.5, 0.8].map((y) => tube(0.66, 0.66, 0.012, 0, y, 0, 12))]), steel, sized(ducts, (d) => [1, d.h, 1]), { cast: false, to: 300 });
  // Bracing columns and gutters give the flat walls some depth
  const ribs = halls.flatMap((p) => [-1, -0.5, 0, 0.5, 1].flatMap((k) => [[p.x + k * p.w, p.z + p.d], [p.x + k * p.w, p.z - p.d], [p.x + p.w, p.z + k * p.d], [p.x - p.w, p.z + k * p.d]].map(([x, z]) => ({ x, z, h: p.h }))));
  kit.culled(box(0.5, 1, 0.5, 0, 0.5, 0), dark, sized(ribs, (r) => [1, r.h, 1]), { cast: false, to: 260 });
  kit.culled(mergeGeometries([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => box(x ? 0.05 : 2.05, 0.5, z ? 0.05 : 2.05, x, 0, z))), dark, onRoof, { cast: false, to: 300 });

  // Storage tanks with stairs winding round them
  const tanks = of('tank'), stair = [];
  for (let i = 0; i < 34; i++) stair.push(box(1.1, 0.012, 0.42, 8.1, (i + 0.5) / 34, 0).rotateY(i * 0.075), ...(i % 3 ? [] : [box(0.05, 0.12, 0.05, 8.6, (i + 0.5) / 34 + 0.06, 0).rotateY(i * 0.075)]));
  const tall = sized(tanks, (p) => [p.w / 8.2, p.h, p.w / 8.2], [0xd6d0c2, 0x9fb0b4, 0xb56a44, 0xd8c594].map((c) => new Color(c)));
  kit.culled(new LatheGeometry([[7.6, 0], [7.6, 0.98], [7.4, 1], [4, 1.09], [0, 1.13]].map((p) => new Vector2(...p)), 36), built({ color: 0xffffff, metalness: 0.25, roughness: 0.6 }, 0, 0.18, { grime: 1.1 }), tall);
  kit.culled(mergeGeometries([...[0.02, 0.26, 0.5, 0.74, 0.97].map((y) => tube(7.72, 7.72, 0.014, 0, y, 0, 36)), ...stair, beam([7.6, 0.08, 2], [10.5, 0.08, 2], 0.05)]), dark, tall.map(({ color, ...o }) => o), { cast: false, to: 260 });

  // Chimneys: concrete, red bands, warning lights and smoke
  const stacks = of('stack'), tower = (p) => m4.makeScale(1, p.h, 1).setPosition(p.x, 0, p.z), rad = (y) => 3.1 - y * 1.35;
  kit.instanced(new LatheGeometry([[3.9, 0], [3.9, 0.03], [rad(0.03), 0.032], [rad(1), 1], [rad(1) - 0.35, 1], [rad(1) - 0.4, 0.97]].map((p) => new Vector2(...p)), 24), built({ color: 0xa39a90 }, 0, 0.12, { grime: 1.1 }), stacks, tower);
  kit.instanced(mergeGeometries([0.66, 0.8, 0.94].map((y) => tube(rad(y + 0.03) + 0.04, rad(y - 0.03) + 0.04, 0.06, 0, y, 0, 24, true))), built({ color: 0xa8321e }, 0, 0.2, { grime: 0.9 }), stacks, tower, { cast: false });
  const beacon = lit(0xff2a1a, 2);
  kit.instanced(mergeGeometries([0, 2.09, 4.19].flatMap((a) => [0.97, 0.5].map((y) => box(0.4, 0.008, 0.4, rad(y) + 0.2, y, 0).rotateY(a)))), beacon, stacks, tower, { cast: false });
  const smoke = stacks.filter((p) => track.nearXZ(p.x, p.z, 170)).slice(0, 18).map((p) => ({ x: p.x, y: p.h, z: p.z, size: 11, rise: 34, drift: 80, rate: 0.045, power: 1 }));
  plumes(kit, smoke, { color: 0x5d5552, puffs: 10, opacity: 0.5 });

  // Blast furnaces
  const hot = lit(0xff5a14, 2.4), parts = [furnace(1), furnace(0)], furnaces = of('furnace').map((p) => ({ ...p, y: 0, scale: p.h / 34 }));
  const field = new LodField(scene, furnaces, [150, 1200].map((to, i) => ({ to, parts: [{ geometry: parts[i].steel, material: rusty, cast: !i }, { geometry: parts[i].frame, material: dark, cast: !i }, { geometry: parts[i].glow, material: hot, cast: false }] })));
  plumes(kit, furnaces.filter((p) => track.nearXZ(p.x, p.z, 110)).slice(0, 10).map((p) => ({ x: p.x, y: 30 * p.scale, z: p.z, size: 7, rise: 16, drift: 22, rate: 0.1, power: 1 })), { color: 0xb0a49a, puffs: 7, opacity: 0.35 });

  // Containers
  const boxes = [];
  for (const p of of('cargo')) {
    const alongX = p.w > p.d, long = alongX ? p.w : p.d, short = alongX ? p.d : p.w, floors = Math.round(p.h / 2.6);
    for (let k = 0; k < floors; k++) for (const a of [-1, 1]) for (let r = 0; r < Math.floor((short * 2) / 2.6); r++) {
      if (k && k === floors - 1 && rng() < 0.3) continue;
      const across = -short + 1.35 + r * 2.6 + rng.range(-0.05, 0.05), along = (a * long) / 2 + rng.range(-0.25, 0.25);
      boxes.push({ x: p.x + (alongX ? along : across), y: k * 2.6, z: p.z + (alongX ? across : along), yaw: (alongX ? 0 : Math.PI / 2) + rng.range(-0.012, 0.012), seed: rng() });
    }
  }
  const tones = [0xb8462a, 0x2b83a8, 0xd9a236, 0x4f9160, 0xb9c0c4, 0x9a3f38, 0x3d6590, 0xdb7d36].map((c) => new Color(c));
  kit.culled(box(12.1, 2.56, 2.44, 0, 1.3, 0), containerPaint(), boxes.map((o) => ({ ...o, color: tones[Math.floor(o.seed * 97) % tones.length] })));

  // Robot arms welding beside the road
  const arms = of('arm'), orange = built({ color: 0xd06a1c, roughness: 0.55, metalness: 0.2 }, 0, 0.5, { grime: 0.6 }), links = ARM().map((g, i) => kit.instanced(g, i ? orange : dark, arms, () => m4.identity())), arc = lit(0x9fd4ff, 3);
  const tips = kit.instanced(new BoxGeometry(0.4, 0.4, 0.4), arc, arms, () => m4.identity(), { cast: false }), job = kit.instanced(mergeGeometries([box(4, 0.3, 2, 0, 0.9, 0), box(0.3, 0.9, 0.3, 1.6, 0.4, 0), box(0.3, 0.9, 0.3, -1.6, 0.4, 0), tube(0.7, 0.7, 3.4).rotateZ(Math.PI / 2).translate(0, 1.6, 0)]), steel, arms, (p) => m4.compose(v.set(p.x + Math.sin(p.yaw) * 5, 0, p.z + Math.cos(p.yaw) * 5), q.setFromAxisAngle(UP, p.yaw), one));
  for (const mesh of [...links, tips, job]) mesh.frustumCulled = false;
  const X = new Vector3(1, 0, 0), qa = new Quaternion(), at = new Vector3(), ease = (t) => t * t * (3 - 2 * t);
  const pose = (p, i, t) => {
    const c = t * 0.35 + p.seed * 20, beat = Math.floor(c), k = ease(Math.min(1, (c - beat) * 2.2)), pick = (n) => Math.sin(n * 91.7 + p.seed * 50), mix = (n) => pick(beat + n) + (pick(beat + 1 + n) - pick(beat + n)) * k;
    const swing = p.yaw + mix(0) * 0.7, lean = 0.35 + mix(40) * 0.25, reach = 0.55 + mix(80) * 0.3;
    q.setFromAxisAngle(UP, swing);
    links[0].setMatrixAt(i, m4.compose(at.set(p.x, 0, p.z), q, one));
    qa.copy(q).multiply(new Quaternion().setFromAxisAngle(X, lean));
    links[1].setMatrixAt(i, m4.compose(at.set(p.x, 2.4, p.z), qa, one));
    at.add(v.set(0, 4.4, 0).applyQuaternion(qa));
    qa.copy(q).multiply(new Quaternion().setFromAxisAngle(X, reach));
    links[2].setMatrixAt(i, m4.compose(at, qa, one));
    at.add(v.set(0, 0, 5.3).applyQuaternion(qa));
    const spark = c - beat > 0.5 && Math.sin(t * 60 + i * 9) > -0.2 ? 0.5 + Math.abs(Math.sin(t * 41 + i)) : 0;
    tips.setMatrixAt(i, m4.compose(at, q, s3.setScalar(spark)));
  };
  arms.forEach((p, i) => pose(p, i, 0));

  spans(kit, { steel, dark, orange, rusty });
  kit.lamps(env.lamps, 0xffb25e);
  const vents = env.steam.map((p, i) => ({ ...p, size: 2.6, rise: 9, drift: 5, rate: 0.35, power: 0.6, i }));
  plumes(kit, vents, { color: 0xd8d2cc, puffs: 14, opacity: 0.4 });
  kit.instanced(mergeGeometries([box(1.6, 0.35, 1.6, 0, 0.1, 0), tube(0.5, 0.6, 0.9, 0, 0.45, 0, 12), ...[-0.6, 0.6].map((x) => box(0.12, 1.2, 0.12, x, 0.6, 0.7))]), rusty, vents, (p) => m4.makeTranslation(p.x, 0, p.z));
  kit.updaters.push((dt, t, cam, camera) => {
    field.update(camera);
    hot.emissiveIntensity = 2.1 + Math.sin(t * 2.3) * 0.25 + Math.sin(t * 7.1) * 0.15;
    beacon.emissiveIntensity = Math.sin(t * 2.2) > 0.2 ? 2.4 : 0.15;
    for (const p of vents) p.power = env.steamBurst > 0 ? 2.2 : 0.35 + 0.35 * Math.max(0, Math.sin(t * 0.6 + p.i * 2.1));
    let moved = false;
    arms.forEach((p, i) => { if ((p.x - cam.x) ** 2 + (p.z - cam.z) ** 2 < 32400) { pose(p, i, t); moved = true; } });
    if (moved) for (const mesh of [...links, tips]) mesh.instanceMatrix.needsUpdate = true;
  });

  // Works on the horizon
  const ring = [];
  for (let i = 0; i < 150; i++) { const a = (i / 150) * Math.PI * 2 + rng() * 0.03, r = rng.range(560, 980), thin = rng() < 0.3; ring.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, w: thin ? 3.5 : rng.range(16, 42), d: thin ? 3.5 : rng.range(16, 42), h: thin ? rng.range(70, 130) : rng.range(16, 52), seed: rng(), thin }); }
  const solid = ring.filter((p) => !p.thin), slim = ring.filter((p) => p.thin);
  paint(kit.instanced(box(2, 1, 2, 0, 0.5, 0), wall, solid, (p) => m4.makeScale(p.w, p.h, p.d).setPosition(p.x, 0, p.z), { cast: false }), solid, paints);
  kit.instanced(tube(0.6, 1, 1, 0, 0.5, 0, 10), rusty, slim, (p) => m4.makeScale(p.w, p.h, p.d).setPosition(p.x, 0, p.z), { cast: false });
  plumes(kit, slim.filter((_, i) => i % 3 === 0).map((p) => ({ x: p.x, y: p.h, z: p.z, size: 26, rise: 60, drift: 190, rate: 0.022, power: 1 })), { color: 0x5a4d48, puffs: 8, opacity: 0.45 });

  barriers(kit, { neon: 0xff7a1f });
  bridges(kit, { color: 0x6a4a3a });
  brokenEdges(kit);
  tunnels(kit, { lining: 0x8f8a84, lamp: 0xffc078 });
  roadsideSigns(kit, { boards: 4 });
  kit.gantry('IRONWORKS NINE');
  kit.air = airUniforms({ color: look.fog.color, sun: 0xff9a50, sunDir, density: 0.0011, mist: 0.0016, height: 34, clear: 30 });
}

/** Pipe bridges, gantry cranes with a moving load, and covered conveyors over the road. */
function spans(kit, { steel, dark, orange, rusty }) {
  const { env } = kit, place = (o) => m4.compose(v.set(o.x, 0, o.z), q.setFromAxisAngle(UP, o.yaw), one), of = (kind) => env.spans.filter((o) => o.kind === kind);
  const truss = (w, y, h, d, n) => { // open lattice box across the road
    const g = [];
    for (const z of [-d, d]) {
      for (const k of [0, h]) g.push(box(w * 2, 0.24, 0.24, 0, y + k, z));
      for (let i = 0; i < n; i++) { const a = -w + (i / n) * w * 2, b = -w + ((i + 1) / n) * w * 2; g.push(beam(i % 2 ? [a, y + h, z] : [a, y, z], i % 2 ? [b, y, z] : [b, y + h, z], 0.08, 5), box(0.14, h, 0.14, a, y + h / 2, z)); }
    }
    return g;
  };
  const legs = (w, y, d) => [w, -w].flatMap((x) => [...[-d, d].map((z) => box(0.4, y, 0.4, x, y / 2, z)), beam([x, 0.5, -d], [x, y * 0.5, d], 0.09), beam([x, y * 0.5, d], [x, y, -d], 0.09), box(0.3, 0.3, d * 2, x, y * 0.5, 0), box(1.3, 0.5, d * 2 + 1, x, 0.2, 0)]);
  const pipes = of('pipes');
  if (pipes.length) {
    const { w } = pipes[0], y = 10;
    kit.instanced(mergeGeometries([...legs(w, y, 1.6), ...truss(w, y, 1.9, 1.6, 12)]), dark, pipes, place);
    const run = (r, py, z) => [tube(r, r, w * 2 + 3).rotateZ(Math.PI / 2).translate(0, py, z), ...[1, -1].map((k) => tube(r, r, py, k * (w + 1.5), py / 2, z)), ...[-0.6, 0, 0.6].map((k) => tube(r + 0.1, r + 0.1, 0.22).rotateZ(Math.PI / 2).translate(k * w, py, z)), ...[1, -1].map((k) => new CylinderGeometry(r * 1.12, r * 1.12, r * 2.3, 14).rotateX(Math.PI / 2).translate(k * (w + 1.5), py, z))];
    kit.instanced(mergeGeometries([...run(0.55, y + 0.95, -0.9), ...run(0.28, y + 0.6, 1.1)]), rusty, pipes, place);
    kit.instanced(mergeGeometries([...run(0.42, y + 0.85, 0.3)]), steel, pipes, place);
  }
  const cranes = of('crane');
  if (cranes.length) {
    const { w } = cranes[0], y = 17;
    kit.instanced(mergeGeometries([...[w, -w].flatMap((x) => [beam([x, 0, -4], [x, y, -1.4], 0.42, 4), beam([x, 0, 4], [x, y, 1.4], 0.42, 4), box(0.6, 0.6, 7, x, 3.4, 0), box(1.1, 1, 9.4, x, 0.6, 0)]), ...[-1.4, 1.4].map((z) => box(w * 2 + 8, 1.5, 0.7, 0, y + 0.5, z)), ...[w + 3.6, -w - 3.6].map((x) => box(0.6, 1.2, 3.4, x, y + 0.5, 0)), box(2.4, 2.2, 2.4, w - 2.5, y - 1.8, 0)]), orange, cranes, place);
    const cab = kit.instanced(mergeGeometries([box(3, 0.9, 3.4, 0, y + 1.7, 0), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(0.05, 5, 0.05, a * 2, y - 1.4, b * 0.8)), box(5, 0.4, 2, 0, 13.1, 0)]), dark, cranes, place);
    const load = kit.instanced(box(12.1, 2.56, 2.44, 0, 1.3, 0), containerPaint(), cranes, place);
    cranes.forEach((o, i) => load.setColorAt(i, new Color([0x1f5f7a, 0xb8862a, 0xa03a22][i % 3])));
    cab.frustumCulled = load.frustumCulled = false;
    kit.updaters.push((dt, t) => {
      cranes.forEach((o, i) => {
        const x = Math.sin(t * 0.16 + o.seed * 6) * (w - 7), c = Math.cos(o.yaw), s = Math.sin(o.yaw);
        q.setFromAxisAngle(UP, o.yaw);
        cab.setMatrixAt(i, m4.compose(v.set(o.x + c * x, 0, o.z - s * x), q, one));
        load.setMatrixAt(i, m4.compose(v.set(o.x + c * x, 10.4, o.z - s * x), q, one));
      });
      cab.instanceMatrix.needsUpdate = load.instanceMatrix.needsUpdate = true;
    });
  }
  const belts = of('conveyor');
  if (belts.length) {
    const { w } = belts[0], tilt = (g) => g.translate(0, -12, 0).rotateZ(0.1).translate(0, 12, 0), hood = new CylinderGeometry(1.7, 1.7, w * 2 + 8, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
    kit.instanced(mergeGeometries([...legs(w, 11, 1.5), ...truss(w + 4, 11.2, 1.4, 1.5, 12).map(tilt)]), dark, belts, place);
    kit.instanced(tilt(hood.translate(0, 12.6, 0)), built({ color: 0x8b8272, metalness: 0.3, side: DoubleSide }, 0, 0.3, { grime: 1 }), belts, place);
    kit.instanced(tilt(mergeGeometries([-0.6, -0.2, 0.2, 0.6].map((k) => box(1, 0.2, 0.06, k * w, 12.9, 1.62)))), lit(0xffb25e, 1.5), belts, place, { cast: false });
  }
}
