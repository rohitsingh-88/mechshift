import { DataTexture, DataUtils, HalfFloatType, LinearFilter, MeshStandardMaterial, PlaneGeometry, RGBAFormat, Vector2 } from 'three';
import { makeRng } from '../../utils/MathUtils.js';
import { buildingSurfaces, NOISE } from '../shared/roadwork.js';
import { patch, RELIEF, WORLD_POS } from '../shared/shading.js';

const N = 512, SPAN = 860;
/** Light that lamps, shop windows and signs throw on the ground, painted once into a map. Alpha is how open the sky is. */
export function lightMap(env, lamps, signs) {
  const data = new Float32Array(N * N * 4), k = N / SPAN, rng = makeRng(3);
  const splat = (x, z, radius, [r, g, b], power) => {
    const cx = (x + SPAN / 2) * k, cz = (z + SPAN / 2) * k, R = radius * k;
    for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(N - 1, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(N - 1, cx + R); i++) {
      const d = Math.hypot(i - cx, j - cz) / R;
      if (d >= 1) continue;
      const a = (1 - d * d) ** 2 * power, o = (j * N + i) * 4;
      data[o] += r * a; data[o + 1] += g * a; data[o + 2] += b * a;
    }
  };
  for (const l of lamps) splat(l.x + Math.sin(l.yaw) * 3, l.z + Math.cos(l.yaw) * 3, 15, [1, 0.72, 0.42], 0.95);
  for (const s of signs) splat(s.x, s.z, 13, s.color, 0.6);
  const warm = [1, 0.72, 0.42], cool = [0.55, 0.85, 1], hot = [1, 0.35, 0.2];
  for (const b of env.buildings) for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const len = nx ? b.hz : b.hx;
    for (let t = -len + 3; t <= len - 2; t += 5.5) splat(b.x + nx * (b.hx + 1.4) + nz * t, b.z + nz * (b.hz + 1.4) + nx * t, 8.5, rng() < 0.6 ? warm : rng() < 0.7 ? cool : hot, 0.38);
  }
  // Tall walls close by shut out the sky
  data.forEach((_, o) => { if (o % 4 === 3) data[o] = 1; });
  for (const b of env.buildings) {
    const reach = Math.min(16, 5 + b.h * 0.15), i0 = (b.x - b.hx - reach + SPAN / 2) * k, i1 = (b.x + b.hx + reach + SPAN / 2) * k, j0 = (b.z - b.hz - reach + SPAN / 2) * k, j1 = (b.z + b.hz + reach + SPAN / 2) * k;
    for (let j = Math.max(0, Math.floor(j0)); j < Math.min(N, j1); j++) for (let i = Math.max(0, Math.floor(i0)); i < Math.min(N, i1); i++) {
      const d = Math.hypot(Math.max(0, Math.abs(i / k - SPAN / 2 - b.x) - b.hx), Math.max(0, Math.abs(j / k - SPAN / 2 - b.z) - b.hz));
      data[(j * N + i) * 4 + 3] *= 1 - 0.55 * Math.max(0, 1 - d / reach);
    }
  }
  const t = new DataTexture(Uint16Array.from(data, DataUtils.toHalfFloat), N, N, RGBAFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return { value: t };
}
export const GLOW = `uniform sampler2D cityLight; vec4 groundLight(vec2 p) { return texture2D(cityLight, p / ${SPAN.toFixed(1)} + 0.5); }`;

/** The whole street grid on one plane: lanes, crossings, stop lines, gutters, kerbs and paving, all found from position. */
export function streetFloor(kit, light, { pitch, street, grid }) {
  const m = patch(new MeshStandardMaterial({ roughness: 1 }), 'streets', {
    uniforms: { builtTex: buildingSurfaces(), cityLight: light }, fragmentHead: `${NOISE}${RELIEF}${GLOW}
    float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
    fragment: [['#include <map_fragment>', `
      const float P = ${pitch.toFixed(1)}, S = ${(street / 2).toFixed(1)}, EDGE = ${(grid * pitch + street / 2).toFixed(1)};
      vec3 at = ${WORLD_POS}; float dist = length(vViewPosition); vec2 id = floor(at.xz / P + 0.5), g = at.xz - id * P, ag = abs(g); bool town = max(abs(at.x), abs(at.z)) < EDGE;
      vec4 light = town ? groundLight(at.xz) : vec4(0.10, 0.07, 0.045, 0.7);
      vec4 fine = texture(builtTex, vec3(at.xz * 0.36, 3.0)), wide = texture(builtTex, vec3(at.zx * 0.09, 3.0)); float blot = builtNoise(at.xz * 0.021), slow = builtNoise(at.zx * 0.0067), px = max(max(fwidth(at.x), fwidth(at.z)), 0.002);
      vec3 col = mix(fine.rgb, wide.rgb, 0.4) * (0.55 + 0.5 * blot); float h = fine.a * 0.6 + wide.a * 0.4, rough = 0.86 - 0.12 * blot, gutter = 0.0;
      #define BAND(d, w) smoothstep((w) + px, (w) - px, abs(d))
      if (min(ag.x, ag.y) < S || !town) {
        bool cross = ag.x < S && ag.y < S; vec2 q = ag.x < ag.y ? g : g.yx; float off = q.x, far = abs(q.y); // off: across the street, far: from the crossing
        vec2 cell = floor(vec2(off / 3.4, (ag.x < ag.y ? at.z : at.x) / 11.0)); float pick = hash2(cell + id * 3.0); vec2 f = fract(vec2(off / 3.4, (ag.x < ag.y ? at.z : at.x) / 11.0)); float rim = min(min(f.x, 1.0 - f.x) * 3.4, min(f.y, 1.0 - f.y) * 11.0);
        col *= mix(1.0, pick > 0.9 ? 0.6 : 1.35, step(0.82, pick) * step(0.08, rim)); col *= 1.0 - 0.6 * step(0.82, pick) * smoothstep(0.12, 0.05, rim);
        float crack = smoothstep(0.02, 0.004, abs(builtNoise(at.xz * 0.05) - 0.5)) * smoothstep(0.45, 0.6, slow) * smoothstep(80.0, 25.0, dist); col *= 1.0 - crack * 0.7;
        float wear = smoothstep(0.22, 0.55, fine.a * 0.6 + blot * 0.55), white = 0.0, yellow = 0.0;
        if (!cross && town) {
          float open = step(S + 5.2, far); yellow = (BAND(off - 0.16, 0.06) + BAND(off + 0.16, 0.06)) * open;
          white = BAND(abs(off) - 4.2, 0.06) * step(fract(q.y / 6.0), 0.45) * open + BAND(abs(off) - 7.7, 0.05) * open;
          white += step(S + 0.9, far) * step(far, S + 3.7) * step(fract(off / 1.15), 0.52) * step(abs(off), S - 0.7);
          white += step(S + 4.6, far) * step(far, S + 5.1) * step(0.3, -off * sign(q.y) * (ag.x < ag.y ? 1.0 : -1.0)) * step(abs(off), S - 1.0);
        }
        float paint = clamp(white + yellow, 0.0, 1.0) * wear; col = mix(col, yellow > white ? vec3(0.42, 0.25, 0.035) : vec3(0.44), paint * 0.85); rough = mix(rough, 0.55, paint);
        vec2 hole = vec2(off - 2.2, mod(q.y, 35.0) - 17.0); float lid = smoothstep(0.42 + px, 0.42 - px, length(hole)); col = mix(col, vec3(0.05) * (0.6 + 0.8 * step(0.5, fract(hole.x * 6.0)) * step(0.5, fract(hole.y * 6.0))), lid); rough = mix(rough, 0.5, lid);
        gutter = town ? smoothstep(S - 1.4, S - 0.1, abs(off)) * (cross ? 0.0 : 1.0) : 0.0; col *= 1.0 - gutter * 0.45;
      }
      if (min(ag.x, ag.y) >= S && town) { // pavement: kerb stone, flags, then the plot behind
        vec2 e = P * 0.5 - ag, in0 = ag - S; float edge = min(in0.x, in0.y); vec4 stone = texture(builtTex, vec3(at.xz * 0.3, 0.0)); vec2 flags = at.xz / vec2(1.2, 0.8); flags.x += 0.5 * mod(floor(flags.y), 2.0); vec2 j = abs(fract(flags) - 0.5); float joint = smoothstep(0.46, 0.49, max(j.x, j.y)) * smoothstep(50.0, 12.0, dist);
        float tone = hash2(floor(flags)); col = vec3(0.20, 0.195, 0.19) * (0.45 + stone.r * 1.9) * (0.82 + tone * 0.3); h = stone.a * 0.4 - joint * 0.5; rough = 0.9; col *= 1.0 - joint * 0.5;
        float kerb = smoothstep(0.34 + px, 0.34 - px, edge), face = smoothstep(0.10 + px, 0.10 - px, edge); col = mix(col, vec3(0.36, 0.35, 0.33) * (0.5 + stone.r * 1.7), kerb); col = mix(col, vec3(0.05), face); col *= 1.0 - 0.35 * smoothstep(0.05, 0.0, abs(edge - 0.36));
        float spots = smoothstep(0.62, 0.75, builtNoise(at.xz * 0.35)); col *= 1.0 - spots * 0.25;
      }
      float low = blot * 0.55 + slow * 0.45 + h * 0.1 - gutter * 0.16, pool = smoothstep(0.37, 0.31, low), damp = smoothstep(0.62, 0.4, low);
      col *= 1.0 - damp * 0.4; rough = mix(rough, 0.34, damp * 0.75); rough = mix(rough, 0.05, pool); h = mix(h, 0.3, pool); diffuseColor.rgb = col;`],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.04, 1.0);'],
    ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.035 * smoothstep(40.0, 6.0, dist) * (1.0 - pool));'],
    ['#include <dithering_fragment>', '@\n gl_FragColor.a = 1.0 - max(pool, damp * 0.4);'],
    ['#include <emissivemap_fragment>', '@\n totalEmissiveRadiance += (diffuseColor.rgb + 0.012 + 0.05 * pool) * light.rgb * 1.5;'],
    ['#include <aomap_fragment>', '@\n reflectedLight.indirectDiffuse *= light.a; reflectedLight.indirectSpecular *= mix(1.0, light.a, 0.6);']],
  });
  const mesh = kit.add(new PlaneGeometry(3600, 3600).rotateX(-Math.PI / 2), m);
  mesh.renderOrder = 5;
  return mesh;
}
