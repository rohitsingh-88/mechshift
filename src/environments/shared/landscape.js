import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { clamp, fbm } from '../../utils/MathUtils.js';
import { buildingSurfaces, NOISE } from './roadwork.js';
import { patch, RELIEF, WORLD_POS } from './shading.js';

/** Helpers for ground shaders: layered samples, and rock projected onto cliffs with its strata. */
const LAND = `
bool landFar = false;
vec4 land(vec2 p, float l) { vec4 a = texture(builtTex, vec3(p * 0.23, l)); if (landFar) return a; vec4 b = texture(builtTex, vec3(p.yx * 0.057 + 0.3, l)); return vec4(mix(a.rgb, b.rgb, 0.4), mix(a.a, b.a, 0.3)); }
vec4 cliff(vec3 p, vec3 n) { vec3 k = abs(n); vec4 side = k.x > k.z ? land(p.zy * vec2(0.6, 1.0), 4.0) : land(p.xy * vec2(0.6, 1.0), 4.0); vec4 top = land(p.xz * 0.7, 4.0); return mix(side, top, smoothstep(0.55, 0.85, k.y)); }
vec3 blendLand(vec4 a, vec4 b, float t, inout float h) { float ha = a.a + (1.0 - t) * 1.4, hb = b.a + t * 1.4, m = max(ha, hb) - 0.28; float wa = max(ha - m, 0.0), wb = max(hb - m, 0.0); h = (a.a * wa + b.a * wb) / (wa + wb); return (a.rgb * wa + b.rgb * wb) / (wa + wb); }`;

/**
 * Terrain mesh with a per-pixel ground shader. `code` reads `at`, `up` (surface normal) and `dist`,
 * and sets `col`, `h` (relief) and `rough`. Hills cast long shadows worked out once at load.
 */
export function landscape(kit, name, code, uniforms = {}, relief = 0.08) {
  const { env, sunDir } = kit, { positions, indices } = env.terrainMesh(), g = new BufferGeometry(), n = positions.length / 3, lit = new Float32Array(n);
  const top = env.terrain.data.reduce((a, b) => Math.max(a, b), 0);
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    let open = 1;
    for (let d = 14; d < 420 && open > 0; d *= 1.28) {
      const ray = y + sunDir.y * d;
      if (ray > top) break;
      open = Math.min(open, clamp((ray - env.groundAt(x + sunDir.x * d, z + sunDir.z * d)) / (d * 0.05) + 0.5, 0, 1));
    }
    lit[i] = open;
  }
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('lit', new Float32BufferAttribute(lit, 1));
  g.setIndex([...indices]);
  g.computeVertexNormals();
  const m = patch(new MeshStandardMaterial({ roughness: 1 }), `land-${name}`, {
    uniforms: { builtTex: buildingSurfaces(), ...uniforms },
    vertexHead: 'attribute float lit; varying float vLit;\n', vertex: [['#include <begin_vertex>', '@\n vLit = lit;']],
    fragmentHead: `varying float vLit;${NOISE}${LAND}${RELIEF}`,
    fragment: [
      ['#include <map_fragment>', `
        vec3 at = ${WORLD_POS}, up = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz); float dist = length(vViewPosition), h = 0.5, rough = 0.95; landFar = dist > 90.0;
        vec3 col; ${code}
        diffuseColor.rgb = col;`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = rough;'],
      ['#include <normal_fragment_maps>', `normal = relief(-vViewPosition, normal, h, ${relief.toFixed(3)} * smoothstep(110.0, 14.0, dist));`],
      ['#include <lights_fragment_end>', '@\n reflectedLight.directDiffuse *= vLit; reflectedLight.directSpecular *= vLit;'],
    ],
  });
  const mesh = kit.add(g, m);
  mesh.renderOrder = 5;
  return mesh;
}

/** Ranges on the horizon: rings of ridged noise cut by gullies, with snow lying where it is not too steep. */
export function distantRange(kit, { radius, height, color, cap, capLine = 2, seed = 0, ridge = 1, base = -20 }) {
  const N = 640, R = 22, pos = [], col = [], idx = [], linear = (c) => [16, 8, 0].map((s) => (((c >> s) & 255) / 255) ** 2.2), rock = linear(color), snow = linear(cap ?? color);
  const crest = (x, z, f) => 1 - Math.abs(fbm(x * f + seed, z * f + seed, 4) * 2 - 1);
  for (let i = 0; i <= N; i++) for (let j = 0; j < R; j++) {
    const a = ((i % N) / N) * Math.PI * 2, t = j / (R - 1), r = radius * (0.86 + t * 0.34), x = Math.sin(a) * r, z = Math.cos(a) * r;
    const big = 1 - (1 - crest(x, z, 0.0021)) * ridge, gully = crest(x, z, 0.0085), fine = crest(x, z, 0.03);
    const rise = Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5), cut = (gully - 0.75) * 0.42 + (fine - 0.75) * 0.13;
    const y = base + rise * height * (big * (0.75 + 0.5 * fbm(x * 0.0009, z * 0.0009 + seed, 2)) + cut * ridge);
    pos.push(x, y, z);
    const k = clamp((y / height - capLine) * 7 + (gully - 0.72) * 5 + (fine - 0.75) * 3, 0, 1), s = 0.55 + 0.6 * gully * fine + 0.25 * fbm(x * 0.02, y * 0.06 + z * 0.02, 2);
    col.push(...rock.map((v, q) => v * s + (snow[q] - v * s) * k));
    if (i < N && j < R - 1) { const o = i * R + j; idx.push(o, o + 1, o + R, o + 1, o + R + 1, o + R); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: 2 }));
  mesh.renderOrder = 6;
  kit.scene.add(mesh);
}
