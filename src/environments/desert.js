import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { damp, fbm, makeRng } from '../utils/MathUtils.js';
import { leafMaterial, tuft } from './jungle/plants.js';
import { mountainPortals } from './mountain.js';
import { distantRange, landscape } from './shared/landscape.js';
import { LodField } from './shared/LodField.js';
import { boulder } from './shared/nature.js';
import { addRubber, asphalt, barriers, built, buildingSurfaces, NOISE, roadsideSigns, tunnels } from './shared/roadwork.js';
import { airUniforms, patch, RELIEF, wind, WORLD_POS } from './shared/shading.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), s = new Vector3(), UP = new Vector3(0, 1, 0);

/** Banded sandstone: colour follows height, edges are worn lighter and ledges collect sand. */
const sandstone = (sides) => patch(new MeshStandardMaterial({ roughness: 0.96, side: sides }), 'sandstone', {
  uniforms: { builtTex: buildingSurfaces() }, fragmentHead: NOISE + RELIEF,
  fragment: [['#include <map_fragment>', `
    vec3 at = ${WORLD_POS}, up = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz); vec3 k = abs(up);
    vec2 f = k.y > 0.7 ? at.xz : vec2(k.x > k.z ? at.z : at.x, at.y); vec4 r = mix(texture(builtTex, vec3(f * vec2(0.09, 0.16), 4.0)), texture(builtTex, vec3(f * 0.031, 4.0)), 0.4);
    float wob = builtNoise(at.xz * 0.006) * 5.0, band = builtNoise(vec2(0.3, (at.y + wob) * 0.021)), thin = builtNoise(vec2(0.7, (at.y + wob) * 0.083));
    vec3 col = mix(vec3(0.21, 0.062, 0.026), vec3(0.42, 0.175, 0.075), smoothstep(0.3, 0.65, band)); col = mix(col, vec3(0.50, 0.29, 0.155), smoothstep(0.62, 0.72, thin) * 0.7);
    col *= 0.5 + r.a * 0.85; col = mix(col, vec3(0.42, 0.215, 0.09), smoothstep(0.72, 0.92, up.y + (r.a - 0.5) * 0.2));
    float h = r.a * 0.7 + smoothstep(0.55, 0.7, thin) * 0.5; diffuseColor.rgb = col;`],
  ['#include <normal_fragment_maps>', 'normal = relief(-vViewPosition, normal, h, 0.22 * smoothstep(140.0, 20.0, length(vViewPosition)));']],
});

/** Mesa with ledges, gullies and a talus skirt, one unit high and wide. */
function mesa(seed) {
  const N = 40, H = 18, pos = [], idx = [];
  for (let j = 0; j <= H; j++) for (let i = 0; i <= N; i++) {
    const t = j / H, a = ((i % N) / N) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), ledge = Math.floor(t * 5 + fbm(x + seed, z, 2)) / 5;
    let r = 0.98 - ledge * 0.24 + (fbm(x * 2.2 + seed, z * 2.2 + t * 0.6, 4) - 0.5) * 0.42 + Math.max(0, 0.22 - t) * 1.1;
    r *= t > 0.985 ? 0.02 : 1;
    pos.push(x * r, Math.min(1, t * 1.02) + (t > 0.9 ? (fbm(x * 3, z * 3 + seed, 2) - 0.5) * 0.05 : 0), z * r);
    if (i < N && j < H) { const o = j * (N + 1) + i; idx.push(o, o + N + 1, o + 1, o + 1, o + N + 1, o + N + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const box = (w, h, d, x, y, z) => new BoxGeometry(w, h, d).translate(x, y, z);
const beam = (a, b, r) => { const d = new Vector3().subVectors(b, a), l = d.length(); return new CylinderGeometry(r, r, l, 5).applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); };
const RUINS = {
  derrick() {
    const g = [], at = (k, y) => { const r = 3.4 * (1 - y / 30); return new Vector3([r, r, -r, -r][k], y, [r, -r, -r, r][k]); };
    for (let k = 0; k < 4; k++) { g.push(beam(at(k, 0), at(k, 25), 0.17)); for (let y = 0; y < 24; y += 4) g.push(beam(at(k, y), at((k + 1) % 4, y + 4), 0.07), beam(at(k, y + 4), at((k + 1) % 4, y + 4), 0.08)); }
    g.push(box(2, 1.2, 2, 0, 25.6, 0), box(5.4, 0.3, 5.4, 0, 2.2, 0), box(1.6, 1.8, 2.6, 1.4, 3.2, 0));
    return g;
  },
  tank: () => [new CylinderGeometry(4.6, 4.6, 6, 26).translate(0, 3.6, 0), new CylinderGeometry(1, 4.75, 1.1, 26).translate(0, 7.1, 0), ...[1.4, 3.4, 5.4].map((y) => new CylinderGeometry(4.7, 4.7, 0.16, 26).translate(0, y, 0)), box(0.5, 7, 0.1, 4.7, 3.6, 0), new CylinderGeometry(0.22, 0.22, 9, 8).rotateZ(Math.PI / 2).translate(6, 1.2, 1.4)],
  shed() {
    const g = [box(8, 3.6, 0.2, 0, 2, 3), box(8, 3.6, 0.2, 0, 2, -3), box(0.2, 3.6, 6, -4, 2, 0), box(0.2, 3.6, 1.8, 4, 2, 2.1), box(0.2, 3.6, 1.6, 4, 2, -2.2)];
    for (const k of [1, -1]) g.push(new BoxGeometry(8.6, 0.12, 3.7).rotateX(k * 0.42).translate(0, 4.4, k * 1.6));
    for (let x = -3.6; x <= 3.6; x += 0.9) for (const z of [3.12, -3.12]) g.push(box(0.12, 3.6, 0.06, x, 2, z));
    return g;
  },
};

export function buildDesert(kit) {
  const { env, scene, quality, sunDir } = kit, { look } = env, storm = { value: 0 };
  landscape(kit, 'dunes', `
    float big = builtNoise(at.xz * 0.006), mid = builtNoise(at.zx * 0.03);
    vec4 grit = land(at.xz, 5.0); float bend = big * 26.0 + mid * 5.0;
    float wave = dot(at.xz, vec2(2.6, 1.95)) + bend; float ripple = 0.5 + 0.5 * sin(wave + 0.5 * sin(wave * 0.5 + at.x * 0.3)); ripple *= smoothstep(95.0, 25.0, dist);
    float loose = smoothstep(0.30, 0.52, big * 0.7 + mid * 0.3);
    vec3 sand = mix(vec3(0.36, 0.165, 0.062), vec3(0.50, 0.265, 0.115), big) * (0.88 + 0.24 * mid) * (0.9 + 0.13 * ripple);
    vec3 pan = grit.rgb * vec3(1.35, 1.0, 0.75);
    col = mix(pan, sand, loose); h = mix(grit.a * 0.8, ripple * 0.55 + grit.a * 0.12, loose);
    vec4 rock = cliff(at, up); float steep = smoothstep(0.80, 0.62, up.y); col = mix(col, rock.rgb * vec3(1.3, 0.8, 0.5), steep); h = mix(h, rock.a, steep);`, {}, 0.05);
  const road = kit.roadSurface(asphalt({ name: 'desert', width: env.track.width, lanes: 4, centre: true, wet: 0, dust: 0xb89a58, dusty: 0.6, line: 0xcfc7b4 }));
  addRubber(road.geometry, env.track);
  road.renderOrder = 4;

  const rock = sandstone(0);
  for (const k of [0, 1, 2, 3]) kit.instanced(mesa(k * 5.3 + 1), rock, env.mesas.filter((_, i) => i % 4 === k), (m) => m4.compose(v.set(m.x, m.y - 2, m.z), q.setFromAxisAngle(UP, m.yaw), s.set(m.r * 1.12, m.h + 2, m.r * 1.12)));
  for (const k of [0, 1]) {
    const field = new LodField(scene, env.rocks.filter((_, i) => i % 2 === k), [[50, 3], [180, 2], [700, 1]].map(([to, d]) => ({ to, parts: [{ geometry: boulder(d, 2.7 + k * 3), material: rock, cast: d > 1 }] })));
    kit.updaters.push((dt, t, at, camera) => field.update(camera));
  }
  const dry = wind(leafMaterial(sunDir, quality.samples >= 4, 0xd9ad63), kit.time, 1.3);
  const shrubs = new LodField(scene, env.shrubs, [{ to: 150, parts: [{ geometry: tuft(), material: dry, cast: false }] }], 1);
  kit.updaters.push((dt, t, at, camera) => shrubs.update(camera));
  const rust = built({ color: 0xb06c43, metalness: 0.25, roughness: 0.85, side: 2 }, 5, 0.22, { grime: 0.9 });
  for (const kind of Object.keys(RUINS)) {
    const list = env.derricks.filter((d) => d.kind === kind);
    if (list.length) kit.instanced(mergeGeometries(RUINS[kind]()), rust, list, (d) => m4.compose(v.set(d.x, d.y, d.z), q.setFromAxisAngle(UP, d.yaw), s.setScalar(0.95 + d.seed * 0.15)));
  }
  distantRange(kit, { radius: 1080, height: 150, color: 0x8a4a2c, seed: 7, ridge: 0.7 });
  distantRange(kit, { radius: 1650, height: 290, color: 0x7d5a4c, seed: 21 });

  barriers(kit);
  tunnels(kit, { hull: true, lining: 0xb08c68 });
  mountainPortals(kit, sandstone(2));
  roadsideSigns(kit, { boards: 4 });
  kit.gantry('EMBER DUNES');

  const calm = { density: 0.0007, mist: 0.0014 }, air = airUniforms({ color: look.fog.color, sun: 0xffb56a, sunDir, ...calm, height: 26, clear: 40 });
  blowingSand(kit, storm);
  kit.updaters.push((dt) => { // the storm rolls in and out with the simulation
    storm.value = damp(storm.value, env.storm, 0.7, dt);
    air.airLayer.value.set(calm.density + storm.value * 0.013, calm.mist + storm.value * 0.01, 26, 40 * (1 - storm.value) + 6);
  });
  kit.air = air;
}

/** Sand streaming over the road: a few threads in calm weather, sheets of it in a storm. */
function blowingSand(kit, storm) {
  const n = Math.round(1500 * kit.quality.particles), rng = makeRng(4), g = new BoxGeometry(1, 1, 1);
  const mesh = new InstancedMesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time: kit.time, storm, tint: { value: new Color(0xe0ae72) } },
    vertexShader: `uniform float time, storm; varying float a; varying vec2 k;
      void main(){ vec3 seed = instanceMatrix[3].xyz; vec3 size = vec3(60.0, 13.0, 60.0); float speed = 16.0 + seed.x * 12.0 + storm * 16.0;
        vec3 p = seed * size + vec3(0.8, 0.0, 0.6) * time * speed; p.y = seed.y * seed.y * size.y * (0.18 + storm * 0.82) + sin(time * 1.7 + seed.z * 40.0) * 0.3;
        p.xz = mod(p.xz - cameraPosition.xz, size.xz) - size.xz * 0.5 + cameraPosition.xz; p.y += cameraPosition.y - 2.4;
        vec3 dir = vec3(0.8, 0.0, 0.6), to = normalize(p - cameraPosition), side = normalize(cross(dir, to)); float d = distance(p, cameraPosition);
        k = position.xy * 2.0; a = (step(seed.z, 0.12 + storm) * (0.1 + storm * 0.2)) * smoothstep(30.0, 16.0, d) * smoothstep(1.5, 5.0, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + dir * position.x * (1.6 + storm * 2.2) + side * position.y * (0.05 + storm * 0.09), 1.0); }`,
    fragmentShader: 'uniform vec3 tint; varying float a; varying vec2 k; void main(){ gl_FragColor = vec4(tint, a * (1.0 - k.x * k.x) * (1.0 - k.y * k.y)); }',
  }), n);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, m4.makeTranslation(rng(), rng(), rng()));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.layers.set(1);
  kit.scene.add(mesh);
}
