import { DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, WebGLRenderTarget } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COMMON = `
varying vec2 vUv; uniform sampler2D depthTex; uniform mat4 proj, unproj; uniform vec2 size;
float raw(vec2 p) { return textureLod(depthTex, p, 0.0).x; }
vec3 viewAt(vec2 p, float d) { vec4 v = unproj * vec4(vec3(p, d) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
vec3 viewAt(vec2 p) { p = (floor(p * size) + 0.5) / size; return viewAt(p, raw(p)); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Picture target whose depth can be read afterwards. */
export const sceneTarget = (samples) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples, depthTexture: new DepthTexture(4, 4, UnsignedIntType) });

/**
 * Three effects worked out from the finished picture and its depth: contact shade in corners, reflections on
 * wet ground (materials write 1 - gloss into alpha to ask for them) and motion blur from camera movement.
 * The followed machine stays sharp.
 */
export class ScreenEffects extends Pass {
  constructor({ steps, taps }) {
    super();
    this.shade = new WebGLRenderTarget(4, 4, { type: UnsignedByteType, minFilter: LinearFilter, magFilter: NearestFilter, depthBuffer: false });
    this.uniforms = {
      depthTex: { value: null }, colorTex: { value: null }, shadeTex: { value: this.shade.texture }, size: { value: new Vector2() },
      proj: { value: new Matrix4() }, unproj: { value: new Matrix4() }, back: { value: new Matrix4() }, blur: { value: 0 }, near0: { value: 0 },
    };
    this.before = new Matrix4();
    this.now = new Matrix4();
    this.fresh = true;
    this.occlusion = new FullScreenQuad(new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: this.uniforms, vertexShader, fragmentShader: `${COMMON}
      // Half-size pixels sit on the corners between full-size ones: settle on one, or whole rows go wrong
        void main(){ vec2 at = (floor(vUv * size - 0.25) + 0.5) / size; float d = raw(at); if (d > 0.99999) { gl_FragColor = vec4(1.0); return; }
        vec2 px = 1.0 / size; vec3 p = viewAt(at, d), l = viewAt(at - vec2(px.x, 0.0)), r = viewAt(at + vec2(px.x, 0.0)), b = viewAt(at - vec2(0.0, px.y)), t = viewAt(at + vec2(0.0, px.y));
        vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(b.z - p.z) < abs(t.z - p.z) ? p - b : t - p, n = normalize(cross(dx, dy));
        float reach = 1.1, scale = min(reach * proj[1][1] * 0.5 / -p.z, 0.16), turn = grain(gl_FragCoord.xy) * 6.2832, sum = 0.0;
        for (int i = 0; i < 8; i++) { float k = (float(i) + 0.6) / 8.0, a = turn + float(i) * 2.4; vec2 o = vec2(cos(a) * size.y / size.x, sin(a)) * scale * k; vec3 v = viewAt(at + o) - p; float len = length(v); sum += max(dot(v / max(len, 0.001), n) - 0.12 - 0.002 * -p.z, 0.0) * smoothstep(reach * 1.6, reach * 0.4, len); }
        gl_FragColor = vec4(mix(clamp(1.0 - sum * 0.30, 0.0, 1.0), 1.0, smoothstep(60.0, 130.0, -p.z)), 0.0, 0.0, 1.0); }` }));
    this.finish = new FullScreenQuad(new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: this.uniforms, vertexShader, fragmentShader: `${COMMON}
      uniform sampler2D colorTex, shadeTex; uniform mat4 back; uniform float blur, near0;
      void main(){ vec4 c = textureLod(colorTex, vUv, 0.0); float d = raw(vUv); vec3 p = viewAt(vUv, d);
        if (d < 0.99999) {
          // Average the contact shade over its noise pattern, ignoring other surfaces
          vec2 px = 2.0 / size; float ao = 0.0, w = 0.0; for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) { vec2 q = vUv + (vec2(x, y) - 1.0) * px; float k = exp(-abs(viewAt(q).z - p.z) * 6.0 / (1.0 - p.z * 0.05)); ao += textureLod(shadeTex, q, 0.0).r * k; w += k; }
          ao /= max(w, 0.001); float bright = dot(c.rgb, vec3(0.3, 0.6, 0.1)); c.rgb *= mix(ao, 1.0, smoothstep(0.8, 1.8, bright));
          float gloss = clamp(1.0 - c.a, 0.0, 1.0);
          if (gloss > 0.02) {
            vec3 n = normalize(cross(dFdx(p), dFdy(p))), eye = normalize(p); if (dot(n, eye) > 0.0) n = -n; vec3 r = reflect(eye, n); float t = 0.25 + grain(gl_FragCoord.xy) * 0.35, last = 0.0, found = 0.0; vec2 hit = vec2(0.0);
            for (int i = 0; i < ${steps}; i++) { vec3 s = p + r * t; vec4 h = proj * vec4(s, 1.0); vec2 q = h.xy / h.w * 0.5 + 0.5; if (h.w <= 0.0 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) break;
              float behind = viewAt(q).z - s.z; if (behind > 0.02) { if (behind < 0.6 + (t - last) * 1.6) { float a = last, z = t; for (int j = 0; j < 4; j++) { float m = (a + z) * 0.5; vec3 e = p + r * m; vec4 g = proj * vec4(e, 1.0); q = g.xy / g.w * 0.5 + 0.5; if (viewAt(q).z > e.z) z = m; else a = m; } hit = q; found = 1.0; } break; }
              last = t; t *= ${(90 ** (1 / steps) * 1.13).toFixed(3)}; }
            vec2 edge = smoothstep(vec2(0.0), vec2(0.08), hit) * smoothstep(vec2(1.0), vec2(0.92), hit); float f = (0.05 + 0.95 * pow(1.0 - max(dot(-eye, n), 0.0), 4.0)) * gloss * found * edge.x * edge.y;
            if (f > 0.003) c.rgb = mix(c.rgb, min(textureLod(colorTex, hit, 0.0).rgb, vec3(3.0)), clamp(f, 0.0, 0.9));
          }
        }
        if (blur > 0.0 && -p.z > near0) {
          vec4 was = back * vec4(p, 1.0); vec2 v = (vUv - (was.xy / was.w * 0.5 + 0.5)) * blur; float l = length(v); v *= min(1.0, 0.035 / max(l, 1e-5));
          if (l > 0.0012) { vec3 sum = c.rgb; float w = 1.0, j = grain(gl_FragCoord.xy + 7.0) - 0.5; for (int i = 1; i <= ${taps}; i++) { vec2 q = vUv - v * ((float(i) + j) / ${taps}.0); float k = step(near0, -viewAt(q).z); sum += min(textureLod(colorTex, q, 0.0).rgb, vec3(6.0)) * k; w += k; } c.rgb = sum / w; }
        }
        gl_FragColor = vec4(c.rgb, 1.0); }` }));
  }
  /** @param near0 metres from the camera that stay sharp; blur 0 turns motion blur off */
  prepare(camera, { near0 = 0, blur = 0, cut = false }) {
    const u = this.uniforms;
    camera.updateMatrixWorld();
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.fresh || cut) this.before.copy(this.now);
    u.proj.value.copy(camera.projectionMatrix);
    u.unproj.value.copy(camera.projectionMatrixInverse);
    u.back.value.multiplyMatrices(this.before, camera.matrixWorld);
    u.blur.value = blur;
    u.near0.value = near0;
    this.before.copy(this.now);
    this.fresh = false;
  }
  setSize(w, h) {
    this.uniforms.size.value.set(w, h);
    this.shade.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
  }
  render(gl, writeBuffer, readBuffer) {
    const u = this.uniforms;
    u.depthTex.value = readBuffer.depthTexture;
    u.colorTex.value = readBuffer.texture;
    gl.setRenderTarget(this.shade);
    this.occlusion.render(gl);
    gl.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.finish.render(gl);
  }
  dispose() {
    this.shade.dispose();
    for (const q of [this.occlusion, this.finish]) { q.material.dispose(); q.dispose(); }
  }
}
