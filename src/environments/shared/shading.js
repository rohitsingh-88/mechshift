import { Color, Vector4 } from 'three';

/**
 * Adds a named change to a built-in material. `vertex` and `fragment` are [anchor, code] pairs:
 * the anchor is replaced by the code, and `@` in the code stands for the original anchor.
 */
export function patch(material, name, { uniforms = {}, vertexHead = '', fragmentHead = '', vertex = [], fragment = [] }) {
  const list = (material.userData.patches ??= []);
  if (list.some((p) => p.name === name)) return material;
  list.push({ name, uniforms, vertexHead, fragmentHead, vertex, fragment });
  const apply = (source, pairs) => pairs.reduce((s, [anchor, code]) => {
    if (!s.includes(anchor)) throw new Error(`Shader patch ${name}: no ${anchor}`);
    return s.replace(anchor, () => code.replace('@', anchor));
  }, source);
  material.onBeforeCompile = (shader) => {
    for (const p of list) {
      Object.assign(shader.uniforms, p.uniforms);
      shader.vertexShader = `${p.vertexHead}\n` + apply(shader.vertexShader, p.vertex);
      shader.fragmentShader = `${p.fragmentHead}\n` + apply(shader.fragmentShader, p.fragment);
    }
  };
  material.customProgramCacheKey = () => list.map((p) => p.name).join('|');
  return material;
}

/** World-space position and geometric normal inside any built-in lit material. */
export const WORLD_POS = '(cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz)';
export const WORLD_NORMAL = 'normalize((vec4(normal, 0.0) * viewMatrix).xyz)';

/** Haze that thickens with distance, lies in low ground and glows towards the sun. */
export const AIR = `
uniform vec3 airColor, airSun, airSunDir; uniform vec4 airLayer;
vec3 airlight(vec3 c, vec3 world) {
  vec3 ray = world - cameraPosition; float len = length(ray); ray /= max(len, 0.001);
  float a = max(cameraPosition.y, 0.0) / airLayer.z, b = max(world.y, 0.0) / airLayer.z, d = b - a;
  float low = abs(d) < 0.01 ? exp(-a) : (exp(-a) - exp(-b)) / d;
  float fog = 1.0 - exp(-max(0.0, len - airLayer.w) * (airLayer.x + airLayer.y * low));
  float s = max(dot(ray, airSunDir), 0.0);
  return mix(c, airColor + airSun * (s * s * 0.25 + pow(s, 9.0) * 0.6), fog);
}`;
/** @param o.density per metre everywhere, o.mist extra near the ground, o.height mist depth, o.clear haze-free metres */
export const airUniforms = ({ color, sun, sunDir, density, mist, height, clear = 0 }) => ({
  airColor: { value: new Color(color) }, airSun: { value: new Color(sun) }, airSunDir: { value: sunDir.clone() },
  airLayer: { value: new Vector4(density, mist, height, clear) },
});
/** Give every lit material in a scene (or one material) the same atmosphere, replacing the engine's plain fog. */
export function applyAtmosphere(target, uniforms) {
  const visit = (material) => {
    for (const m of [material].flat()) {
      if (!(m?.isMeshStandardMaterial || m?.isMeshLambertMaterial) || !m.fog) continue;
      patch(m, 'air', { uniforms, fragmentHead: AIR, fragment: [['#include <fog_fragment>', `gl_FragColor.rgb = airlight(gl_FragColor.rgb, ${WORLD_POS});`]] });
    }
  };
  if (target.isMaterial) visit(target);
  else target.traverse((o) => visit(o.material));
}

/** Surface relief from a height value the shader has already sampled. */
export const RELIEF = `
vec3 relief(vec3 view, vec3 n, float h, float amount) {
  vec3 dx = dFdx(view), dy = dFdy(view), r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (clamp(dFdx(h), -0.2, 0.2) * r1 + clamp(dFdy(h), -0.2, 0.2) * r2);
  return normalize(abs(det) * n - amount * g);
}`;

/**
 * Wind for plants. The `sway` attribute holds (bend, flutter) per vertex: bend moves the whole
 * plant, flutter shakes single leaves. The push is computed in world space, then taken into the
 * plant's own space so it matches in the shadow pass.
 */
export function wind(material, time, strength = 1) {
  return patch(material, `wind${strength}`, {
    uniforms: { windTime: time },
    vertexHead: 'uniform float windTime; attribute vec2 sway;\n',
    vertex: [['#include <begin_vertex>', `@
      #ifdef USE_INSTANCING
      {
        vec3 at = instanceMatrix[3].xyz; mat3 basis = mat3(instanceMatrix);
        float gust = 0.55 + 0.45 * sin(windTime * 0.55 - at.x * 0.035 - at.z * 0.05);
        float swing = sin(windTime * 1.15 + at.x * 0.21 + at.z * 0.17) * 0.5 + 0.5;
        vec3 push = vec3(0.8, 0.0, 0.6) * sway.x * gust * (0.35 + swing * 0.65);
        float ph = dot(position, vec3(2.1, 1.3, 2.7)) + at.x;
        push += vec3(sin(windTime * 4.3 + ph), sin(windTime * 5.1 + ph * 1.3) * 0.7, cos(windTime * 3.9 + ph)) * sway.y * gust;
        transformed += (push * ${strength.toFixed(2)}) * basis / dot(basis[0], basis[0]);
      }
      #endif`]],
  });
}
