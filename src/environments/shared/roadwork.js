import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, Matrix4, MeshStandardMaterial,
  PlaneGeometry, Quaternion, TubeGeometry, CatmullRomCurve3, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, makeRng } from '../../utils/MathUtils.js';
import { boardAtlas, BOARDS, exitSign } from '../../core/textures.js';
import { patch, RELIEF, WORLD_POS } from './shading.js';
import { surfaceArray } from './surfaces.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), UP = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1);
const std = (o) => new MeshStandardMaterial(o);
const box = (w, h, d, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);

let layers;
/** Layers: 0 concrete, 1 brick, 2 stone, 3 asphalt, 4 rock, 5 dirt, 6 grass. Painted once, then kept. */
export const buildingSurfaces = () => (layers ??= { value: surfaceArray(['concrete', 'brick', 'stone', 'asphalt', 'rock', 'dirt', 'moss']) });

/** Cheap value noise from the painted layers. */
export const NOISE = `
uniform sampler2DArray builtTex;
float builtNoise(vec2 p) { return texture(builtTex, vec3(p, 0.0)).a; }
float evenNoise(vec2 p) { return clamp((builtNoise(p) - 0.83) * 4.5 + 0.5, 0.0, 1.0); } // spread over 0 to 1`;

/**
 * Racing asphalt. Markings, resurfaced patches, sealed cracks, polished wheel tracks, rubber laid down in
 * bends and damp hollows are all worked out per pixel, so no stretch repeats.
 * @param o.wet 0 to 1, o.dust colour blown in from the verge, o.dusty 0 to 1, o.line and o.edge paint colours
 */
export function asphalt(o) {
  const c = (hex) => `vec3(${[16, 8, 0].map((s) => (((hex >> s) & 255) / 255) ** 2.2).map((x) => x.toFixed(4)).join(', ')})`;
  const m = std({ roughness: 1 });
  m.defines = { ...m.defines, USE_UV: '' };
  return patch(m, `asphalt-${o.name}`, {
    uniforms: { builtTex: buildingSurfaces(), roadWet: o.wetness ?? { value: 1 } },
    vertexHead: 'attribute float rub; varying float vRub;\n', vertex: [['#include <begin_vertex>', '@\n vRub = rub;']],
    fragmentHead: `varying float vRub; uniform float roadWet;${NOISE}${RELIEF}`,
    fragment: [['#include <map_fragment>', `
      vec3 at = ${WORLD_POS}; float dist = length(vViewPosition);
      float u = (vUv.x - 0.5) * ${o.width.toFixed(1)}, along = vUv.y * 12.0, au = abs(u), half0 = ${(o.width / 2).toFixed(2)};
      vec4 fine = texture(builtTex, vec3(at.xz * 0.36, 3.0)), wide = texture(builtTex, vec3(at.zx * 0.093, 3.0));
      float blot = builtNoise(at.xz * 0.021), blot2 = builtNoise(at.zx * 0.0067 + 0.4);
      vec3 col = mix(fine.rgb, wide.rgb, 0.35) * (0.62 + 0.55 * blot);
      float h = fine.a * 0.6 + wide.a * 0.4, rough = 0.93 - 0.1 * blot;
      // Resurfaced rectangles with tar round the edge
      vec2 cell = vec2(floor((u + half0) / ${(o.width / 4).toFixed(2)}), floor(along / 17.0)); float pick = fract(sin(dot(cell, vec2(41.7, 289.3))) * 43758.5);
      vec2 f = vec2(fract((u + half0) / ${(o.width / 4).toFixed(2)}), fract(along / 17.0)), e = min(f, 1.0 - f) * vec2(${(o.width / 4).toFixed(2)}, 17.0);
      float inset = min(e.x - 0.12, e.y - 1.5 - pick * 2.0), patched = step(0.8, pick) * smoothstep(0.0, 0.05, inset) * step(au, half0);
      col = mix(col, col * (pick > 0.9 ? 0.55 : 1.4), patched * 0.8); h = mix(h, h * 0.6, patched);
      float seam = step(0.8, pick) * smoothstep(0.09, 0.03, abs(inset)) * step(au, half0);
      // Cracks follow the contour lines of slow noise
      float n1 = evenNoise(at.xz * 0.012 + blot * 0.02), crack = smoothstep(0.035, 0.008, abs(n1 - 0.5)) * smoothstep(0.55, 0.8, evenNoise(at.zx * 0.0045 + 0.2)) * smoothstep(90.0, 30.0, dist);
      float dark = max(seam * 0.75, crack * 0.8); col *= 1.0 - dark; h -= crack * 0.5; rough = mix(rough, 0.5, seam * 0.7);
      // Wheel tracks polish the lanes; rubber builds up where cars brake and turn
      float lane = ${(o.width / o.lanes).toFixed(2)}, lu = fract((u + half0) / lane), track = exp(-pow((abs(lu - 0.5) - 0.22) / 0.075, 2.0)) * step(au, half0 - 0.5);
      col *= 1.0 - track * 0.16; rough -= track * 0.12;
      float marks = smoothstep(0.42, 0.75, builtNoise(vec2(u * 0.42, along * 0.006)) * 0.75 + vRub * 0.42) * vRub * step(au, half0 - 0.3);
      col *= 1.0 - marks * 0.55; rough -= marks * 0.14;
      // Paint: worn where it is driven over
      float wear = smoothstep(0.2, 0.55, fine.a * 0.6 + blot * 0.55), px = max(fwidth(u), 0.001);
      #define LINE(d, w) smoothstep(w + px, w - px * 0.5, abs(d))
      float edgeLine = LINE(au - half0 + 0.42, 0.085);
      float dash = 0.0; for (int i = 1; i < ${o.lanes}; i++) { float x = u + half0 - lane * float(i); dash += LINE(x, 0.075) * ${o.centre ? `(i == ${o.lanes / 2} ? 0.0 : 1.0)` : '1.0'}; }
      dash *= smoothstep(0.0, 0.02, fract(along / 12.0)) * smoothstep(0.4, 0.38, fract(along / 12.0));
      float centre = ${o.centre ? '(LINE(u - 0.16, 0.06) + LINE(u + 0.16, 0.06))' : '0.0'};
      float arrow = 0.0; { vec2 a = vec2((lu - 0.5) * lane, mod(along, 180.0) - 4.0); float head = step(abs(a.x), 0.55 * (3.2 - a.y) / 1.6) * step(1.6, a.y) * step(a.y, 3.2), stem = step(abs(a.x), 0.13) * step(0.0, a.y) * step(a.y, 1.7); arrow = max(head, stem) * smoothstep(70.0, 40.0, dist); }
      float white = clamp(edgeLine + dash + arrow * 0.8, 0.0, 1.0) * wear, yellow = clamp(centre, 0.0, 1.0) * wear * step(au, 1.0), paint = max(white, yellow);
      col = mix(col, ${c(o.line ?? 0xd6d6cf)} * 0.85, white * 0.9); col = mix(col, ${c(o.edge ?? 0xdf9d2c)} * 0.9, yellow * 0.9); rough = mix(rough, 0.55, paint);
      // Verge: dust and grit drift in from the sides
      float drift = smoothstep(half0 - 1.6, half0 + 0.9, au + (builtNoise(at.xz * 0.13) - 0.5) * 2.2) * ${(o.dusty ?? 0.5).toFixed(2)} + ${((o.dusty ?? 0.5) * 0.4).toFixed(2)} * smoothstep(0.62, 0.95, blot2 * 0.6 + builtNoise(at.xz * vec2(0.02, 0.07)) * 0.5);
      vec3 grit = texture(builtTex, vec3(at.xz * 0.3, 5.0)).rgb * ${c(o.dust ?? 0x9a8468)} * 7.0; grit = mix(vec3(dot(grit, vec3(0.333))), grit, 0.55);
      col = mix(col, grit, clamp(drift, 0.0, 0.92)); rough = mix(rough, 0.97, drift);
      // Damp patches and puddles sit in the low places
      float damp = ${(o.wet ?? 0).toFixed(2)} * roadWet, low = blot * 0.55 + blot2 * 0.45 + h * 0.12;
      float soaked = smoothstep(0.78, 0.35, low + (1.0 - damp) * 0.6) * (1.0 - drift), pool = smoothstep(0.44, 0.36, low + (1.0 - damp) * 0.42) * (1.0 - drift);
      col *= 1.0 - soaked * 0.38; rough = mix(rough, 0.42, soaked * 0.8); rough = mix(rough, 0.07, pool); h = mix(h, 0.3, pool);
      roadGloss = max(pool, soaked * 0.4); roadPaint = paint;
      diffuseColor.rgb = col;`],
    ['#include <common>', '@\n float roadGloss = 0.0, roadPaint = 0.0;'],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.05, 1.0);'],
    ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.035 * smoothstep(40.0, 6.0, dist) * (1.0 - pool));'],
    // Glass beads in the paint send headlight beams straight back to the driver
    ['#include <emissivemap_fragment>', `@\n totalEmissiveRadiance += diffuseColor.rgb * paint * ${(o.beads ?? 0).toFixed(2)} * smoothstep(70.0, 12.0, dist);`],
    ['#include <dithering_fragment>', '@\n gl_FragColor.a = 1.0 - roadGloss;'],
    ...(o.extra ?? []),
    ],
  });
}
/** Per-vertex rubber build-up from how hard the road turns. */
export function addRubber(geometry, track) {
  const n = geometry.attributes.position.count, K = n / (track.count + 1), rub = new Float32Array(n);
  for (let r = 0; r <= track.count; r++) {
    let k = 0;
    for (let a = -8; a <= 22; a += 3) k = Math.max(k, Math.abs(track.curvature[(r + a + track.count * 2) % track.count]));
    rub.fill(clamp(k * 55, 0, 1), r * K, (r + 1) * K);
  }
  geometry.setAttribute('rub', new Float32BufferAttribute(rub, 1));
  return geometry;
}

const MEAN = [0.27, 0.12, 0.29, 0.055, 0.13, 0.1, 0.07]; // average brightness of each layer
/** Worn surface for anything built: `color` is what you see on average. Picks one painted layer and adds streaks, stains and relief. */
export function built(options, layer, scale = 0.25, { grime = 0.5 } = {}) {
  const m = std({ roughness: 0.9, ...options });
  return patch(m, `built-${layer}-${scale}-${grime}`, {
    uniforms: { builtTex: buildingSurfaces() }, fragmentHead: NOISE + RELIEF,
    fragment: [['#include <map_fragment>', `
      vec3 at = ${WORLD_POS}, faceN = abs(normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz));
      vec2 flat2 = faceN.y > 0.6 ? at.xz : vec2(faceN.x > faceN.z ? at.z : at.x, at.y);
      vec4 surf = texture(builtTex, vec3(flat2 * ${scale.toFixed(3)}, ${layer.toFixed(1)}));
      float streak = builtNoise(vec2(flat2.x * 0.11, flat2.y * 0.012)), stain = builtNoise(flat2 * 0.019);
      diffuseColor.rgb *= surf.rgb * ${(1 / MEAN[layer]).toFixed(2)} * (1.0 - ${grime.toFixed(2)} * (smoothstep(0.45, 0.8, streak) * 0.55 + (stain - 0.3) * 0.5));`],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * (0.8 + surf.a * 0.3), 0.05, 1.0);'],
    ['#include <normal_fragment_maps>', '@\n normal = relief(-vViewPosition, normal, surf.a, 0.05 * smoothstep(45.0, 8.0, length(vViewPosition)));']],
  });
}

/** Cross-section swept along both kinds of wall. Points are [distance out from the road edge, height]. */
const RAIL = [[0.02, 0.86], [-0.06, 0.82], [-0.02, 0.74], [0.05, 0.7], [-0.02, 0.66], [-0.06, 0.58], [0.02, 0.54]];
const JERSEY = [[0.5, -0.4], [0.42, 0.95], [0.2, 0.95], [0.12, 0.42], [-0.12, 0.14], [-0.14, -0.4]];

export function barriers(kit, { neon, reflector = 0xff8a2a } = {}) {
  const { env, track } = kit, edge = track.half + 0.55, posts = [], buttons = [];
  const steel = built({ color: 0x9aa1a8, metalness: 0.55, roughness: 0.62, side: DoubleSide }, 0, 0.4, { grime: 0.7 });
  const concrete = built({ color: 0xb9bcc0, roughness: 0.85, side: DoubleSide }, 0, 0.3, { grime: 0.8 });
  const parts = { rail: [], barrier: [], strip: [] };
  for (const r of env.runs) {
    const out = (profile) => () => profile.map(([a, y]) => [r.side * (edge + a), y]);
    if (r.kind === 'rail') {
      parts.rail.push(kit.sweep(r.from, r.to, out(RAIL)));
      for (let s = r.from; s < r.to; s += 4) { posts.push({ s, side: r.side }); if ((s / 4) % 3 < 1) buttons.push({ s, side: r.side }); }
    } else if (r.kind === 'barrier') {
      parts.barrier.push(kit.sweep(r.from, r.to, out(JERSEY)));
      if (neon) parts.strip.push(kit.sweep(r.from, r.to, out([[0.11, 0.66], [0.08, 0.58]])));
    }
  }
  const merged = (list, material, options) => list.length && kit.add(mergeGeometries(list), material, options);
  merged(parts.rail, steel, { cast: true });
  merged(parts.barrier, concrete, { cast: true });
  if (neon) merged(parts.strip, std({ color: 0x050607, emissive: neon, emissiveIntensity: 1.5, side: DoubleSide }));
  const place = (out, y) => ({ s, side }) => { track.pointAt(s, side * (edge + out), v); v.y += y; return m4.compose(v, q.setFromAxisAngle(UP, track.yawAt(s)), one); };
  if (posts.length) kit.instanced(mergeGeometries([box(0.12, 1.5, 0.16, 0, 0.1, 0), box(0.2, 0.3, 0.12, 0, 0.7, 0)]), steel, posts, place(0.16, 0), { cast: false });
  if (buttons.length) kit.instanced(box(0.05, 0.09, 0.09), std({ color: 0x0a0604, emissive: reflector, emissiveIntensity: 1.1 }), buttons, place(-0.08, 0.7), { cast: false });
}

/** Deck, girders, cross-beams, piers and, where a span asks for them, towers and cables. */
export function bridges(kit, { color = 0x6d747d, suspension = false, accent = 0xff7a1f }) {
  const { env, track } = kit, w = track.half + 1.6, parts = [], beams = [], hangers = [], concrete = built({ color: 0xa9adb3, side: DoubleSide }, 0, 0.14, { grime: 0.9 });
  const steel = built({ color, metalness: 0.5, roughness: 0.6, side: DoubleSide }, 0, 0.3, { grime: 0.8 }), glow = std({ color: 0x0a0605, emissive: accent, emissiveIntensity: 1.6 });
  for (const z of track.zones.filter((o) => o.type === 'bridge')) {
    const cuts = [z.from, ...env.holes.filter((h) => h.from > z.from && h.from < z.to).flatMap((h) => [h.from, h.to]), z.to];
    for (let i = 0; i < cuts.length - 1; i++) {
      const hole = i % 2 ? env.holes.find((h) => h.from === cuts[i]) : null, a = hole?.lo === 0 ? 0 : w, b = hole && hole.lo !== 0 ? 0 : -w;
      parts.push(kit.sweep(cuts[i], cuts[i + 1], () => [[a, 0.02], [a, -0.55], [b, -0.55], [b, 0.02]]));
      for (const lat of [w * 0.86, w * 0.3, -w * 0.3, -w * 0.86]) if (lat < a + 0.1 && lat > b - 0.1) parts.push(kit.sweep(cuts[i], cuts[i + 1], () => [[lat - 0.35, -0.55], [lat - 0.05, -0.6], [lat - 0.05, -1.75], [lat - 0.4, -1.85], [lat + 0.4, -1.85], [lat + 0.05, -1.75], [lat + 0.05, -0.6]]));
    }
    for (let s = z.from + 3; s < z.to; s += 6) if (!env.holes.some((h) => s > h.from - 1 && s < h.to + 1)) beams.push(s);
    if (suspension && z.to - z.from > 100) {
      const legs = [], tower = 27, span = [z.from + 30, z.to - 30];
      for (const s of span) for (const side of [1, -1]) {
        track.pointAt(s, side * (w + 1.1), v);
        const base = env.groundAt(v.x, v.z) - 2, deck = v.y;
        legs.push({ x: v.x, z: v.z, y: base, h: deck + tower - base, yaw: track.yawAt(s) });
      }
      kit.instanced(new CylinderGeometry(0.62, 1, 1, 4).rotateY(Math.PI / 4).scale(1.35, 1, 1.35).translate(0, 0.5, 0), concrete, legs, (l) => m4.compose(v.set(l.x, l.y, l.z), q.setFromAxisAngle(UP, l.yaw), new Vector3(1, l.h, 1)));
      const cross = span.flatMap((s) => [tower - 1.5, tower * 0.55, -3].map((y) => ({ s, y })));
      const along = (o) => { track.pointAt(o.s, 0, v); v.y += o.y; return m4.compose(v, q.setFromAxisAngle(UP, track.yawAt(o.s)), one); };
      kit.instanced(box(w * 2 + 2.6, 1.5, 1.3), concrete, cross, along);
      kit.instanced(box(w * 2 + 2.2, 0.16, 1.4), glow, cross.filter((o) => o.y > 0), (o) => along({ s: o.s, y: o.y - 0.85 }), { cast: false });
      for (const side of [1, -1]) {
        const high = (s) => s < span[0] ? 1.5 + (tower - 1.5) * ((s - z.from) / 30) ** 1.3 : s > span[1] ? 1.5 + (tower - 1.5) * ((z.to - s) / 30) ** 1.3 : 4 + (tower - 4) * ((2 * (s - span[0])) / (span[1] - span[0]) - 1) ** 2;
        const pts = [];
        for (let s = z.from; s <= z.to; s += 5) { track.pointAt(s, side * (w + 1.1), v); pts.push(v.clone().setY(v.y + high(s))); }
        parts.push(new TubeGeometry(new CatmullRomCurve3(pts), pts.length * 2, 0.19, 6).toNonIndexed());
        for (let s = z.from + 8; s < z.to - 6; s += 5) { track.pointAt(s, side * (w + 0.9), v); hangers.push({ x: v.x, y: v.y - 0.5, z: v.z, h: high(s) + 0.5 }); }
      }
    }
  }
  if (!parts.length) return;
  kit.add(mergeGeometries(parts.map((g) => { const f = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(f.attributes)) if (!['position', 'normal', 'uv'].includes(k)) f.deleteAttribute(k); return f; })), steel, { cast: true });
  kit.instanced(box(w * 1.8, 0.7, 0.35), steel, beams, (s) => { track.pointAt(s, 0, v); v.y -= 1.05; return m4.compose(v, q.setFromAxisAngle(UP, track.yawAt(s)), one); }, { cast: false });
  if (hangers.length) kit.instanced(new CylinderGeometry(0.045, 0.045, 1, 4).translate(0, 0.5, 0), steel, hangers, (h) => m4.makeScale(1, h.h, 1).setPosition(h.x, h.y, h.z), { cast: false });
  if (env.pillars.length) {
    const at = (p) => m4.compose(v.set(p.x, p.y ?? 0, p.z), q.setFromAxisAngle(UP, p.yaw ?? 0), new Vector3(1, p.h, 1));
    kit.instanced(new CylinderGeometry(1.05, 1.35, 1, 12).scale(1.25, 1, 1).translate(0, 0.5, 0), concrete, env.pillars, at);
    kit.instanced(mergeGeometries([box(w * 1.75, 1.1, 2.2, 0, -1.3, 0), box(w * 1.1, 0.9, 2, 0, -2.2, 0)]), concrete, env.pillars, (p) => m4.compose(v.set(p.x, (p.y ?? 0) + p.h - 0.2, p.z), q.setFromAxisAngle(UP, p.yaw ?? 0), one));
  }
}
/** Torn deck edge with bent reinforcing bars, hazard stripes and warning lights at every missing piece. */
export function brokenEdges(kit) {
  const { env, track } = kit, bars = [], chunks = [], lights = [], rng = makeRng(12);
  for (const h of env.holes) for (const [s, dir] of [[h.from, 1], [h.to, -1]]) {
    const lo = Math.max(h.lo, -track.half - 1), hi = Math.min(h.hi, track.half + 1);
    for (let lat = lo + 0.3; lat < hi; lat += 0.55) {
      track.pointAt(s, lat, v);
      const yaw = track.yawAt(s) + (dir < 0 ? Math.PI : 0);
      bars.push({ x: v.x, y: v.y - 0.2 - rng() * 0.2, z: v.z, yaw: yaw + rng.range(-0.3, 0.3), tilt: rng.range(0.1, 0.8), l: rng.range(0.7, 2.2) });
      if (rng() < 0.75) chunks.push({ x: v.x + Math.sin(yaw) * 0.25, y: v.y - 0.26, z: v.z + Math.cos(yaw) * 0.25, yaw: rng() * 3, tilt: rng.range(-0.3, 0.3), l: rng.range(0.4, 1) });
    }
    if (dir > 0) for (const lat of [lo + 0.2, hi - 0.2]) { track.pointAt(s - 12, lat, v); lights.push({ x: v.x, y: v.y, z: v.z }); }
  }
  if (!bars.length) return;
  const place = (scale) => (o) => m4.compose(v.set(o.x, o.y, o.z), q.setFromAxisAngle(UP, o.yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), o.tilt)), scale(o));
  kit.instanced(new CylinderGeometry(0.02, 0.02, 1, 5).translate(0, 0.5, 0).rotateX(Math.PI / 2), std({ color: 0x6b3d22, roughness: 0.9, metalness: 0.3 }), bars, place((o) => new Vector3(1, 1, o.l)), { cast: false });
  kit.instanced(box(0.8, 0.5, 0.7), built({ color: 0xa4a4a2 }, 0, 0.4), chunks, place((o) => new Vector3().setScalar(o.l)));
  const beacon = std({ color: 0x0a0402, emissive: 0xff5a1c, emissiveIntensity: 2 });
  kit.instanced(mergeGeometries([box(0.14, 1.1, 0.14, 0, 0.55, 0)]), std({ color: 0x22252a }), lights, (l) => m4.makeTranslation(l.x, l.y, l.z));
  kit.instanced(new CylinderGeometry(0.13, 0.13, 0.22, 8).translate(0, 1.2, 0), beacon, lights, (l) => m4.makeTranslation(l.x, l.y, l.z), { cast: false });
  kit.updaters.push((dt, t) => { beacon.emissiveIntensity = Math.sin(t * 7) > 0 ? 2.2 : 0.2; });
}

/** Lined tunnel: ribs, side walkways, cable trays, wall panels, jet fans, lamps and a lit portal. */
export function tunnels(kit, { hull, material, lamp = 0xffd9a6, rim = 0xff7a1f, lining = 0x9a9ea4 }) {
  const { track } = kit, w = track.half + 0.75, wall = built({ color: lining, emissive: 0x2c2620, side: DoubleSide }, 0, 0.16, { grime: 0.95 });
  const arch = (r, h, base = -0.3) => Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * Math.PI; return [Math.cos(a) * r, Math.sin(a) ** 0.6 * h + base * (1 - Math.sin(a))]; });
  const lining8 = arch(w, 8.1), ribs = [], trims = [], strips = [], fans = [], signs = [], edges = [];
  for (const z of track.zones.filter((o) => o.type === 'tunnel')) {
    kit.add(kit.sweep(z.from, z.to, () => lining8, 3), wall);
    for (let s = z.from + 1; s < z.to; s += 9) { ribs.push(kit.sweep(s, s + 0.7, () => arch(w - 0.22, 7.9), 0.7)); if (((s - z.from) / 9 | 0) % 3 === 1) fans.push(s); if (((s - z.from) / 9 | 0) % 4 === 2) signs.push(s); }
    for (const k of [1, -1]) {
      trims.push(kit.sweep(z.from, z.to, () => [[k * (w - 1.05), -0.3], [k * (w - 1.05), 0.26], [k * w, 0.26]]), kit.sweep(z.from, z.to, () => [[k * (w - 0.16), 3.6], [k * (w - 0.62), 3.6], [k * (w - 0.62), 3.42], [k * (w - 0.16), 3.42]]));
      for (let s = z.from + 2; s < z.to - 3; s += 6) strips.push(kit.sweep(s, s + 3.6, () => [[k * w * 0.62 + 0.17, 6.5], [k * w * 0.62 - 0.17, 6.58]], 1.8));
      edges.push(kit.sweep(z.from, z.to, () => [[k * (w - 1.06), 0.2], [k * (w - 1.07), 0.12]]));
    }
    const shell = material ?? built({ color: 0x6a7078, side: DoubleSide }, 0, 0.1);
    if (!hull) kit.add(kit.sweep(z.from + 0.4, z.to - 0.4, () => [[w + 1.4, -0.4], [w + 1.4, 8.6], [w * 0.7, 9.8], [-w * 0.7, 9.8], [-w - 1.4, 8.6], [-w - 1.4, -0.4]], 5), shell, { cast: true });
    for (const s of [z.from, z.to]) { // concrete portal ring with a lit rim
      const face = [[w + 1.6, w, 8.1], [w + 1.6, w + 1.6, 9.6]], ring = arch(w, 8.1), outer = arch(face[1][1], face[1][2]), pos = [], idx = [];
      ring.forEach((a, i) => { for (const [lat, y] of [a, outer[i]]) { track.pointAt(s, lat, v); pos.push(v.x, v.y + y, v.z); } if (i < ring.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); });
      const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      kit.add(g, wall);
      kit.add(kit.sweep(s - 1, s + 1, () => outer, 1), wall, { cast: true });
      kit.add(kit.sweep(s - 0.25, s + 0.25, () => arch(w - 0.05, 8.05), 0.5), std({ color: 0x050505, emissive: rim, emissiveIntensity: 1.5, side: DoubleSide }));
    }
  }
  if (!ribs.length) return;
  kit.add(mergeGeometries([...ribs, ...trims]), built({ color: 0x565c64, metalness: 0.3, side: DoubleSide }, 0, 0.3));
  kit.add(mergeGeometries(strips), std({ color: 0x050505, emissive: lamp, emissiveIntensity: 2.3, side: DoubleSide }));
  kit.add(mergeGeometries(edges), std({ color: 0x050505, emissive: rim, emissiveIntensity: 0.9, side: DoubleSide }));
  const along = (lat, y) => (s) => { track.pointAt(s, lat, v); v.y += y; return m4.compose(v, q.setFromAxisAngle(UP, track.yawAt(s)), one); };
  kit.instanced(mergeGeometries([-1.1, 1.1].map((x) => new CylinderGeometry(0.42, 0.42, 2.4, 10, 1, true).rotateX(Math.PI / 2).translate(x, 0, 0))), std({ color: 0x8b9096, metalness: 0.6, roughness: 0.5, side: DoubleSide }), fans, along(0, 7), { cast: false });
  kit.instanced(new PlaneGeometry(1.3, 0.5).rotateY(-Math.PI / 2), std({ color: 0x050505, emissive: 0xffffff, emissiveMap: exitSign(), emissiveIntensity: 0.8 }), signs, along(w - 0.7, 2.4), { cast: false });
}

/** Direction gantries, bend chevrons, distance posts and lamps. */
export function roadsideSigns(kit, { chevrons = true, boards = 5, glow = 0.8 }) {
  const { env, track } = kit, atlas = boardAtlas(), arrows = [], over = [];
  const free = (s) => !['tunnel', 'bridge'].some((z) => track.zoneAt(s, z)) && Math.abs(track.delta(0, s)) > 60;
  if (chevrons) for (let s = 0; s < track.length; s += 11) {
    const k = track.curvature[track.index(s)];
    if (Math.abs(k) < 0.0135 || !free(s)) continue;
    const side = k > 0 ? -1 : 1, p = track.pointAt(s, side * (track.half + 2.1));
    if (env.branches.some((b) => b.nearest(p.x, p.z).dist < b.half + 3) || env.crates.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 2.5)) continue;
    arrows.push({ x: p.x, y: p.y - 0.4, z: p.z, yaw: track.yawAt(s) + Math.PI + side * -0.35, tile: k > 0 ? 1 : 0 });
  }
  let last = -999;
  for (let i = 0; i < boards; i++) for (let s = ((i + 0.35) / boards) * track.length, tries = 0; tries < 20; tries++, s += 14) {
    if (!free(s) || !free(s + 20) || !free(s - 20) || Math.abs(track.curvature[track.index(s)]) > 0.008 || env.branches.some((b) => b.covers(s)) || track.zoneAt(s, 'flight') || Math.abs(s - last) < 120) continue;
    if (env.spans?.some((o) => Math.hypot(o.x - track.pointAt(s, 0, v).x, o.z - v.z) < 25)) continue;
    last = s;
    over.push({ s, tile: 2 + (i % (BOARDS.length - 2)) });
    break;
  }
  const tiled = (g, list) => { // each copy shows one row of the atlas
    g.setAttribute('row', new InstancedBufferAttribute(new Float32Array(list.map((o) => o.tile)), 1));
    return g;
  };
  const face = () => patch(std({ color: 0x15181c, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: glow, roughness: 0.6 }), 'board', {
    vertexHead: 'attribute float row;\n', vertex: [['#include <uv_vertex>', `@\n vEmissiveMapUv.y = 1.0 - (row + 1.0 - uv.y) / ${BOARDS.length}.0;`]],
  });
  const metal = std({ color: 0x4a5058, metalness: 0.6, roughness: 0.55 });
  if (arrows.length) {
    const place = (o) => m4.compose(v.set(o.x, o.y, o.z), q.setFromAxisAngle(UP, o.yaw), one);
    kit.instanced(tiled(new PlaneGeometry(1.9, 0.95).translate(0, 1.6, 0.06), arrows), face(), arrows, place, { cast: false });
    kit.instanced(mergeGeometries([box(1.96, 1.0, 0.08, 0, 1.6, 0), box(0.1, 1.8, 0.1, -0.7, 0.3, -0.05), box(0.1, 1.8, 0.1, 0.7, 0.3, -0.05)]), metal, arrows, place);
  }
  if (over.length) {
    const w = track.half + 1.9, place = (o) => { track.pointAt(o.s, 0, v); return m4.compose(v, q.setFromAxisAngle(UP, track.yawAt(o.s)), one); }, truss = [];
    for (const x of [w, -w]) truss.push(box(0.36, 11, 0.36, x, 5, -0.5), box(0.36, 11, 0.36, x, 5, 0.5), box(0.3, 0.2, 1.2, x, 3, 0), box(0.3, 0.2, 1.2, x, 6.5, 0));
    for (const y of [9.2, 10.5]) for (const z of [-0.5, 0.5]) truss.push(box(w * 2, 0.18, 0.18, 0, y, z));
    for (let i = 0; i < 12; i++) truss.push(box(0.12, 1.75, 0.12).rotateZ(i % 2 ? 0.75 : -0.75).translate(-w + ((i + 0.5) / 12) * w * 2, 9.85, -0.5));
    kit.instanced(mergeGeometries(truss), metal, over, place);
    kit.instanced(tiled(new PlaneGeometry(9, 2.25).rotateY(Math.PI).translate(0, 9.9, -0.72), over), face(), over, place, { cast: false });
    kit.instanced(box(9.2, 2.45, 0.12, 0, 9.9, -0.62), metal, over, place, { cast: false });
  }
}
/** Curved street lamps with a glowing blade, and the pool of light under each. */
export const lampPost = () => {
  const arm = new TubeGeometry(new CatmullRomCurve3([[0, 0, 0], [0, 5.5, 0], [0, 7.4, 0.5], [0, 8, 1.7], [0, 8.05, 2.9]].map((p) => new Vector3(...p))), 18, 0.085, 6);
  return { post: mergeGeometries([arm, new CylinderGeometry(0.2, 0.26, 0.8, 8).translate(0, 0.4, 0)]), head: box(0.34, 0.07, 1.5, 0, 7.97, 2.3) };
};
