import * as T from 'three/webgpu';
import { float, mix, pass, screenUV, screenSize, uniform, vec2, vec4, vec3 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { Look } from './settings.ts';

// One depth pass supplies both contact shading and focus. The hall sits
// behind the alpha canvas, so it never affects autofocus or occlusion.
export function effects(renderer: T.WebGPURenderer, scene: T.Scene, lens: T.PerspectiveCamera) {
  const pipeline = new T.RenderPipeline(renderer);
  const layer = pass(scene, lens);
  const image = layer.getTextureNode('output');
  const depth = layer.getTextureNode('depth');
  const distance = layer.getViewZNode().negate();
  // Three supports null to reconstruct normals from depth. Its declaration
  // currently requires a Node even for this mode.
  const contact = ao(depth, null!, lens);
  contact.resolutionScale = .5;
  contact.radius.value = .42;
  contact.thickness.value = .46;
  contact.samples.value = 8;
  const glow = bloom(image, .25, .46, .8);
  glow.setResolutionScale(.5);

  const shadow = uniform(.5);
  const aperture = uniform(1);
  const focus = uniform(24);
  const range = uniform(8);
  const fog = uniform(.1);
  const edges = uniform(.3);
  const colour = uniform(1);
  // Twelve aperture samples, with blurring proportional to distance from
  // the focal plane. Guard the alpha silhouette at the edge of the table.
  const radius = distance.sub(focus).abs().div(range).smoothstep(.12, 1).mul(aperture);
  let sum = image.rgb.mul(2);
  let weight: T.Node<'float'> = float(2);
  for (let i = 0; i < 12; i++) {
    const theta = i * 2.39996;
    const r = Math.sqrt((i + .5) / 12);
    const offset = vec2(Math.sin(theta) * r, Math.cos(theta) * r).mul(radius).div(screenSize);
    const sample = image.sample(screenUV.add(offset));
    sum = sum.add(sample.rgb.mul(sample.a));
    weight = weight.add(sample.a);
  }
  const occlusion = mix(float(1), contact.getTextureNode().r, shadow);
  const lit = sum.div(weight).mul(occlusion).add(glow.rgb);
  const grey = lit.dot(vec3(.2126, .7152, .0722));
  const graded = mix(vec3(grey), lit, colour);
  const mist = distance.sub(focus).div(range).smoothstep(-.35, 1.25).mul(fog);
  const edge = screenUV.sub(.5).length().smoothstep(.23, .74).mul(edges);
  const film = mix(graded, vec3(.32, .29, .265), mist).mul(edge.oneMinus());
  pipeline.outputNode = vec4(film.mul(image.a), image.a);

  return (settings: Look, targetDistance: number) => {
    focus.value = targetDistance + settings.focus / 10;
    range.value = Math.max(1.8, targetDistance * .29);
    aperture.value = settings.blur / 10 * Math.min(1.6, renderer.getPixelRatio());
    shadow.value = settings.contact / 100;
    fog.value = settings.haze / 300;
    edges.value = settings.vignette / 100;
    colour.value = settings.saturation / 100;
    glow.strength.value = settings.glow / 100;
    pipeline.render();
  };
}
