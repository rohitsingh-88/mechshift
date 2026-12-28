import { DataTexture, FloatType, LinearFilter, PlaneGeometry, RedFormat, RepeatWrapping, ShaderMaterial, Vector4, Color } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { clamp } from '../../utils/MathUtils.js';
import { lumpNormal } from '../../core/textures.js';
import { AIR } from '../shared/shading.js';
import { GROUND } from './ground.js';

const N = 128, CELL = 0.4;

/** Wave equation on a small grid that follows the player. Wheels and feet push it down. */
class Ripples {
  h = new Float32Array(N * N);
  v = new Float32Array(N * N);
  constructor() {
    this.texture = new DataTexture(this.h, N, N, RedFormat, FloatType);
    this.texture.wrapS = this.texture.wrapT = RepeatWrapping;
    this.energy = 0;
    this.clock = 0;
    this.i0 = this.j0 = 0;
  }
  index(i, j) { return (((j % N) + N) % N) * N + (((i % N) + N) % N); }
  /** The grid wraps round, so following the player only clears the far edge. */
  centre(x, z) {
    const i = Math.round(x / CELL), j = Math.round(z / CELL);
    this.i0 = i; this.j0 = j;
  }
  push(x, z, r, amount) {
    const ci = Math.round(x / CELL), cj = Math.round(z / CELL), n = Math.ceil(r / CELL);
    if (Math.max(Math.abs(ci - this.i0), Math.abs(cj - this.j0)) > N / 2 - n - 2) return;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const d = Math.hypot(i, j) / n;
      if (d < 1) this.v[this.index(ci + i, cj + j)] -= amount * (1 - d * d);
    }
    this.energy = 1;
  }
  update(dt) {
    if (this.energy < 0.01) return;
    this.clock = Math.min(this.clock + dt, 0.05);
    const { h, v } = this;
    while (this.clock >= 1 / 60) {
      this.clock -= 1 / 60;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i, up = ((j + 1) % N) * N, dn = ((j + N - 1) % N) * N;
        v[k] = (v[k] + (h[up + i] + h[dn + i] + h[j * N + ((i + 1) % N)] + h[j * N + ((i + N - 1) % N)] - 4 * h[k]) * 0.22) * 0.982;
      }
      for (let k = 0; k < N * N; k++) h[k] = clamp(h[k] + v[k], -0.5, 0.5);
      for (let k = -N / 2; k < N / 2; k++) for (let e = -1; e <= 1; e++) {
        const a = this.index(this.i0 + N / 2 + e, this.j0 + k), b = this.index(this.i0 + k, this.j0 + N / 2 + e);
        h[a] = h[b] = v[a] = v[b] = 0;
      }
      this.energy *= 0.994;
    }
    this.texture.needsUpdate = true;
  }
}

/**
 * The river. Refraction bends the view ray down to the real river bed and draws the ground there;
 * reflection is a mirrored view of the scene when the player is near, and the sky otherwise.
 */
export function river(kit, { path, slope, uniforms, air, time, reflect, fallZ }) {
  const { env, sunDir } = kit, { sky, sun } = env.look, ripples = new Ripples();
  const geometry = new PlaneGeometry(env.terrain.size, env.terrain.size);
  const mesh = new Reflector(geometry, { textureWidth: reflect || 4, textureHeight: Math.round(reflect * 0.56) || 4, multisample: 0 });
  const matrix = mesh.material.uniforms.textureMatrix.value, mirror = mesh.getRenderTarget();
  mesh.material.dispose();
  const u = {
    ...uniforms, ...air, time, textureMatrix: { value: matrix }, mirror: { value: mirror.texture }, mirrored: { value: 0 },
    waves: { value: lumpNormal() }, ripple: { value: ripples.texture }, focus: { value: new Vector4(0, 0, N * CELL, 0) }, fallZ: { value: fallZ },
    skyTop: { value: new Color(sky.top) }, skyMid: { value: new Color(sky.mid) }, sunColor: { value: new Color(sun.color) }, sunDir: { value: sunDir },
  };
  mesh.material = new ShaderMaterial({
    uniforms: u, transparent: true,
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vAt;
      void main(){ vMirror = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${AIR}${GROUND}
      uniform float time, mirrored, fallZ; uniform sampler2D mirror, waves, ripple; uniform vec4 focus; uniform vec3 skyTop, skyMid, sunColor, sunDir;
      varying vec4 vMirror; varying vec3 vAt;
      float bed(vec2 xz) { return groundMask(xz).a * 8.0 - 4.0; }
      vec2 wave(vec2 p) { return texture2D(waves, p).xy * 2.0 - 1.0; }
      vec2 flowing(vec2 p, vec2 flow) {
        float a = fract(time * 0.16), b = fract(time * 0.16 + 0.5), k = abs(a * 2.0 - 1.0);
        vec2 s = mix(wave((p - flow * a * 6.0) * 0.09) + wave((p - flow * a * 6.0) * 0.31 + 0.3) * 0.6,
                     wave((p - flow * b * 6.0) * 0.09 + 0.5) + wave((p - flow * b * 6.0) * 0.31 + 0.8) * 0.6, k);
        return s;
      }
      void main() {
        float deep = -bed(vAt.xz);
        if (deep < -0.12) discard;
        vec3 V = normalize(cameraPosition - vAt); float dist = length(cameraPosition - vAt);
        float across = vAt.x - (${path});
        vec2 dir = normalize(vec2(-(${slope}), -1.0));
        float speed = (0.7 + 1.1 * smoothstep(12.0, 0.0, abs(across))) * (1.0 + smoothstep(1.2, 0.2, deep) * 0.8);
        float calm = 1.0 / (1.0 + dist * 0.02);
        vec2 s = flowing(vAt.xz, dir * speed) * (0.10 + 0.10 * smoothstep(1.0, 0.1, deep));
        float near = step(max(abs(vAt.x - focus.x), abs(vAt.z - focus.y)), focus.z * 0.48);
        if (near > 0.5) {
          vec2 p = vAt.xz / focus.z; float e = 1.0 / ${N}.0;
          s += vec2(texture2D(ripple, p + vec2(e, 0.0)).r - texture2D(ripple, p - vec2(e, 0.0)).r, texture2D(ripple, p + vec2(0.0, e)).r - texture2D(ripple, p - vec2(0.0, e)).r) * -1.1;
        }
        vec3 n = normalize(vec3(s.x * calm, 1.0, s.y * calm));
        float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        // Refraction: follow the bent ray to the river bed
        vec3 T = refract(-V, n, 0.752); vec3 hit = vAt + T * (max(deep, 0.05) / max(-T.y, 0.25));
        float d2 = max(0.02, -bed(hit.xz)); hit = vAt + T * (d2 / max(-T.y, 0.25)); hit.y = -d2;
        Ground g = groundAt(hit, vec3(0.0, 1.0, 0.0), 0.0);
        float web = 1.0 - abs(wave(hit.xz * 0.21 + time * 0.03).x + wave(hit.zx * 0.17 - time * 0.025).y);
        float lit = 1.0 - g.shade * 0.55;
        vec3 floorColor = g.color * (0.9 + pow(clamp(web, 0.0, 1.0), 7.0) * 1.5 * smoothstep(3.0, 0.4, d2)) * lit;
        float path = length(hit - vAt);
        vec3 body = mix(vec3(0.045, 0.12, 0.085) * lit, floorColor, exp(-path * vec3(0.95, 0.42, 0.55)));
        // Reflection
        vec3 R = reflect(-V, n); float up = clamp(R.y, 0.0, 1.0);
        vec3 far = mix(vec3(0.06, 0.1, 0.035), mix(skyMid, skyTop, smoothstep(0.3, 0.9, up)), smoothstep(0.12, 0.4, up)) * 0.85;
        vec3 seen = mix(far, texture2D(mirror, clamp(vMirror.xy / vMirror.w + n.xz * 0.16, 0.002, 0.998)).rgb, mirrored);
        vec3 c = mix(body, min(seen, vec3(1.2)), fresnel);
        c += sunColor * min(pow(max(dot(n, normalize(V + sunDir)), 0.0), 420.0) * 3.0, 0.9) * lit;
        // Foam at the banks, over shallows and under the fall
        float churn = texture(groundTex, vec3((vAt.xz - dir * time * speed * 0.8) * 0.13, 2.0)).a;
        float foam = smoothstep(0.32, 0.0, deep) * smoothstep(0.42, 0.7, churn + 0.12 * sin(time * 1.4 + vAt.z * 0.7)) * 0.55;
        foam += smoothstep(26.0, 2.0, abs(vAt.z - fallZ)) * smoothstep(0.3, 0.75, churn + smoothstep(18.0, 0.0, abs(vAt.z - fallZ)) * 0.45);
        c = mix(c, vec3(0.78, 0.84, 0.8) * lit, clamp(foam, 0.0, 0.9));
        float edge = smoothstep(-0.12, 0.12, deep);
        gl_FragColor = vec4(airlight(c, vAt), edge * mix(0.62, 1.0, smoothstep(0.25, 1.1, deep)));
      }`,
  });
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  kit.scene.add(mesh);
  const render = mesh.onBeforeRender;
  let turn = 0;
  mesh.onBeforeRender = function (...args) {
    if (u.mirrored.value > 0 && turn++ % 2 === 0) render.apply(this, args);
  };
  kit.disturb = (p, speed, dt) => {
    ripples.centre(p.x, p.z);
    u.focus.value.set(p.x, p.z, N * CELL, 0);
    const floor = env.groundAt(p.x, p.z);
    if (floor < 0 && p.y < 2.4) ripples.push(p.x, p.z, 1.3, Math.min(1.6, 0.3 + speed * 0.05) * dt);
  };
  kit.updaters.push((dt, t, cam) => {
    ripples.update(dt);
    const away = Math.abs(cam.x - kit.env.riverAt(cam.z));
    u.mirrored.value = reflect ? clamp((62 - away) / 18, 0, 1) : 0;
  });
  kit.owned.push(ripples.texture, mirror);
  return mesh;
}
