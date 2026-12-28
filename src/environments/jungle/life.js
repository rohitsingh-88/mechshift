import { AdditiveBlending, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Points, ShaderMaterial, Vector3 } from 'three';
import { makeRng } from '../../utils/MathUtils.js';

const m = new Matrix4();
const copies = (geometry, material, n, data) => {
  const mesh = new InstancedMesh(geometry, material, n);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, m);
  for (const [k, size, list] of data) geometry.setAttribute(k, new InstancedBufferAttribute(new Float32Array(list), size));
  mesh.frustumCulled = false;
  return mesh;
};

/** Beams of sunlight through gaps in the canopy. Each is the exact view through a soft-edged column of lit air. */
export function sunShafts(kit, map, sunColor, amount) {
  const { track } = kit.env, rng = makeRng(61), base = [], shape = [], p = new Vector3();
  for (let s = 0; s < track.length && base.length < 260 * 3; s += 5) for (const side of [1, -1]) {
    track.pointAt(s + rng() * 5, side * rng.range(3, 20), p);
    const cover = map.at(map.canopy, p.x, p.z);
    if (cover < 0.12 || cover > 0.8 || rng() > amount) continue;
    base.push(p.x, kit.env.groundAt(p.x, p.z) - 1, p.z);
    shape.push(rng.range(0.5, 1.7), rng.range(13, 20), rng() * 6.28);
  }
  const n = base.length / 3;
  if (!n) return;
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: { sun: { value: kit.sunDir }, tint: { value: new Color(sunColor) }, time: kit.time },
    vertexShader: `attribute vec3 foot, shape; uniform vec3 sun; varying vec3 k; varying float fade, seed;
      void main(){ vec3 at = foot + sun * (uv.y * shape.y / sun.y), to = cameraPosition - at, side = normalize(cross(sun, to));
        k = vec3(uv.x * 2.0 - 1.0, uv.y, 0.0); seed = shape.z;
        float d = length(to), face = dot(normalize(-to), sun);
        fade = smoothstep(4.0, 14.0, d) * smoothstep(150.0, 60.0, d) * (0.35 + 0.65 * pow(face * 0.5 + 0.5, 2.0)) / sqrt(max(0.15, 1.0 - face * face));
        gl_Position = projectionMatrix * viewMatrix * vec4(at + side * k.x * shape.x * 1.8, 1.0); }`,
    fragmentShader: `uniform vec3 tint; uniform float time; varying vec3 k; varying float fade, seed;
      void main(){ float beam = exp(-k.x * k.x * 5.0) * (1.0 - k.x * k.x), ends = smoothstep(0.0, 0.12, k.y) * smoothstep(1.0, 0.45, k.y);
        float dust = 0.75 + 0.25 * sin(k.x * 9.0 + seed * 7.0 + time * 0.35) * sin(k.y * 14.0 - time * 0.22 + seed);
        gl_FragColor = vec4(tint * beam * ends * dust * fade * 0.085, 1.0); }`,
  });
  const mesh = copies(new PlaneGeometry(1, 1), material, n, [['foot', 3, base], ['shape', 3, shape]]);
  mesh.renderOrder = 3;
  mesh.layers.set(1);
  kit.scene.add(mesh);
}

/** Pollen that hangs in the light and leaves that fall, always around the camera. */
export function drifting(kit, count) {
  const rng = makeRng(17), pos = Array.from({ length: count * 3 }, () => rng());
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const points = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time: kit.time, scale: { value: 500 } },
    vertexShader: `uniform float time, scale; varying vec4 c; varying float spin;
      void main(){ bool leaf = position.x < 0.22; float s = position.z * 43.0; vec3 size = vec3(44.0, 18.0, 44.0);
        vec3 p = position * size + vec3(sin(time * 0.5 + s) * 1.6, leaf ? -time * (0.7 + position.x) : sin(time * 0.3 + s), time * 0.35 + cos(time * 0.4 + s) * 1.4);
        p = mod(p - cameraPosition, size) - size * 0.5; vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0); float d = -mv.z;
        c = leaf ? vec4(mix(vec3(0.30, 0.2, 0.05), vec3(0.2, 0.26, 0.05), position.y), 0.9) : vec4(1.0, 0.95, 0.65, 0.35);
        c.a *= smoothstep(22.0, 12.0, d) * smoothstep(0.8, 2.5, d); spin = time * 2.0 + s;
        gl_PointSize = scale * (leaf ? 0.16 : 0.03) / max(d, 0.5); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec4 c; varying float spin; void main(){ vec2 p = gl_PointCoord - 0.5; float a = spin; p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p; p.y *= 1.6 + sin(spin * 1.7) * 0.9;
        float r = 1.0 - smoothstep(0.32, 0.5, length(p)); gl_FragColor = vec4(c.rgb, c.a * r); }`,
  }));
  points.frustumCulled = false;
  points.layers.set(1);
  points.renderOrder = 4;
  kit.scene.add(points);
}

/** A pair of wings whose flap, path and scatter are worked out on the graphics card. */
const wings = (span, chord) => {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([0, 0, chord, 0, 0, -chord, span, 0, -chord * 0.4, 0, 0, chord, span, 0, -chord * 0.4, span * 0.8, 0, chord * 0.7, 0, 0, chord, -span, 0, -chord * 0.4, 0, 0, -chord, 0, 0, chord, -span * 0.8, 0, chord * 0.7, -span, 0, -chord * 0.4], 3));
  return g;
};
const FLAP = `vec3 flap(vec3 p, float a, float yaw, float size) { float s = abs(p.x); vec3 q = vec3(sign(p.x) * s * cos(a), s * sin(a), p.z) * size; float c = cos(yaw), k = sin(yaw); return vec3(q.x * c + q.z * k, q.y, q.z * c - q.x * k); }`;

export function wildlife(kit, amount) {
  const { env, scene } = kit, { track } = env, rng = makeRng(23), p = new Vector3();
  // Butterflies along the trail and river
  const home = [], look = [], COLORS = [0x2f7fd8, 0xe8902a, 0xe9dc62, 0xd8e4ea].map((c) => new Color(c));
  const n = Math.round(130 * amount);
  for (let i = 0; i < n; i++) {
    track.pointAt(rng() * track.length, (rng() < 0.5 ? 1 : -1) * rng.range(track.half + 1, track.half + 9), p);
    home.push(p.x, Math.max(0, env.groundAt(p.x, p.z)) + rng.range(0.7, 2.2), p.z, rng() * 100);
    look.push(...rng.pick(COLORS).toArray());
  }
  const butterfly = copies(wings(0.13, 0.09), new ShaderMaterial({
    side: DoubleSide, uniforms: { time: kit.time },
    vertexShader: `attribute vec4 home; attribute vec3 look; uniform float time; varying vec3 c; ${FLAP}
      void main(){ float t = time + home.w; vec3 path = vec3(sin(t * 0.7) * 1.8 + sin(t * 1.9) * 0.5, sin(t * 1.3) * 0.5 + abs(sin(t * 2.3)) * 0.2, cos(t * 0.55) * 1.8 + cos(t * 2.1) * 0.4);
        c = look * (abs(position.x) > 0.11 ? 0.12 : 0.6); gl_Position = projectionMatrix * viewMatrix * vec4(home.xyz + path + flap(position, 0.3 + sin(t * 17.0) * 1.0, t * 0.7 + sin(t) * 1.5, 1.3), 1.0); }`,
    fragmentShader: 'varying vec3 c; void main(){ gl_FragColor = vec4(c, 1.0); }',
  }), n, [['home', 4, home], ['look', 3, look]]);
  // Flocks wheeling over the canopy
  const ring = [], flight = [];
  for (let f = 0; f < 4; f++) {
    const x = rng.range(-190, 190), z = rng.range(-190, 190), y = env.groundAt(x, z) + rng.range(38, 60);
    for (let i = 0; i < 13; i++) { ring.push(x, y, z, rng.range(35, 48)); flight.push(f * 1.7 + i * 0.075 + rng() * 0.05, rng.range(-3, 3), rng() * 6.28); }
  }
  const bird = (vertexShader, uniforms = {}) => new ShaderMaterial({ side: DoubleSide, uniforms: { time: kit.time, ...uniforms }, vertexShader, fragmentShader: 'varying vec3 c; void main(){ gl_FragColor = vec4(c, 1.0); }' });
  const flocks = copies(wings(0.75, 0.24), bird(`attribute vec4 ring; attribute vec3 flight; uniform float time; varying vec3 c; ${FLAP}
    void main(){ float a = time * 0.17 + flight.x, wob = sin(time * 0.6 + flight.z); vec3 at = ring.xyz + vec3(cos(a) * (ring.w + flight.y), flight.y + wob * 1.5, sin(a) * (ring.w + flight.y));
      c = vec3(0.045, 0.05, 0.05); gl_Position = projectionMatrix * viewMatrix * vec4(at + flap(position, sin(time * 6.5 + flight.z) * 0.55 + 0.1, 3.14159 - a, 1.0), 1.0); }`),
  ring.length / 4, [['ring', 4, ring], ['flight', 3, flight]]);
  // Parrots on the ground that burst into the air when something fast comes past
  const groups = [], perch = [], seed = [], PER = 7;
  for (let k = 0; k < 14; k++) {
    const side = rng() < 0.5 ? 1 : -1;
    track.pointAt(((k + rng() * 0.7) / 14) * track.length, side * (track.half + rng.range(4, 7)), p);
    const y = env.groundAt(p.x, p.z);
    if (y < 0.4) continue;
    groups.push({ x: p.x, z: p.z, start: -100, fled: false });
    for (let i = 0; i < PER; i++) { const x = p.x + rng.range(-2.2, 2.2), z = p.z + rng.range(-2.2, 2.2); perch.push(x, env.groundAt(x, z) + 0.2, z, rng() * 6.28); seed.push(rng(), rng(), rng.pick([0, 1, 2])); }
  }
  const starts = new Float32Array(groups.length * PER).fill(1e6);
  const parrots = copies(wings(0.34, 0.15), bird(`attribute vec4 perch; attribute vec3 seed; attribute float start; uniform float time; varying vec3 c; ${FLAP}
    void main(){ float t = max(0.0, time - start - seed.x * 0.35), a = perch.w * 0.6 + t * 0.35; float gone = step(9.0, t);
      vec3 at = perch.xyz + vec3(sin(a) * t * 7.5, t * 3.2 + sin(t * 3.0 + seed.y * 6.0) * 0.4, cos(a) * t * 7.5);
      float peck = t > 0.0 ? sin(time * 19.0 + seed.y * 6.0) * 0.9 : 1.35;
      vec3 base = seed.z < 0.5 ? vec3(0.5, 0.03, 0.02) : seed.z < 1.5 ? vec3(0.02, 0.22, 0.5) : vec3(0.06, 0.32, 0.05);
      c = abs(position.x) > 0.3 ? vec3(0.6, 0.4, 0.03) : base; gl_Position = projectionMatrix * viewMatrix * vec4(at + flap(position, peck, t > 0.0 ? a : perch.w, 1.0 - gone), 1.0); }`),
  perch.length / 4, [['perch', 4, perch], ['seed', 3, seed]]);
  const start = new InstancedBufferAttribute(starts, 1);
  start.setUsage(DynamicDrawUsage);
  parrots.geometry.setAttribute('start', start);
  scene.add(butterfly, flocks, parrots);
  kit.updaters.push((dt, t, cam) => groups.forEach((g, i) => {
    const d = Math.hypot(g.x - cam.x, g.z - cam.z);
    if (!g.fled && d < 26) { g.fled = true; starts.fill(t, i * PER, (i + 1) * PER); start.needsUpdate = true; }
    else if (g.fled && d > 160) { g.fled = false; starts.fill(1e6, i * PER, (i + 1) * PER); start.needsUpdate = true; }
  }));
}
