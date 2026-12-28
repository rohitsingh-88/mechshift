import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from 'three';

/**
 * Rising smoke or steam. Every puff is moved by the shader, so a plume costs nothing on the processor.
 * @param sources { x, y, z, size, rise, drift, rate, power } where power is read every frame (0 hides the plume)
 */
export function plumes(kit, sources, { color, puffs = 12, opacity = 0.35, glow = 0 }) {
  if (!sources.length) return null;
  const n = sources.length * puffs, form = new Float32Array(n * 4), power = new InstancedBufferAttribute(new Float32Array(n), 1), g = new PlaneGeometry(2, 2);
  const mesh = new InstancedMesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: kit.time, tint: { value: new Color(color) }, haze: { value: new Color(kit.env.look.fog.color) }, opacity: { value: opacity }, glow: { value: glow } },
    vertexShader: `uniform float time; attribute vec4 form; attribute float power; varying vec2 k; varying float a, far, seed;
      void main(){ vec3 at = instanceMatrix[3].xyz; float n = float(gl_InstanceID % ${puffs}); seed = fract(sin(float(gl_InstanceID) * 12.98) * 43758.5);
        float life = fract(time * form.w + (n + seed * 0.6) / ${puffs}.0), wob = sin(time * 0.7 + seed * 40.0);
        at += vec3(0.8, 0.0, 0.6) * form.z * life * life; at.y += form.y * pow(life, 0.75); at.xz += vec2(wob, cos(time * 0.6 + seed * 31.0)) * form.x * 0.3 * life;
        float size = form.x * (0.28 + life * 0.95), r = seed * 6.28 + life * 1.4 * (seed - 0.5); k = position.xy;
        vec4 view = viewMatrix * vec4(at, 1.0); far = -view.z; a = power * smoothstep(0.0, 0.12, life) * pow(1.0 - life, 1.3) * smoothstep(1.0, 6.0, far);
        view.xy += mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * size; gl_Position = projectionMatrix * view; }`,
    fragmentShader: `uniform vec3 tint, haze; uniform float opacity, glow; varying vec2 k; varying float a, far, seed;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ float d = length(k), t = n(k * 2.2 + seed * 50.0) * 0.6 + n(k * 5.0 + seed * 90.0) * 0.4, m = smoothstep(1.0, 0.15, d + (t - 0.5) * 0.7) * a * opacity; if (m < 0.004) discard;
        gl_FragColor = vec4(mix(tint * (0.65 + t * 0.6 + glow), haze, 1.0 - exp(-far * 0.0016)), m); }`,
  }), n), m = new Matrix4();
  sources.forEach((s, i) => { for (let j = 0; j < puffs; j++) { mesh.setMatrixAt(i * puffs + j, m.makeTranslation(s.x, s.y, s.z)); form.set([s.size, s.rise, s.drift, s.rate], (i * puffs + j) * 4); } });
  g.setAttribute('form', new InstancedBufferAttribute(form, 4));
  g.setAttribute('power', power);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  mesh.layers.set(1);
  kit.scene.add(mesh);
  const was = [];
  const sync = () => sources.forEach((s, i) => { if (was[i] === s.power) return; was[i] = s.power; power.array.fill(s.power, i * puffs, (i + 1) * puffs); power.needsUpdate = true; });
  sync();
  kit.updaters.push(sync);
  return mesh;
}
