import {
  BackSide, BoxGeometry, BufferGeometry, Color, ConeGeometry, CustomBlending, CylinderGeometry, DirectionalLight, DoubleSide, Euler,
  Float32BufferAttribute, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OneFactor, PlaneGeometry, PMREMGenerator, Quaternion, Scene, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3, ZeroFactor,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bannerTexture, checkerTexture, facade, grainNormal, lumpNormal, roadTexture, signAtlas, SIGN_WORDS } from '../core/textures.js';
import { clamp, fbm, makeRng, noise2, smoothstep } from '../utils/MathUtils.js';
import { Environment } from './Environment.js';
import { Cars } from './shared/cars.js';
import { bakeClouds } from './shared/clouds.js';
import { LodField } from './shared/LodField.js';
import { LooseObjects } from './shared/loose.js';
import { lampPost } from './shared/roadwork.js';
import { applyAtmosphere } from './shared/shading.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), one = new Vector3(1, 1, 1);
const UP = new Vector3(0, 1, 0);

/** Collects boxes and quads into one geometry with metre-based texture coordinates. */
class Batch {
  pos = []; uv = []; nor = [];
  quad(a, b, c, d, uv) {
    const n = v.crossVectors(new Vector3().subVectors(b, a), new Vector3().subVectors(d, a)).normalize();
    for (const [p, t] of [[a, 0], [b, 1], [c, 2], [a, 0], [c, 2], [d, 3]]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(uv[t][0], uv[t][1]);
    }
  }
  /** Upright box without a base. du, dv: metres per texture repeat. */
  box(x, y0, z, hx, h, hz, du = 16, dv = 28, off = 0, roof = true) {
    const P = (sx, y, sz) => new Vector3(x + sx * hx, y, z + sz * hz), y1 = y0 + h;
    for (const [ax, az, bx, bz, w] of [[-1, 1, 1, 1, hx], [1, 1, 1, -1, hz], [1, -1, -1, -1, hx], [-1, -1, -1, 1, hz]]) {
      const u = Math.max(1, Math.round((w * 2) / (du / 8))) / 8;
      this.quad(P(ax, y0, az), P(bx, y0, bz), P(bx, y1, bz), P(ax, y1, az), [[off, off], [off + u, off], [off + u, off + h / dv], [off, off + h / dv]]);
    }
    if (roof) this.quad(P(-1, y1, 1), P(1, y1, 1), P(1, y1, -1), P(-1, y1, -1), [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]]);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    return g;
  }
}
const std = (o) => new MeshStandardMaterial(o);
const tint = (g, color) => {
  const c = new Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new Float32BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
};
const ball = (r, x, y, z, color, seed, squash = 0.8, detail = 1) => {
  const g = mergeVertices(new IcosahedronGeometry(r, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.8 + 0.4 * fbm(p.getX(i) * 1.3 + seed, p.getZ(i) * 1.3 + p.getY(i), 2);
    p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * squash + y, p.getZ(i) * k + z);
  }
  g.computeVertexNormals();
  return shade(tint(g, color), y - r * squash, y + r * squash);
};
/** Darken the underside and lift the crown, which reads as depth without real occlusion. */
function shade(g, y0, y1) {
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const t = clamp((p.getY(i) - y0) / (y1 - y0), 0, 1);
    const k = (0.42 + 0.85 * t) * (0.8 + 0.4 * noise2(p.getX(i) * 3.1 + 9, p.getZ(i) * 3.1 + p.getY(i) * 2));
    c.setXYZ(i, c.getX(i) * k * (0.92 + t * 0.2), c.getY(i) * k, c.getZ(i) * k * 0.9);
  }
  return g;
}
/** Blades radiating from a point: palm crowns and ferns. */
const fronds = (n, length, width, droop, y, color) => {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const g = new PlaneGeometry(width, length, 1, 4).translate(0, length / 2, 0).rotateX(Math.PI / 2), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = p.getZ(k) / length;
      p.setXYZ(k, p.getX(k) * (1 - t * 0.85), y + Math.sin(t * 2.2) * droop * 0.5 - t * t * droop, p.getZ(k));
    }
    g.rotateY((i / n) * Math.PI * 2 + (i % 2) * 0.2).computeVertexNormals();
    parts.push(tint(g, color));
  }
  return mergeGeometries(parts);
};
const TREES = {
  pine: () => [
    mergeGeometries([
      tint(new CylinderGeometry(0.16, 0.34, 3, 6).translate(0, 1.5, 0), 0x5b4330),
      ...[[2.1, 3.4, 2.9, 0x2f4a2c], [1.65, 3, 4.9, 0x37552f], [1.1, 2.7, 6.8, 0x426338]].map(([r, h, y, c]) => shade(tint(new ConeGeometry(r, h, 9, 3).translate(0, y, 0), c), y - h * 0.7, y + h * 0.5)),
    ]),
    tint(new ConeGeometry(1.9, 7.4, 5).translate(0, 4.6, 0), 0x35512f),
  ],
  broad: () => [
    mergeGeometries([
      tint(new CylinderGeometry(0.22, 0.42, 5, 7).translate(0, 2.5, 0), 0x5a4632),
      ball(2.5, 0, 6.4, 0, 0x4c7030, 1, 0.8, 2), ball(1.8, 1.7, 5.4, 0.6, 0x587c36, 2), ball(1.7, -1.5, 5.6, -0.7, 0x446a30, 3), ball(1.4, 0.1, 5.1, 1.8, 0x5f843a, 4),
    ]),
    ball(3.1, 0, 5.9, 0, 0x4c7030, 1, 0.8, 0),
  ],
  palm: () => {
    const trunk = new CylinderGeometry(0.16, 0.3, 7.5, 6, 5).translate(0, 3.75, 0), p = trunk.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + (p.getY(i) / 7.5) ** 2 * 1.1);
    trunk.computeVertexNormals();
    return [
      mergeGeometries([tint(trunk, 0x7a664a), fronds(9, 3.8, 0.9, 1.9, 7.4, 0x5c8238).translate(1.1, 0, 0)]),
      mergeGeometries([tint(new CylinderGeometry(0.2, 0.28, 7.5, 3).translate(0.5, 3.75, 0), 0x7a664a), fronds(4, 3.6, 1.3, 1.9, 7.4, 0x4d8434).translate(1.1, 0, 0)]),
    ];
  },
  fern: () => [fronds(8, 1.7, 0.5, 0.9, 0.35, 0x5d8237), null],
};

/** Turns an Environment's data into meshes. One kit per loaded world. */
export class WorldKit {
  constructor(env, renderer, quality, shadowSize) {
    this.env = env;
    this.track = env.track;
    this.quality = quality;
    this.scene = new Scene();
    this.updaters = [];
    this.owned = []; // textures and helper materials that no mesh in the scene refers to
    this.time = { value: 0 }; // shared by every animated shader
    this.rng = makeRng(99);
    this.#sky(renderer, shadowSize);
    env.buildVisuals(this);
    this.#ramps();
    this.#boosts();
    this.rebuildCrates();
    this.#traffic();
    if (this.air) applyAtmosphere(this.scene, this.air);
  }

  /** Haze for anything added after the world was built. */
  atmosphere(material) {
    if (this.air) applyAtmosphere(material, this.air);
  }

  add(geometry, material, { cast = false, receive = true } = {}) {
    const m = new Mesh(geometry, material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    this.scene.add(m);
    return m;
  }
  instanced(geometry, material, list, place, { cast = true, parent = this.scene } = {}) {
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => mesh.setMatrixAt(i, place(item, i)));
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    parent.add(mesh);
    return mesh;
  }

  /** Copies of one thing, skipping those outside the view. Items as in LodField. */
  culled(geometry, material, list, { cast = true, to = 900, keep = 90 } = {}) {
    if (!list.length) return;
    const field = new LodField(this.scene, list, [{ to, parts: [{ geometry, material, cast }] }], 0, keep);
    this.updaters.push((dt, t, at, camera) => field.update(camera));
    return field.levels[0].meshes[0];
  }

  // --- light and sky ----------------------------------------------------------

  #sky(renderer, shadowSize) {
    const { sky, fog, sun, hemi } = this.env.look;
    const dir = new Vector3(...sun.dir).normalize();
    this.sunDir = dir;
    this.clouds = bakeClouds(renderer, {
      cover: sky.clouds ?? 0.5, sunDir: dir, sun: sun.color, shade: sky.shade ?? sky.mid, light: sky.stars ? 0.07 : 1,
    });
    const material = new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new Color(sky.top) }, mid: { value: new Color(sky.mid) }, horizon: { value: new Color(sky.horizon) },
        sunColor: { value: new Color(sun.color) }, sunDir: { value: dir }, stars: { value: sky.stars }, time: { value: 0 }, clouds: { value: this.clouds.texture },
      },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `
        varying vec3 d; uniform vec3 top, mid, horizon, sunColor, sunDir; uniform float stars, time; uniform sampler2D clouds;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main(){
          vec3 r = normalize(d); float e = max(r.y, 0.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.22, e)); c = mix(c, top, smoothstep(0.15, 0.75, e));
          float s = max(dot(r, sunDir), 0.0);
          c += sunColor * (pow(s, 6.0) * 0.12 + pow(s, 90.0) * 0.35 + smoothstep(0.9992, 0.9997, s) * 9.0 * (1.0 - stars * 0.75));
          // The panorama turns very slowly, as if carried by high wind
          vec2 at = vec2(atan(r.x, r.z) / 6.2831853 + time * 0.00012, sqrt(asin(e) / 1.5707963));
          vec4 cloud = textureLod(clouds, at, 0.0); float cl = cloud.a;
          c = mix(c, mix(cloud.rgb, horizon, smoothstep(0.22, 0.02, e) * 0.65), cl * smoothstep(0.015, 0.09, e));
          vec2 g = floor(r.xz / (e + 0.4) * 190.0);
          c += stars * step(0.9965, h(g)) * h(g + 3.0) * smoothstep(0.08, 0.4, e) * (1.0 - cl) * 1.4;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const dome = new Mesh(new SphereGeometry(1, 32, 20), material);
    dome.frustumCulled = false;
    dome.renderOrder = 10; // last, so only open sky is painted
    // Reflections: the same sky over a ground-coloured floor
    const probe = new Scene(), floor = new Mesh(new CylinderGeometry(60, 60, 1, 24).translate(0, -6, 0), new MeshBasicMaterial({ color: hemi.ground }));
    probe.add(dome, floor);
    const pmrem = new PMREMGenerator(renderer);
    this.envTarget = pmrem.fromScene(probe, 0, 0.1, 200);
    pmrem.dispose();
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = sky.stars ? 1.7 : 0.75;
    this.scene.add(dome);
    this.scene.fog = new Fog(fog.color, fog.near, fog.far);
    this.updaters.push((dt, t) => { material.uniforms.time.value = t; });

    this.scene.add(new HemisphereLight(hemi.sky, hemi.ground, hemi.intensity));
    const light = (this.sun = new DirectionalLight(sun.color, sun.intensity));
    if (shadowSize) {
      light.castShadow = true;
      light.shadow.mapSize.set(shadowSize, shadowSize);
      Object.assign(light.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 420 });
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.06;
    }
    this.scene.add(light, light.target);
  }

  /** Keep the shadow area around the player, snapped to whole texels so edges do not crawl. */
  follow(p) {
    const texel = 140 / (this.sun.shadow.mapSize.x || 1024);
    v.set(Math.round(p.x / texel) * texel, Math.round(p.y / texel) * texel, Math.round(p.z / texel) * texel);
    this.sun.target.position.copy(v);
    this.sun.position.copy(v).addScaledVector(this.sunDir, 220);
  }

  // --- ground -----------------------------------------------------------------

  /** Road strip with a ready-made material. */
  roadSurface(material) {
    return this.add(this.#roadGeometry(), material);
  }
  #roadGeometry() {
    const { positions, uvs, indices } = this.env.roadMesh();
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    g.setIndex([...indices]);
    g.computeVertexNormals();
    return g;
  }
  road(kind) {
    const g = this.#roadGeometry(), city = this.env.id === 'nexus_city', normalMap = (kind === 'dirt' ? lumpNormal() : grainNormal()).clone();
    normalMap.repeat.set(kind === 'dirt' ? 2 : 5, kind === 'dirt' ? 2 : 4);
    this.add(g, std({
      map: roadTexture(kind), normalMap,
      roughness: kind === 'dirt' ? 0.95 : city ? 0.42 : 0.78, metalness: city ? 0.15 : 0,
    })).material.normalScale.setScalar(kind === 'dirt' ? 1 : 0.45);
  }

  terrain({ low, mid, high, rock, snowLine }) {
    const { positions, indices } = this.env.terrainMesh();
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setIndex([...indices]);
    g.computeVertexNormals();
    const n = positions.length / 3, colors = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const C = [low, mid, high, rock].map((c) => new Color(c)), c = new Color(), nor = g.attributes.normal;
    for (let i = 0; i < n; i++) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      const patch = fbm(x * 0.02, z * 0.02, 3), fine = fbm(x * 0.13, z * 0.13, 2);
      c.copy(C[0]).lerp(C[1], clamp(y / 50 + patch - 0.4, 0, 1));
      c.lerp(C[3], smoothstep(0.88, 0.7, nor.getY(i)));
      c.lerp(C[2], smoothstep(snowLine - 18, snowLine + 6, y + patch * 24) * smoothstep(0.55, 0.8, nor.getY(i)));
      c.multiplyScalar(0.72 + fine * 0.55);
      colors.set([c.r, c.g, c.b], i * 3);
      uv.set([(x + y * 0.7) / 9, (z + y * 0.7) / 9], i * 2);
    }
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    const m = std({ vertexColors: true, roughness: 1, normalMap: lumpNormal() });
    m.normalScale.setScalar(0.18); // higher values glitter where the sun grazes a slope
    this.add(g, m);
  }

  water(level, size, color) {
    const m = std({ color, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.82, normalMap: lumpNormal().clone() });
    m.normalMap.repeat.set(size / 14, size / 14);
    m.normalScale.setScalar(0.35);
    const mesh = this.add(new PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(0, level, 0), m);
    mesh.renderOrder = 1;
    this.updaters.push((dt, t) => m.normalMap.offset.set(t * 0.02, t * 0.05));
  }

  waterfall({ x, z, height, width }) {
    const y = this.env.groundAt(x, z - 12);
    const rock = std({ color: 0x5d5a4c, roughness: 1, normalMap: lumpNormal(), side: DoubleSide });
    const cliff = new PlaneGeometry(width * 5, height + 14, 40, 16).rotateY(Math.PI), p = cliff.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, (Math.abs(p.getX(i)) / width) ** 1.5 * -6 + (fbm(p.getX(i) * 0.12, p.getY(i) * 0.12, 3) - 0.5) * 9);
    cliff.translate(x, y + height / 2 - 3, z + 4).computeVertexNormals();
    this.add(cliff, rock);
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; vec3 p = position; p.z -= sin(uv.y * 1.6) * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: `varying vec2 u; uniform float t;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ float s = n(vec2(u.x * 26.0, u.y * 3.0 + t * 2.4)) * 0.6 + n(vec2(u.x * 60.0, u.y * 7.0 + t * 4.0)) * 0.4;
          float edge = smoothstep(0.0, 0.12, u.x) * smoothstep(1.0, 0.88, u.x);
          gl_FragColor = vec4(mix(vec3(0.5, 0.72, 0.74), vec3(1.0), s), edge * (0.55 + s * 0.45)); }`,
    });
    this.add(new PlaneGeometry(width, height, 8, 12).rotateY(Math.PI).translate(x, y + height / 2, z - 3), m, { receive: false });
    this.updaters.push((dt, t) => { m.uniforms.t.value = t; });
  }

  cityFloor(blocks, size) {
    const street = std({ color: 0x24262b, roughness: 0.6 });
    this.add(new PlaneGeometry(size, size).rotateX(-Math.PI / 2), street);
    this.instanced(new BoxGeometry(2, 0.06, 2), std({ color: 0x5d5f66, roughness: 0.8 }), blocks,
      (b) => m4.makeScale(b.half, 1, b.half).setPosition(b.x, 0.02, b.z), { cast: false });
  }

  // --- structures -------------------------------------------------------------

  buildings(list) {
    const walls = [0, 1, 2, 3].map(() => new Batch()), trim = new Batch(), glow = new Batch(), signs = new Batch();
    for (const b of list) {
      const off = Math.floor(b.seed * 8) / 8, w = walls[b.style];
      if (b.h > 55 && b.seed > 0.35) { // stepped tower
        w.box(b.x, 0, b.z, b.hx, b.h * 0.55, b.hz, 16, 28, off);
        w.box(b.x, b.h * 0.55, b.z, b.hx * 0.78, b.h * 0.45, b.hz * 0.78, 16, 28, off);
      } else w.box(b.x, 0, b.z, b.hx, b.h, b.hz, 16, 28, off);
      const r = b.h > 55 && b.seed > 0.35 ? 0.78 : 1;
      trim.box(b.x, b.h, b.z, b.hx * r * 1.03, 0.8, b.hz * r * 1.03);
      trim.box(b.x + b.hx * r * 0.3, b.h + 0.8, b.z, 1.6, 2.4 + b.seed * 2, 1.6);
      trim.box(b.x - b.hx * r * 0.4, b.h + 0.8, b.z + b.hz * r * 0.3, 2.2, 1.4, 1.2);
      if (b.h > 60) {
        trim.box(b.x, b.h + 0.8, b.z, 0.18, 14, 0.18);
        glow.box(b.x, b.h + 14.8, b.z, 0.35, 0.7, 0.35);
      }
      if (b.seed > 0.55) glow.box(b.x, b.h - 1, b.z, b.hx * r * 1.012, 0.35, b.hz * r * 1.012, 1, 1, 0, false);
      trim.box(b.x, 0, b.z, b.hx * 1.02, 4.2, b.hz * 1.02);
      if (b.sign) {
        const k = Math.floor(b.seed * SIGN_WORDS.length), u0 = k / 8, u1 = (k + 1) / 8;
        // Blade sign on the corner, readable from both directions along the street
        const k2 = b.seed > 0.5 ? 1 : -1, x = b.x + k2 * (b.hx + 1.7), z = b.z + b.hz * 0.8, y = 7 + b.seed * 6, h = Math.min(14, b.h * 0.6);
        const P = (dx, dy) => new Vector3(x + dx, y + dy, z);
        signs.quad(P(-1.6, 0), P(1.6, 0), P(1.6, h), P(-1.6, h), [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
        signs.quad(P(1.6, 0), P(-1.6, 0), P(-1.6, h), P(1.6, h), [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
      }
    }
    walls.forEach((b, i) => {
      if (b.pos.length) this.add(b.geometry(), std({ ...facade(i), emissive: 0xffffff, emissiveIntensity: 0.9, roughness: i === 2 ? 0.25 : 0.75, metalness: i === 2 ? 0.5 : 0.1 }), { cast: true });
    });
    this.add(trim.geometry(), std({ color: 0x2b303a, roughness: 0.7, metalness: 0.3 }));
    this.add(glow.geometry(), std({ color: 0x050607, emissive: 0xff8a3c, emissiveIntensity: 1.7 }));
    this.add(signs.geometry(), std({ color: 0x050607, emissive: 0xffffff, emissiveMap: signAtlas(), emissiveIntensity: 1.4 }));
  }

  /** Sweep a cross-section of [lat, y] points along the road between two distances. */
  sweep(from, to, profile, step = 4) {
    const n = Math.max(1, Math.round((to - from) / step)), k = profile(0).length, pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const s = from + ((to - from) * i) / n;
      this.track.pointAt(s, 0, v);
      const { x, y, z } = v, j = this.track.index(s), lx = this.track.lx[j], lz = this.track.lz[j], ly = this.track.ly[j];
      profile(s).forEach(([lat, h], a) => {
        pos.push(x + lx * lat, y + h + ly * clamp(lat, -this.track.half - 2, this.track.half + 2), z + lz * lat);
        uv.push(a / 2, s / 6);
        if (i < n && a < k - 1) { const o = i * k + a; idx.push(o, o + k, o + 1, o + 1, o + k, o + k + 1); }
      });
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  bridges({ pillars, color }) {
    const m = std({ color, roughness: 0.8, side: DoubleSide }), w = this.track.half + 1.6;
    for (const z of this.track.zones.filter((o) => o.type === 'bridge'))
      this.add(this.sweep(z.from, z.to, () => [[w, 0.02], [w, -1.2], [w * 0.55, -1.9], [-w * 0.55, -1.9], [-w, -1.2], [-w, 0.02]]), m, { cast: true });
    if (!pillars.length) return;
    this.instanced(new CylinderGeometry(1.15, 1.4, 1, 10).translate(0, 0.5, 0), m, pillars,
      (p) => m4.makeScale(1, p.h, 1).setPosition(p.x, p.y ?? 0, p.z));
  }

  tunnels({ hull, color = 0x4a5160 }) {
    const w = this.track.half + 0.75;
    const arch = (r, h, wob = 0) => (s) => Array.from({ length: 15 }, (_, i) => {
      const a = (i / 14) * Math.PI, k = wob ? 1 + (fbm(s * 0.08 + i * 0.7, i * 0.9, 3) - 0.5) * wob : 1;
      return [Math.cos(a) * r * k, Math.sin(a) ** 0.6 * h * k - (wob ? 3 * (1 - Math.sin(a)) : 0.3)];
    });
    const inside = std({ color: 0x8d9096, emissive: 0x3a3229, roughness: 0.75, side: DoubleSide });
    const outside = std({ color, roughness: 1, side: DoubleSide, normalMap: lumpNormal() });
    const strip = std({ color: 0x050505, emissive: 0xffe6c0, emissiveIntensity: 2.4 }), edge = std({ color: 0x050505, emissive: 0xff7a1f, emissiveIntensity: 2 });
    for (const z of this.track.zones.filter((o) => o.type === 'tunnel')) {
      this.add(this.sweep(z.from, z.to, arch(w, 8.1)), inside);
      this.add(this.sweep(z.from + 0.5, z.to - 0.5, hull ? arch(w + 13, 17, 0.7) : () => [[w + 1.4, 0], [w + 1.4, 9.4], [-w - 1.4, 9.4], [-w - 1.4, 0]], 5), outside, { cast: true });
      for (const lat of [w * 0.62, -w * 0.62]) this.add(this.sweep(z.from + 2, z.to - 2, () => [[lat + 0.16, 6.55], [lat - 0.16, 6.65]]), strip);
      for (const s of [z.from, z.to]) { // portal: a face that joins lining to hull, and a lit rim
        const a = arch(w, 8.1)(s), b = hull ? arch(w + 13, 17, 0.7)(s) : arch(w + 1.4, 9.4)(s), batch = new Batch();
        const at = ([lat, h]) => this.track.pointAt(s, lat, new Vector3()).add(new Vector3(0, h, 0));
        for (let i = 0; i < 14; i++) batch.quad(at(a[i]), at(a[i + 1]), at(b[i + 1]), at(b[i]), [[0, i / 4], [0, i / 4 + 0.25], [1, i / 4 + 0.25], [1, i / 4]]);
        this.add(batch.geometry(), outside);
        this.add(this.sweep(s - 0.4, s + 0.4, arch(w + 0.02, 8.12), 0.8), edge);
      }
    }
  }

  walls() {
    const kinds = {
      rail: () => [
        [mergeGeometries([new BoxGeometry(0.1, 0.34, 1).translate(0, 0.62, 0), new BoxGeometry(0.16, 0.06, 1).translate(0, 0.62, 0)]), std({ color: 0xaab0b6, metalness: 0.4, roughness: 0.65 })],
        [new BoxGeometry(0.14, 1.1, 0.02).translate(0, 0.25, 0), std({ color: 0x6b7076, metalness: 0.6, roughness: 0.6 })],
      ],
      barrier: () => [
        [new BoxGeometry(0.4, 1.0, 1).translate(0, 0.45, 0), std({ color: 0x6b7280, roughness: 0.75 })],
        [new BoxGeometry(0.44, 0.07, 1).translate(0, 0.86, 0), std({ color: 0x060708, emissive: 0x35c8dc, emissiveIntensity: 1.5 })],
      ],
      timber: () => [[mergeGeometries([0.45, 0.95].map((y) => new BoxGeometry(0.18, 0.2, 1).translate(0, y, 0)).concat(new BoxGeometry(0.26, 1.5, 0.05).translate(0, 0.4, 0))), std({ color: 0x74563a, roughness: 1 })]],
    };
    for (const [kind, make] of Object.entries(kinds)) {
      const list = this.env.boxes.filter((b) => b.kind === kind);
      if (!list.length) continue;
      for (const [g, m] of make()) {
        this.instanced(g, m, list, (b) => m4.compose(v.set(0, 0.2 - b.hy, 0).applyQuaternion(b.q).add(b), b.q, new Vector3(1, 1, b.hz * 2)), { cast: kind !== 'rail' });
      }
    }
  }

  lamps(list, color) {
    const metal = std({ color: 0x3a404b, metalness: 0.7, roughness: 0.5 });
    const { post, head } = lampPost();
    const place = (l) => m4.compose(v.copy(l), q.setFromAxisAngle(UP, l.yaw), one);
    this.instanced(post, metal, list, place, { cast: false });
    this.instanced(head, std({ color: 0x050505, emissive: color, emissiveIntensity: 2 }), list, place, { cast: false });
    // Pools of light painted on the road: far cheaper than a real light per lamp
    const pool = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor, uniforms: { c: { value: new Color(color) } }, polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: 'varying vec2 u; void main(){ u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 u; uniform vec3 c; void main(){ float a = max(0.0, 1.0 - length(u)); gl_FragColor = vec4(c * a * a * 0.42, 1.0); }',
    });
    this.instanced(new PlaneGeometry(17, 17).rotateX(-Math.PI / 2).translate(0, 0.07, 4.5), pool, list, place, { cast: false });
  }

  /** Start banner, high enough to clear the camera that follows a robot. */
  gantry(text) {
    const { track } = this, g = new Group(), w = track.half + 1.6;
    const metal = std({ color: 0x2a2f38, metalness: 0.7, roughness: 0.45 });
    g.add(new Mesh(mergeGeometries([new BoxGeometry(0.5, 10.4, 0.5).translate(w, 5.2, 0), new BoxGeometry(0.5, 10.4, 0.5).translate(-w, 5.2, 0), new BoxGeometry(w * 2 + 0.5, 0.4, 0.5).translate(0, 10.6, 0)]), metal));
    const map = bannerTexture(text), sign = std({ color: 0x0a0a0a, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.9 });
    for (const side of [1, -1]) g.add(new Mesh(new PlaneGeometry(12, 1.5).rotateY(side > 0 ? 0 : Math.PI).translate(0, 9.5, side * 0.3), sign));
    const line = new Mesh(new PlaneGeometry(track.width, 1.8).rotateX(-Math.PI / 2).translate(0, 0.03, 0), std({ map: checkerTexture(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    line.receiveShadow = true;
    g.add(line);
    g.position.copy(track.pointAt(0));
    g.quaternion.copy(this.env.roadQuat(0));
    g.children[0].castShadow = true;
    this.scene.add(g);
  }

  ruins(list) {
    const stone = std({ color: 0x7c8468, roughness: 0.95, metalness: 0.15, normalMap: lumpNormal() });
    const glow = std({ color: 0x0a0f0c, emissive: 0x57e6b4, emissiveIntensity: 1.6 });
    const pillars = this.env.boxes.filter((b) => b.kind === 'ruin');
    this.instanced(new BoxGeometry(2, 2, 2), stone, pillars, (b) => m4.makeScale(b.hx, b.hy, b.hz).setPosition(b.x, b.y, b.z)).name = 'ruin-stone';
    this.instanced(new BoxGeometry(2.04, 0.12, 2.04), glow, pillars, (b) => m4.makeTranslation(b.x, b.y + b.hy - 0.6, b.z), { cast: false });
    for (const r of list) {
      const g = new Group();
      // Half-buried gate ring with broken teeth
      const teeth = Array.from({ length: 13 }, (_, i) => new BoxGeometry(1.6, 1.1, 1.5).translate(0, 8.4, 0).rotateZ((i / 13) * Math.PI * 1.7 - 2.6));
      const ring = new Mesh(mergeGeometries([new TorusGeometry(7.4, 0.75, 8, 40, Math.PI * 1.75).rotateZ(-1), ...teeth.map((t) => t)]), stone);
      ring.castShadow = true;
      g.add(ring, new Mesh(new TorusGeometry(6.6, 0.09, 6, 48), glow));
      g.position.set(r.x, r.y + 3.4, r.z);
      g.rotation.set(0.12, r.yaw, 0.06);
      this.scene.add(g);
    }
  }

  // --- vegetation -------------------------------------------------------------

  /** Trees in square chunks, each with a detailed and a simple version swapped by distance. */
  trees(list, { chunk }) {
    const kinds = {}, near = std({ vertexColors: true, roughness: 0.9, side: DoubleSide });
    const chunks = new Map();
    for (const t of list) {
      const k = `${Math.floor(t.x / chunk)},${Math.floor(t.z / chunk)}`;
      if (!chunks.has(k)) chunks.set(k, []);
      chunks.get(k).push(t);
    }
    this.treeChunks = [];
    for (const items of chunks.values()) {
      const close = new Group(), far = new Group(), c = new Vector3();
      for (const t of items) c.add(t);
      c.multiplyScalar(1 / items.length);
      for (const kind of new Set(items.map((t) => t.kind))) {
        kinds[kind] ??= TREES[kind]();
        const some = items.filter((t) => t.kind === kind);
        const place = (t) => m4.compose(v.set(t.x, t.y, t.z), q.setFromEuler(new Euler(0, (t.x * 7 + t.z) % 6.28, 0)), new Vector3().setScalar(t.scale));
        this.instanced(kinds[kind][0], near, some, place, { parent: close });
        if (kinds[kind][1]) this.instanced(kinds[kind][1], near, some, place, { parent: far, cast: false });
      }
      this.scene.add(close, far);
      this.treeChunks.push({ x: c.x, z: c.z, r: chunk * 0.7, close, far });
    }
    this.updaters.push((dt, t, cam) => {
      for (const k of this.treeChunks) {
        const isNear = Math.hypot(k.x - cam.x, k.z - cam.z) - k.r < this.quality.trees * 0.3;
        k.close.visible = isNear;
        k.far.visible = !isNear;
      }
    });
  }

  rocks(list, color) {
    const g = new IcosahedronGeometry(1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.72 + fbm(p.getX(i) * 1.7 + 4, p.getY(i) * 1.7 + p.getZ(i), 2) * 0.6;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    this.instanced(g, std({ color, roughness: 1 }), list, (r) => m4.compose(v.set(r.x, r.y - r.scale * 0.12, r.z), q.setFromAxisAngle(UP, r.yaw), new Vector3().setScalar(r.scale)));
  }

  // --- course furniture -------------------------------------------------------

  #ramps() {
    const body = std({ color: 0x3b414c, metalness: 0.7, roughness: 0.5 }), stripe = std({ color: 0x0a0604, emissive: 0xff7a1f, emissiveIntensity: 1.8 });
    for (const r of this.env.ramps) {
      const P = Environment.rampPoints(r).map((a) => new Vector3(...a)), b = new Batch(), uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
      b.quad(P[1], P[0], P[4], P[5], uv);
      b.quad(P[5], P[4], P[6], P[7], uv);
      b.quad(P[0], P[8], P[6], P[4], uv);
      b.quad(P[9], P[1], P[5], P[7], uv);
      const g = new Group(), mesh = new Mesh(b.geometry(), body);
      body.side = DoubleSide;
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
      const angle = Math.atan2(r.height, r.length);
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.7) / 4.4;
        for (const k of [1, -1]) {
          const bar = new Mesh(new BoxGeometry(r.width * 0.42, 0.03, 0.28), stripe);
          bar.position.set(k * r.width * 0.19, r.height * t + 0.03, (t - 0.5) * r.length);
          bar.rotation.set(-angle, k * 0.45, 0, 'XYZ');
          g.add(bar);
        }
      }
      g.position.set(r.x, r.y, r.z);
      g.quaternion.copy(r.q);
      this.scene.add(g);
    }
  }

  #boosts() {
    if (!this.env.boosts.length) return;
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 u; uniform float t; void main(){
        float c = fract((1.0 - u.y) * 3.0 - abs(u.x - 0.5) * 1.2 * -1.0 + t * 1.6);
        float a = smoothstep(0.5, 0.56, c) * smoothstep(1.0, 0.94, c), e = step(0.94, abs(u.x - 0.5) * 2.0);
        gl_FragColor = vec4(vec3(0.1, 0.62, 0.78) * (0.2 + max(a, e) * 0.8), 0.25 + max(a, e) * 0.6); }`,
    });
    this.instanced(new PlaneGeometry(4.6, 9).rotateX(-Math.PI / 2).translate(0, 0.05, 0), m, this.env.boosts, (b) => m4.compose(v.set(b.x, b.y, b.z), b.q, one), { cast: false });
    this.updaters.push((dt, t) => { m.uniforms.t.value = t; });
  }

  rebuildCrates() {
    this.loose ??= new LooseObjects(this);
    this.loose.rebuild();
  }

  #traffic() {
    this.traffic = new Cars(this, this.env.traffic.cars);
  }

  update(dt, time, camera) {
    this.time.value = time;
    for (const u of this.updaters) u(dt, time, camera.position, camera);
    this.loose.update();
    if (this.env.traffic.enabled || this.trafficShown) this.traffic.update();
    this.trafficShown = this.env.traffic.enabled;
  }

  dispose() {
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [o.material].flat()) m?.dispose();
    });
    this.sun.shadow.map?.dispose();
    this.envTarget.dispose();
    this.clouds.dispose();
    this.owned.forEach((o) => o.dispose());
  }
}
