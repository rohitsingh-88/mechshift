import { DataTexture, Float32BufferAttribute, BufferGeometry, LinearFilter, MeshStandardMaterial } from 'three';
import { clamp, smoothstep } from '../../utils/MathUtils.js';
import { patch, RELIEF, WORLD_POS } from '../shared/shading.js';
import { surfaceArray } from '../shared/surfaces.js';

const N = 384;
const CROWN = { giant: 7.6, broad: 3.9, slim: 2.7, palm: 3.4 };

/** World map used by the ground, water and plants: canopy cover, wetness, distance to the trail and height. */
export class GroundMap {
  constructor(env) {
    const size = (this.size = env.terrain.size), step = size / N, { track } = env;
    this.canopy = new Float32Array(N * N);
    this.wet = new Float32Array(N * N);
    const trail = new Float32Array(N * N).fill(99);
    const splat = (x, z, r, fn) => {
      const i0 = Math.max(0, Math.floor((x - r + size / 2) / step)), i1 = Math.min(N - 1, Math.ceil((x + r + size / 2) / step));
      const j0 = Math.max(0, Math.floor((z - r + size / 2) / step)), j1 = Math.min(N - 1, Math.ceil((z + r + size / 2) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, Math.hypot((i + 0.5) * step - size / 2 - x, (j + 0.5) * step - size / 2 - z));
    };
    for (const t of env.trees) {
      const r = CROWN[t.kind] * t.scale;
      if (r) splat(t.x, t.z, r + step, (k, d) => { this.canopy[k] = Math.min(1, this.canopy[k] + smoothstep(r + step, r * 0.4, d) * 0.7); });
    }
    for (let i = 0; i < track.count; i++) {
      const mud = track.zoneAt(i * track.spacing, 'mud');
      splat(track.px[i], track.pz[i], 18, (k, d) => {
        trail[k] = Math.min(trail[k], d);
        if (mud) this.wet[k] = Math.max(this.wet[k], smoothstep(14, 5, d));
      });
    }
    const data = new Uint8Array(N * N * 4);
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
      const h = env.groundAt((i + 0.5) * step - size / 2, (j + 0.5) * step - size / 2);
      this.wet[k] = Math.max(this.wet[k], smoothstep(2.6, 0.2, h));
      data[k * 4] = this.canopy[k] * 255;
      data[k * 4 + 1] = this.wet[k] * 255;
      data[k * 4 + 2] = clamp(1 - (trail[k] - track.half) / 11, 0, 1) * 255;
      data[k * 4 + 3] = clamp((h + 4) / 8, 0, 1) * 255;
    }
    this.texture = new DataTexture(data, N, N);
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }
  at(list, x, z) {
    const i = clamp(Math.floor((x / this.size + 0.5) * N), 0, N - 1), j = clamp(Math.floor((z / this.size + 0.5) * N), 0, N - 1);
    return list[j * N + i];
  }
}

/** Forest floor: leaf litter, moss, mud, rock and trail dirt, blended by where each belongs. */
export const GROUND = `
uniform sampler2DArray groundTex; uniform sampler2D groundMap; uniform float groundSize;
bool groundFar = false;
struct Ground { vec3 color; float rough; float height; float shade; };
vec4 groundMask(vec2 xz) { return texture2D(groundMap, xz / groundSize + 0.5); }
vec4 groundLayer(vec2 p, float l) {
  vec4 a = texture(groundTex, vec3(p * 0.27, l));
  if (groundFar) return a;
  vec4 b = texture(groundTex, vec3(p.yx * 0.071 + 0.31, l));
  return vec4(mix(a.rgb, b.rgb, 0.35), mix(a.a, b.a, 0.25));
}
Ground groundAt(vec3 p, vec3 n, float road) {
  vec4 m = groundMask(p.xz); groundFar = distance(p, cameraPosition) > 45.0;
  vec2 q = p.xz + p.y * 0.7;
  float big = texture(groundTex, vec3(p.xz * 0.017, 1.0)).a, mid = texture(groundTex, vec3(p.zx * 0.06, 0.0)).a;
  float steep = smoothstep(0.86, 0.66, n.y + (mid - 0.5) * 0.18) * (1.0 - road);
  float mud = clamp(m.g * 1.25 - 0.1 + (mid - 0.5) * 0.4, 0.0, 1.0);
  float trail = max(road, smoothstep(0.86, 1.0, m.b + (mid - 0.5) * 0.3));
  float litter = smoothstep(0.15, 0.6, m.r + (big - 0.5) * 0.9);
  float w[5];
  w[0] = litter; w[1] = 1.0 - litter * 0.8; w[2] = mud * 1.7; w[3] = steep * 2.6; w[4] = trail * 2.4 * (1.0 - mud * 0.6);
  w[0] *= 1.0 - trail; w[1] *= 1.0 - trail;
  vec4 t[5]; float top = 0.0;
  for (int i = 0; i < 5; i++) { t[i] = w[i] > 0.1 ? groundLayer(q, float(i)) : vec4(0.0); if (w[i] > 0.1) { t[i].a = t[i].a * 0.7 + w[i]; top = max(top, t[i].a); } }
  vec3 c = vec3(0.0); float sum = 0.0, h = 0.0;
  for (int i = 0; i < 5; i++) { float k = max(0.0, t[i].a - top + 0.32); c += t[i].rgb * k; h += (t[i].a - w[i]) / 0.7 * k; sum += k; }
  Ground g; g.color = c / sum; g.height = h / sum;
  g.color *= 0.78 + 0.5 * big;
  float wet = clamp(mud * 1.2, 0.0, 1.0), pool = smoothstep(0.45, 0.2, g.height + (1.0 - wet) * 0.8 + (mid - 0.5) * 0.5) * smoothstep(0.9, 0.98, n.y);
  g.color *= 1.0 - 0.42 * wet; g.color = mix(g.color, g.color * 0.55, pool);
  g.rough = mix(mix(0.96, 0.55, wet), 0.12, pool);
  g.height = mix(g.height, 0.25, pool);
  g.shade = m.r;
  return g;
}`;

export function groundUniforms(map) {
  return { groundTex: { value: surfaceArray(['litter', 'moss', 'mud', 'rock', 'dirt']) }, groundMap: { value: map.texture }, groundSize: { value: map.size } };
}

/** Beyond the shadow map, sunlight is filtered by the canopy map instead, broken into flecks. */
const FILTER = `@
  { float away = smoothstep(48.0, 68.0, length(vViewPosition.xyz));
    float fleck = smoothstep(0.35, 0.75, texture(groundTex, vec3(at.xz * 0.045, 0.0)).a);
    reflectedLight.directDiffuse *= 1.0 - away * soil.shade * (0.85 - fleck * 0.5);
    reflectedLight.indirectDiffuse *= 1.0 - soil.shade * 0.34; }`;

export function groundMaterial(uniforms, road) {
  const m = new MeshStandardMaterial({ roughness: 1 });
  if (road) m.defines = { ...m.defines, USE_UV: '' };
  return patch(m, road ? 'trail' : 'soil', {
    uniforms, fragmentHead: GROUND + RELIEF,
    fragment: [
      ['#include <map_fragment>', `
        vec3 at = ${WORLD_POS}; vec3 faceN = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
        ${road ? `float u = abs(vUv.x - 0.5) * 2.0, rut = exp(-pow((u - 0.3) / 0.13, 2.0));
        Ground soil = groundAt(at, faceN, smoothstep(1.06, 0.72, u + (texture(groundTex, vec3(at.xz * 0.11, 0.0)).a - 0.5) * 0.35));
        soil.color *= 1.0 - rut * 0.24; soil.height -= rut * 0.25;` : 'Ground soil = groundAt(at, faceN, 0.0);'}
        diffuseColor.rgb *= soil.color;`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = soil.rough;'],
      ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, soil.height, 0.09 * smoothstep(60.0, 12.0, length(vViewPosition)));'],
      ['#include <lights_fragment_end>', FILTER],
    ],
  });
}

/** Mossy, damp stone for boulders, fallen logs and ruins. */
export function mossy(material, uniforms, name, amount = 1) {
  return patch(material, `mossy-${name}`, {
    uniforms, fragmentHead: GROUND + RELIEF,
    fragment: [
      ['#include <map_fragment>', `
        vec3 at = ${WORLD_POS}; vec3 up = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
        vec2 q = abs(up.y) > 0.6 ? at.xz : vec2(at.x + at.z, at.y);
        vec4 rock = groundLayer(q * 1.4, ${name === 'log' ? '0.0' : '3.0'}), green = groundLayer(at.xz * 1.6, 1.0);
        float wetness = groundMask(at.xz).g, moss = smoothstep(0.45, 0.75, up.y * 0.62 + green.a * 0.45 + (1.0 - rock.a) * 0.15 - ${(0.18 / amount).toFixed(2)});
        diffuseColor.rgb *= mix(rock.rgb * 1.6, green.rgb * 1.4, moss) * (1.0 - wetness * 0.35);`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.42, wetness * (1.0 - moss) * 0.7);'],
      ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, mix(rock.a, green.a, moss), 0.1 * smoothstep(50.0, 10.0, length(vViewPosition)));'],
    ],
  });
}

export function terrainGeometry(env) {
  const { positions, indices } = env.terrainMesh(), g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex([...indices]);
  g.computeVertexNormals();
  return g;
}
