import { Color, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, WebGLRenderTarget } from 'three';

const W = 3072, H = 1024, STRIPS = 24;

/**
 * Cumulus clouds worked out once at load by marching through a layer of 3D noise, with light traced towards
 * the sun. Stored as a panorama of the upper sky: colour in RGB, cover in alpha. Costs one texture read later.
 * @param o.cover 0 clear to 1 overcast, o.sun colour, o.sunDir, o.shade colour of the undersides
 */
export function bakeClouds(gl, { cover, sun, sunDir, shade, light = 1 }) {
  const target = new WebGLRenderTarget(W, H, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, depthBuffer: false });
  const material = new ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { cover: { value: cover }, sun: { value: new Color(sun).multiplyScalar(light) }, shade: { value: new Color(shade).multiplyScalar(light) }, sunDir: { value: sunDir } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 u; uniform float cover; uniform vec3 sun, shade, sunDir;
      float h(vec3 p){ p = fract(p * vec3(0.3183099, 0.3678794, 0.4231421) + vec3(0.1, 0.23, 0.37)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
      // Flat bases, billowing tops
      float density(vec3 p, int octaves){
        float y = (p.y - 1.0) / 0.85; if (y < 0.0 || y > 1.0) return 0.0;
        float mass = n(p * vec3(0.8, 0.0, 0.8) + 7.3), big = n(p * vec3(2.9, 1.6, 2.9) + 2.1) * 0.6 + n(p * vec3(6.1, 4.2, 6.1) + 5.0) * 0.4;
        float s = 0.0, a = 0.5; vec3 q = p * 10.0 + 11.0;
        for (int i = 0; i < octaves; i++) { s += abs(n(q) * 2.0 - 1.0) * a; q = q * 2.13 + 3.1; a *= 0.52; }
        // Every cloud has its own height, so the tops are heaped and not cut level
        float heap = clamp((mass * 0.55 + big * 0.6 - (1.0 - cover)) * 2.6, 0.0, 1.0), top = 0.25 + 0.75 * heap;
        float body = smoothstep(0.0, 0.07, y) * smoothstep(top, top * 0.45, y);
        return clamp((heap * body * 2.6 - s * (0.9 + 1.2 * y)) * 1.8, 0.0, 1.0);
      }
      void main(){
        float a = u.x * 6.2831853, e = u.y * u.y * 1.5707963; vec3 r = vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e));
        float up = r.y + 0.045, t0 = 1.0 / up, t1 = 1.85 / up; if (t0 > 26.0) { gl_FragColor = vec4(shade, 0.0); return; }
        t1 = min(t1, t0 + 9.0); const int N = 64; float dt = (t1 - t0) / float(N), T = 1.0; vec3 c = vec3(0.0);
        float g = dot(r, sunDir), phase = 0.75 + 0.9 * pow(max(g, 0.0), 8.0) + 0.25 * g * g;
        float t = t0 + dt * h(vec3(gl_FragCoord.xy, 1.0));
        for (int i = 0; i < N && T > 0.02; i++, t += dt) {
          vec3 p = vec3(r.x, up, r.z) * t; float d = density(p, 5); if (d < 0.004) continue;
          float depth = 0.0; vec3 q = p; for (int j = 0; j < 5; j++) { q += normalize(sunDir + vec3(0.0, 0.25, 0.0)) * 0.055; depth += density(q, 3); }
          float lit = exp(-depth * 1.1) * 0.95 + exp(-depth * 0.3) * 0.2, k = 1.0 - exp(-d * dt * 26.0), y = clamp((p.y - 1.0) / 0.85, 0.0, 1.0);
          c += T * k * (sun * lit * phase + shade * (0.45 + 0.55 * y)); T *= 1.0 - k;
        }
        float cov = 1.0 - T; gl_FragColor = vec4(cov > 0.001 ? c / cov : shade, cov * smoothstep(26.0, 9.0, t0));
      }`,
  });
  const scene = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  // Strip by strip, so a slow graphics chip is never held up for long by one draw
  target.scissorTest = true;
  for (let i = 0; i < STRIPS; i++) {
    target.scissor.set(Math.floor((W * i) / STRIPS), 0, Math.ceil(W / STRIPS), H);
    gl.setRenderTarget(target);
    gl.render(scene, camera);
  }
  gl.setRenderTarget(null);
  quad.geometry.dispose();
  material.dispose();
  return target;
}
