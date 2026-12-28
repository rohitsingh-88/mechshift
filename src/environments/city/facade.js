import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { buildingSurfaces, NOISE } from '../shared/roadwork.js';
import { patch, RELIEF, WORLD_POS } from '../shared/shading.js';

const SHOPS = ['NOODLE HOUSE', 'KINETIC CAFE', 'AXLE & SONS', 'NIGHT MARKET', 'VOLT REPAIR', 'ORBIT BOOKS', 'MERIDIAN PHARMACY', 'HELIX HOTEL', 'SIGNAL RECORDS', 'NINE BAKERY', 'TORQUE GYM', 'LUMEN OPTICS', 'CASCADE LAUNDRY', 'SHIFT ARCADE', 'PIER TEA ROOM', 'ATLAS TOOLS'];
/** Two columns of eight shop names, glowing on black. */
function shopSigns() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const ctx = c.getContext('2d'), hues = ['#ffd9a0', '#7fe6ee', '#ff8f6b', '#e9f1ff', '#9df0c4', '#ffc35c', '#ff7f9c', '#a9c4ff'];
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SHOPS.forEach((name, i) => {
    ctx.fillStyle = hues[(i * 5) % 8];
    ctx.font = `${i % 3 ? 700 : 500} 84px "Saira Condensed", sans-serif`;
    ctx.fillText(name, 256 + (i % 2) * 512, 64 + Math.floor(i / 2) * 128, 470);
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * One material for every building. The wall, window frames, glass and the furnished rooms behind it are
 * worked out per pixel from the size of the block being drawn, so windows always fit the wall.
 * Instance colour carries (seed, style, 1 where shops line the street).
 * Styles: 0 concrete, 1 brick, 2 curtain wall, 3 stone with ribbon windows, 4 dark metal fins.
 */
export function facadeMaterial(kit) {
  const signs = shopSigns();
  kit.owned.push(signs);
  return patch(new MeshStandardMaterial({ roughness: 1 }), 'facade', {
    uniforms: { builtTex: buildingSurfaces(), shopTex: { value: signs } },
    vertexHead: 'varying vec3 vIn, vHalf, vFace; varying float vBase;\n',
    vertex: [['#include <begin_vertex>', `@
      vHalf = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vIn = position * vHalf; vBase = instanceMatrix[3].y; vFace = normal;`]],
    fragmentHead: `varying vec3 vIn, vHalf, vFace; varying float vBase; uniform sampler2D shopTex;${NOISE}${RELIEF}
    float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float inside(vec2 p, vec2 lo, vec2 hi, vec2 px) { vec2 a = smoothstep(lo - px, lo + px, p) * (1.0 - smoothstep(hi - px, hi + px, p)); return a.x * a.y; }
    // A furnished box behind the glass: where the sight line meets its walls, floor, ceiling or back
    vec3 room(vec2 p, vec3 size, vec3 r, float id, float shop) {
      vec3 t = vec3(((r.x > 0.0 ? size.x : 0.0) - p.x) / (abs(r.x) < 1e-4 ? 1e-4 : r.x), ((r.y > 0.0 ? size.y : 0.0) - p.y) / (abs(r.y) < 1e-4 ? 1e-4 : r.y), size.z / max(r.z, 1e-3));
      float d = min(t.x, min(t.y, t.z)); vec3 hit = vec3(p, 0.0) + r * d, c; float a = fract(id * 7.3), b = fract(id * 13.7);
      vec3 paint = mix(mix(vec3(0.78, 0.68, 0.55), vec3(0.62, 0.70, 0.76), a), vec3(0.72, 0.45, 0.36), step(0.8, b));
      if (d == t.z) {
        c = paint; vec2 w = hit.xy / size.xy;
        if (shop > 0.5) { vec2 s = vec2(hit.x * 1.6, hit.y * 2.1), k = fract(s); c = mix(vec3(0.16, 0.12, 0.09), mix(vec3(0.8, 0.35, 0.2), vec3(0.25, 0.55, 0.6), hash2(floor(s) + id * 40.0)) * (0.4 + 0.6 * hash2(floor(s * vec2(4.0, 1.0)))), step(0.12, k.x) * step(0.16, k.y) * step(hit.y, 2.6)); }
        else { c = mix(c, vec3(0.22, 0.15, 0.1), step(abs(w.x - 0.2 - a * 0.6), 0.13) * step(w.y, 0.72)); c = mix(c, mix(vec3(0.7, 0.3, 0.15), vec3(0.15, 0.3, 0.45), b), step(abs(w.x - 0.85 + a * 0.55), 0.09) * step(abs(w.y - 0.62), 0.12)); }
      } else if (d == t.y) c = r.y > 0.0 ? vec3(0.85) + step(abs(hit.x - size.x * 0.5), 0.35) * step(abs(hit.z - size.z * 0.4), 0.5) * 2.0 : mix(vec3(0.24, 0.15, 0.09), vec3(0.2), a);
      else c = paint * 0.72;
      // Tables, sofas and counters: a row of low dark shapes half-way in
      float half0 = size.z * 0.42 / max(r.z, 1e-3); if (half0 < d) { vec2 m = p + r.xy * half0; float slot = floor(m.x / 0.9), tall = (0.55 + 0.75 * hash2(vec2(slot, id * 90.0))) * step(0.3, hash2(vec2(slot + 4.0, id * 60.0))); if (m.y < tall && m.x > 0.0 && m.x < size.x) { c = mix(vec3(0.10, 0.075, 0.06), vec3(0.2, 0.22, 0.24), hash2(vec2(slot, id * 30.0))); hit = vec3(m, size.z * 0.42); } }
      vec3 lamp = hit - vec3(size.x * 0.5, size.y - 0.2, size.z * 0.4);
      return c * (0.25 + 1.5 / (1.0 + dot(lamp, lamp) * 0.35));
    }`,
    fragment: [['#include <color_fragment>', `
      vec3 at = ${WORLD_POS}, n0 = normalize(vFace), ray = normalize(at - cameraPosition); float dist = length(vViewPosition);
      float seed = vColor.r, style = floor(vColor.g + 0.5), shops = vColor.b, h = 0.5, rough = 0.85, metal = 0.0; vec3 col, lamp = vec3(0.0);
      bool top = n0.y > 0.5; float fade = smoothstep(75.0, 30.0, dist);
      if (top) { vec4 g = texture(builtTex, vec3(at.xz * 0.3, 3.0)); col = g.rgb * vec3(1.3, 1.3, 1.45); h = g.a; rough = mix(0.9, 0.2, smoothstep(0.45, 0.35, builtNoise(at.xz * 0.05))); }
      else {
        vec3 side = abs(n0.x) > 0.5 ? vec3(0.0, 0.0, -sign(n0.x)) : vec3(sign(n0.z), 0.0, 0.0);
        float W = abs(n0.x) > 0.5 ? vHalf.z : vHalf.x, u = dot(vIn, side) + W, v = vIn.y + vBase, wide = W * 2.0, faceId = dot(n0, vec3(1.0, 0.0, 2.0)) * 3.1 + seed * 71.0;
        vec3 r = vec3(dot(ray, side), ray.y, max(-dot(ray, n0), 0.02)); vec2 px = vec2(max(fwidth(u), 0.004), max(fwidth(v), 0.004));
        float layer = style < 0.5 ? 0.0 : style < 1.5 ? 1.0 : style < 2.5 ? 0.0 : style < 3.5 ? 2.0 : 0.0; vec4 s1 = texture(builtTex, vec3(vec2(u, v) * (style == 1.0 ? 0.42 : 0.2), layer));
        float mean = style == 1.0 ? 0.12 : style == 3.0 ? 0.29 : 0.27, pick = fract(seed * 5.7);
        vec3 tone = style < 0.5 ? mix(vec3(0.24, 0.235, 0.23), vec3(0.33, 0.29, 0.25), pick) : style < 1.5 ? mix(vec3(0.19, 0.092, 0.066), vec3(0.16, 0.115, 0.095), pick) : style < 2.5 ? mix(vec3(0.045, 0.06, 0.08), vec3(0.06, 0.075, 0.07), pick) : style < 3.5 ? mix(vec3(0.36, 0.32, 0.26), vec3(0.26, 0.27, 0.29), pick) : mix(vec3(0.07, 0.075, 0.085), vec3(0.13, 0.09, 0.065), pick);
        col = mix(vec3(1.0), s1.rgb / mean, style == 2.0 || style == 4.0 ? 0.35 : 1.0) * tone; h = s1.a * 0.5; metal = style == 2.0 || style == 4.0 ? 0.5 : 0.0; rough = metal > 0.0 ? 0.45 : 0.88;
        float ground = 4.8 * shops, floorH = 3.6, glass = 0.0, frame = 0.0, lit = 0.0, blind = 0.0; vec2 p, size; vec3 inner = vec3(0.0), tint; float id;
        if (v < ground && shops > 0.5) {
          float n = max(1.0, floor(wide / 6.0 + 0.5)), w = wide / n; float c = floor(u / w); p = vec2(u - c * w, v); size = vec2(w, 3.5); id = hash2(vec2(c, faceId));
          float open = step(0.16, id), door = step(abs(p.x - w * 0.5), 0.95); glass = inside(p, vec2(0.45, mix(0.55, 0.06, door)), vec2(w - 0.45, 3.4), px);
          float mull = min(abs(p.x - w * 0.5 + 0.98), abs(p.x - w * 0.5 - 0.98)); frame = max(1.0 - smoothstep(0.04, 0.04 + px.x, mull), 1.0 - smoothstep(0.03, 0.03 + px.y, abs(p.y - 2.65)));
          col *= 0.7; h = mix(h, 0.2, glass);
          if (open > 0.5 && glass > 0.0) { inner = room(p, vec3(w, 3.5, 5.0), r, id, 1.0) * mix(vec3(1.0, 0.76, 0.48), vec3(0.78, 0.92, 1.0), step(0.62, fract(id * 9.1))); lit = 0.75; }
          else if (open < 0.5) { float slat = 0.5 + 0.5 * sin(v * 40.0); col = mix(col, vec3(0.16, 0.165, 0.17) * (0.75 + 0.35 * slat * fade), glass); h = mix(h, slat * fade, glass); glass = 0.0; }
          float board = inside(p, vec2(0.35, 3.62), vec2(w - 0.35, 4.45), px); vec2 k = vec2((p.x - 0.35) / (w - 0.7), (p.y - 3.62) / 0.83); float which = floor(id * 15.99);
          col = mix(col, vec3(0.018, 0.02, 0.024), board); rough = mix(rough, 0.4, board);
          vec3 word = texture(shopTex, vec2((mod(which, 2.0) + k.x) * 0.5, 1.0 - (floor(which * 0.5) + 1.0 - k.y) / 8.0)).rgb; lamp += word * board * (open > 0.5 ? 1.25 : 0.25);
          lamp += mix(vec3(1.0, 0.36, 0.12), vec3(0.12, 0.75, 0.85), step(0.5, fract(id * 3.3))) * inside(p, vec2(0.35, 3.50), vec2(w - 0.35, 3.58), px) * open * 0.9;
        } else {
          float rise = v - ground, bayW = style < 0.5 ? 3.0 : style < 1.5 ? 2.6 : style < 2.5 ? 1.8 : style < 3.5 ? 4.6 : 2.2, n = max(1.0, floor((wide - 1.0) / bayW)), w = (wide - 1.0) / n, x = u - 0.5;
          float c = clamp(floor(x / w), 0.0, n - 1.0), f = floor(rise / floorH); p = vec2(x - c * w, rise - f * floorH); size = vec2(w, floorH);
          vec2 lo = style < 0.5 ? vec2(0.55, 0.95) : style < 1.5 ? vec2(0.62, 0.9) : style < 2.5 ? vec2(0.05, 0.55) : style < 3.5 ? vec2(0.0, 1.0) : vec2(0.24, 0.35), hi = vec2(w, floorH) - (style < 0.5 ? vec2(0.55, 0.65) : style < 1.5 ? vec2(0.62, 0.6) : style < 2.5 ? vec2(0.05, 0.06) : style < 3.5 ? vec2(0.0, 0.7) : vec2(0.24, 0.12));
          glass = inside(p, lo, hi, px) * step(0.0, x) * step(x, wide - 1.0);
          float mid = style == 3.0 ? min(abs(fract(p.x / 1.53) - 0.5) * 1.53, 9.0) : abs(p.x - w * 0.5); vec2 e = min(p - lo, hi - p); float edge = min(style == 3.0 ? 9.0 : e.x, e.y);
          frame = max(1.0 - smoothstep(0.055, 0.055 + px.x, edge), style == 2.0 ? 0.0 : 1.0 - smoothstep(0.03, 0.03 + px.x, mid)) * smoothstep(0.55, 0.1, px.x);
          float group = style == 2.0 || style == 3.0 ? floor(c / 3.0) : c; id = hash2(vec2(group * 1.7 + f * 31.0, faceId)); float alone = hash2(vec2(c + 9.0, f + faceId));
          lit = step(0.60, id) * (0.35 + 0.65 * alone); blind = step(1.0 - (style == 2.0 ? 0.25 : 0.6) * fract(alone * 5.0), (p.y - lo.y) / (hi.y - lo.y));
          tint = mix(vec3(1.0, 0.70, 0.40), vec3(0.80, 0.90, 1.0), step(style == 2.0 || style == 4.0 ? 0.45 : 0.8, fract(id * 17.0)));
          if (dist < 170.0 && lit * glass * (1.0 - blind) > 0.0) inner = room(p, vec3(w, floorH, 3.6), r, alone, 0.0); vec3 flat0 = vec3(0.50, 0.44, 0.38); inner = mix(inner, flat0, smoothstep(90.0, 170.0, dist)) * tint;
          inner = mix(inner, tint * vec3(0.42, 0.39, 0.34) * (0.85 + 0.15 * sin(p.y * 70.0) * fade), blind);
          // Sills, floor bands, panel joints, fins and the dirt that runs below each window
          float sill = inside(p, vec2(lo.x - 0.12, lo.y - 0.16), vec2(hi.x + 0.12, lo.y), px) * step(style, 1.5), band = style == 3.0 ? 0.0 : (1.0 - smoothstep(0.05, 0.05 + px.y, abs(p.y - 0.12))) * fade;
          float fin = style > 3.5 ? 1.0 - smoothstep(0.12, 0.12 + px.x, min(p.x, w - p.x)) : 0.0; col *= 1.0 + sill * 0.45 + fin * 0.9; col *= 1.0 - band * 0.35; h += sill * 0.6 + fin * 0.7 - band * 0.3;
          float run = builtNoise(vec2(u * 0.3, v * 0.02)) * smoothstep(lo.y, lo.y - 0.9, p.y) * step(lo.x, p.x) * step(p.x, hi.x); col *= 1.0 - run * 0.5 * step(style, 1.5); h = mix(h, 0.1, glass);
        }
        float pane = glass * (1.0 - frame); col = mix(col, vec3(0.05, 0.053, 0.058), glass * frame); col = mix(col, vec3(0.012, 0.016, 0.02), pane); rough = mix(rough, 0.05 + 0.1 * builtNoise(vec2(u, v) * 0.4), pane); metal = mix(metal, 0.0, glass);
        lamp += inner * pane * (lit * 0.62 + 0.012);
        float dirt = builtNoise(vec2(u * 0.09, v * 0.011)); col *= 1.0 - 0.45 * smoothstep(0.45, 0.8, dirt) * (1.0 - glass);
        // Light thrown up from the street, and contact shade where wall meets pavement
        lamp += col * mix(vec3(1.0, 0.62, 0.34), vec3(0.35, 0.65, 0.9), 0.35 * builtNoise(at.xz * 0.01)) * 0.55 * exp(-max(v, 0.0) / 9.0); col *= 0.5 + 0.5 * smoothstep(0.0, 1.6, v);
      }
      diffuseColor.rgb = col;`],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.04, 1.0);'],
    ['#include <metalnessmap_fragment>', 'float metalnessFactor = metal;'],
    ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.05 * fade);'],
    ['#include <emissivemap_fragment>', '@\n totalEmissiveRadiance += lamp;']],
  });
}
