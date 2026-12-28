import { ACESFilmicToneMapping, HalfFloatType, PCFShadowMap, Vector2, WebGLRenderer, WebGLRenderTarget } from 'three';
import { ScreenEffects, sceneTarget } from './ScreenEffects.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY = {
  low: { pixelRatio: 0.8, samples: 0, bloom: false, trees: 90, particles: 0.4, cover: 0, coverDensity: 0, reflect: 0, screen: null },
  medium: { pixelRatio: 1, samples: 2, bloom: true, trees: 190, particles: 0.8, cover: 4, coverDensity: 90, reflect: 512, screen: { steps: 16, taps: 5 } },
  high: { pixelRatio: 1.5, samples: 4, bloom: true, trees: 320, particles: 1, cover: 6, coverDensity: 130, reflect: 1024, screen: { steps: 28, taps: 8 } },
};
export const SHADOW_SIZE = { off: 0, low: 1024, medium: 2048, high: 4096 };

/** WebGL output: tone mapping, multisampling and bloom, sized by the quality preset. */
export class Renderer {
  constructor(parent) {
    this.gl = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gl.toneMapping = ACESFilmicToneMapping;
    this.gl.shadowMap.type = PCFShadowMap;
    this.gl.info.autoReset = false;
    parent.append(this.gl.domElement);
    addEventListener('resize', () => this.resize());
  }
  get canvas() {
    return this.gl.domElement;
  }

  configure(settings) {
    this.quality = QUALITY[settings.quality];
    this.scale = settings.scale;
    this.auto = settings.autoScale ? 1 : null;
    this.slow = 0;
    this.gl.shadowMap.enabled = settings.shadows !== 'off';
    this.motionBlur = settings.motionBlur;
    this.composer?.dispose();
    this.effects?.dispose();
    this.effects = null;
    const { screen, samples } = this.quality, target = screen ? sceneTarget(samples) : new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples });
    this.composer = new EffectComposer(this.gl, target);
    this.pass = new RenderPass(null, null);
    this.composer.addPass(this.pass);
    if (screen) this.composer.addPass((this.effects = new ScreenEffects(screen)));
    if (this.quality.bloom) {
      this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.22, 0.35, 1.0);
      // Sun glints are hundreds of times brighter than white: cap them so they glow no more than a lamp
      const bright = this.bloom.materialHighPassFilter;
      bright.fragmentShader = bright.fragmentShader.replace('65504.0', '2.0');
      // The glow is soft, so half resolution looks the same for a quarter of the work
      const { setSize } = this.bloom;
      this.bloom.setSize = (w, h) => setSize.call(this.bloom, w / 2, h / 2);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.resize();
  }
  resize() {
    if (!this.composer) return;
    const ratio = Math.min(devicePixelRatio, this.quality.pixelRatio) * this.scale * (this.auto ?? 1);
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(innerWidth, innerHeight);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(innerWidth, innerHeight);
  }
  /** Build every shader a scene needs, side by side and without freezing the page. */
  async compile(scene, camera) {
    this.gl.setRenderTarget(this.composer.renderTarget1); // shaders differ between a target and the screen
    const done = this.gl.compileAsync(scene, camera);
    this.gl.setRenderTarget(null);
    await done;
  }
  /** Trade resolution for smoothness when frames stay slow. Steps down only, so it never hunts. */
  adapt(dt) {
    if (this.auto === null || this.auto <= 0.6) return;
    this.slow = Math.max(0, this.slow + (dt > 1 / 48 ? dt : -dt * 0.5));
    if (this.slow < 2) return;
    this.slow = 0;
    this.auto -= 0.1;
    this.resize();
  }
  /** @param view how to treat motion: { near0, dt, cut } */
  render(scene, camera, { near0 = 0, dt = 0, cut = true } = {}) {
    this.gl.info.reset();
    const aspect = innerWidth / innerHeight;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    this.pass.scene = scene;
    this.pass.camera = camera;
    // Blur as a film camera would: half of each 1/60 s, whatever the real frame time
    this.effects?.prepare(camera, { near0, cut, blur: this.motionBlur && dt > 0 ? Math.min(0.5 / (dt * 60), 0.7) : 0 });
    this.composer.render();
  }
}
