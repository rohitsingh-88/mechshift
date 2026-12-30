import { Matrix4, Quaternion, Vector3 } from 'three';
import { fbm } from '../utils/MathUtils.js';
import { plantMaterials, plantModel } from './jungle/plants.js';
import { distantRange, landscape } from './shared/landscape.js';
import { LodField } from './shared/LodField.js';
import { boulder, groundCover } from './shared/nature.js';
import { addRubber, asphalt, barriers, bridges, brokenEdges, built, roadsideSigns, tunnels } from './shared/roadwork.js';
import { airUniforms } from './shared/shading.js';

/** High mountain circuit: alpine meadow, scree, layered cliffs and snow above the tree line. */
export function buildMountain(kit) {
  const { env, scene, quality, sunDir } = kit, { look } = env;
  landscape(kit, 'alpine', `
    float big = evenNoise(at.xz * 0.0022), mid = evenNoise(at.zx * 0.0094), spot = evenNoise(at.xz * 0.041), steep = smoothstep(0.86, 0.68, up.y + (mid - 0.5) * 0.12);
    // Meadow: greener in the hollows, straw-coloured where it dries out
    vec4 grass = land(at.xz, 6.0); grass.rgb *= mix(vec3(0.95, 1.12, 0.6), vec3(1.7, 1.42, 0.78), clamp(big * 0.6 + spot * 0.5, 0.0, 1.0)) * (0.7 + mid * 0.6);
    vec4 scree = land(at.xz, 5.0); float grey = dot(scree.rgb, vec3(0.333)); scree.rgb = mix(vec3(grey), scree.rgb, 0.45) * mix(vec3(0.85, 0.82, 0.74), vec3(1.25, 1.22, 1.16), spot);
    vec4 rock = cliff(at, up), rock2 = cliff(at * 0.27 + 7.0, up); float side = at.x * 0.8 + at.z * 0.6;
    // Rock in beds, with ledges that catch light and clefts that hold shade
    float broken = evenNoise(vec2(side, at.y * 1.6) * 0.0075), split = evenNoise(vec2(side, at.y * 0.22) * 0.011), beds = evenNoise(vec2(side * 0.0009, at.y * 0.017 + broken * 0.02)), block = evenNoise(vec2(side * 0.7, at.y * 1.1) * 0.028);
    float cleft = clamp(smoothstep(0.13, 0.0, abs(split - 0.5)) * 0.8 + smoothstep(0.1, 0.0, abs(broken - 0.5)) * 0.55, 0.0, 1.0);
    rock.rgb = mix(rock.rgb, rock2.rgb, 0.5) * mix(vec3(0.62, 0.62, 0.66), vec3(1.42, 1.34, 1.2), beds) * (0.62 + 0.76 * block) * (1.0 - cleft * 0.68);
    rock.a = rock.a * 0.3 + rock2.a * 0.25 + beds * 0.3 + block * 0.45 - cleft * 0.6;
    float bare = clamp(smoothstep(0.7, 0.9, big * 0.5 + mid * 0.5) * 0.85 + smoothstep(0.9, 0.78, up.y + (spot - 0.5) * 0.1), 0.0, 1.0);
    col = blendLand(grass, scree, bare, h); col = blendLand(vec4(col, h), rock, steep, h);
    float snow = smoothstep(92.0, 108.0, at.y + mid * 26.0) * smoothstep(0.6, 0.82, up.y + (mid - 0.5) * 0.2);
    col = mix(col, vec3(0.78, 0.83, 0.9) * (0.88 + 0.16 * mid), snow); h = mix(h, 0.5 + mid * 0.2, snow); rough = mix(0.95, 0.72, snow);
    float shore = smoothstep(1.2, -2.0, at.y); col *= 1.0 - shore * 0.45;`, {}, 0.14);
  const road = kit.roadSurface(asphalt({ name: 'mountain', width: env.track.width, lanes: 4, centre: true, wet: 0.2, dust: 0x8a8a84, dusty: 0.3 }));
  addRubber(road.geometry, env.track);
  road.renderOrder = 4;
  kit.water(-3, 720, 0x1f4a5e);

  const mats = plantMaterials(kit.time, sunDir, quality.samples >= 4), far = quality.trees * 0.3;
  for (const kind of ['pine', 'oak', 'birch']) {
    const field = new LodField(scene, env.trees.filter((t) => t.kind === kind).map((t) => ({ ...t, yaw: (t.x * 7 + t.z) % 6.28 })), plantModel(kind).map((g, i) => ({
      to: [30 + far * 0.3, 90 + far, 900][i],
      parts: [{ geometry: g.wood, material: mats.wood, depth: mats.woodDepth, cast: i < 2 }, { geometry: g.leaves, material: mats.leaf, depth: mats.depth, cast: i < 2 }],
    })));
    kit.updaters.push((dt, t, at, camera) => field.update(camera));
  }
  kit.owned.push(mats.depth, mats.woodDepth);
  groundCover(kit, { grows: (x, z, y, shade, roll) => y > 2 && y < 96 && fbm(x * 0.05, z * 0.05, 2) > 0.2 + roll * 0.25, herbs: 0.3, color: 0xe4d29a, density: 1.15, size: () => 0.8 });

  const stone = built({ color: 0xc4b8a8, roughness: 0.95 }, 4, 0.16, { grime: 0.6 });
  for (const [list, seed, sink] of [[env.rocks, 1.9, 0.1], [env.crags, 4.2]]) for (const k of [0, 1]) {
    const field = new LodField(scene, list.filter((_, i) => i % 2 === k).map((r) => ({ ...r, y: list === env.crags ? footing(env, r) : Math.min(footing(env, r), r.y + r.scale * sink) })),
      [[60, list === env.crags ? 4 : 3], [220, 2], [900, 1]].map(([to, d]) => ({ to, parts: [{ geometry: boulder(d, seed + k), material: stone, cast: d > 1 }] })));
    kit.updaters.push((dt, t, at, camera) => field.update(camera));
  }
  distantRange(kit, { radius: 1050, height: 260, color: 0x5d574e, cap: 0xe8edf4, capLine: 0.66, seed: 3 });
  distantRange(kit, { radius: 1600, height: 470, color: 0x575a63, cap: 0xf0f4fa, capLine: 0.56, seed: 11 });

  barriers(kit);
  bridges(kit, { suspension: true, color: 0x8b3f2c });
  brokenEdges(kit);
  tunnels(kit, { hull: true, lining: 0xa39c92 });
  mountainPortals(kit, built({ color: 0xa89c8c, side: 2 }, 4, 0.12, { grime: 0.5 }));
  roadsideSigns(kit, {});
  kit.gantry('TITAN HIGHWAY');
  kit.air = airUniforms(
   { color: look.fog.color, sun: 0xffc98a, sunDir, density: 0.00085, mist: 0.0022, height: 16, clear: 40 });
}

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), UP = new Vector3(0, 1, 0);
/** Height that leaves no side of a big rock hanging clear of a slope. */
function footing(env, { x, z, scale }) {
  let low = Infinity;
  for (let a = 0; a < 6.2; a += 0.785) low = Math.min(low, env.groundAt(x + Math.cos(a) * scale, z + Math.sin(a) * scale));
  return low + scale * 0.25;
}
/** Heaped rock over each tunnel where the hillside is lower than the lining. */
export function mountainPortals(kit, material) {
  const { track, env } = kit, w = track.half + 0.75, stones = [];
  for (const z of track.zones.filter((o) => o.type === 'tunnel')) {
    const n = 21, shape = (s) => {
      const end = Math.min(1, (s - z.from + 3) / 14, (z.to - s + 3) / 14);
      return Array.from({ length: n }, (_, i) => {
        const a = (i / (n - 1)) * Math.PI, k = 0.8 + fbm(s * 0.06 + i * 0.5, i * 0.7, 3) * 0.55, r = w + 2.2 + 11 * end * k, t = 9.9 + 8 * end * k;
        return [Math.cos(a) * r, Math.sin(a) ** 0.7 * t - 5 * (1 - Math.sin(a))];
      });
    };
    kit.add(kit.sweep(z.from + 0.3, z.to - 0.3, shape, 4), material, { cast: true });
    for (const s of [z.from + 1.5, z.to - 1.5]) for (let i = 0; i < 26; i++) {
      const a = (i / 25) * Math.PI, r = w + 3.6 + ((i * 7) % 5) * 0.6, p = track.pointAt(s, Math.cos(a) * r);
      stones.push({ x: p.x, y: Math.max(p.y + Math.sin(a) ** 0.7 * 11.2 - 1.6 * (1 - Math.sin(a)), env.groundAt(p.x, p.z)), z: p.z, k: 1.5 + ((i * 13) % 7) * 0.2, yaw: i });
    }
  }
  if (stones.length) kit.instanced(boulder(2, 7), material, stones, (o) => m4.compose(v.set(o.x, o.y, o.z), q.setFromAxisAngle(UP, o.yaw), new Vector3().setScalar(o.k)));
}
