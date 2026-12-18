// All the shaders share a warm, display-referred palette. Keep the edges
// crisp in the main pass and add their soft light back at multiple scales.
import {
  LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry,
  Scene, ShaderMaterial, WebGLRenderTarget,
} from 'three'

const noise = /* glsl */ `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.,0.)), f.x),
               mix(hash(i + vec2(0.,1.)), hash(i + 1.), f.x), f.y);
  }
  float vapor(vec2 p) {
    return noise(p) * .54 + noise(p * 2.1 + 6.7) * .27
         + noise(p * 4.2 + 5.2) * .13 + noise(p * 8.5) * .06;
  }
`

export const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPosition;
  void main() {
    vUv = uv;
    vPosition = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vPosition, 1.);
  }
`

export const silk = /* glsl */ `
  uniform float flow;
  uniform float light;
  uniform float heat;
  uniform vec3 eye;
  varying vec2 vUv;
  varying vec3 vPosition;
  ${noise}

  void main() {
    float along = fract(vUv.x);
    float band = floor(vUv.x);
    float crosswise = vUv.y;
    float fade = smoothstep(0., .14, along) * (1. - smoothstep(.78, 1., along));
    float t = flow * (band == 1. ? -1. : 1.);

    // Two sliding layers of advected noise give the fabric moving folds,
    // with bright threads stretching along the direction of travel.
    vec2 p = vec2(vUv.x * 17. + t * 1.3, crosswise * 2.7);
    float fold = vapor(p * vec2(.68, .59) - vec2(.38*t, .33*t));
    p.y += 3.2 * (fold - .5) + .4 * sin(p.x - t);
    float cloud = vapor(p + vec2(0., t * .16));
    float streak = vapor(p * vec2(1.05, 2.9) + vec2(t * .5, 0.));
    float silk = .38 * fold + .37 * cloud + .25 * streak;
    float caustic = pow(1. - abs(cloud * 2. - 1.), 9.);

    float d = min(crosswise, 1. - crosswise);
    float pixel = max(.001, fwidth(crosswise));
    float rim = exp(-d * 17.) * .28 + (1. - smoothstep(0., .01 + pixel, d)) * .68;
    vec3 normal = normalize(cross(dFdx(vPosition), dFdy(vPosition)));
    float glint = pow(1. - abs(normal.z), 1.8);
    float depth = smoothstep(-.86, .86, vPosition.z);
    float wave = .5 + .5 * sin(vUv.x * 29. + crosswise * 2. - t * 1.7);
    float intensity = .65 + 1.46 * (silk - .5) + .13 * caustic + .19 * wave
                    + .27 * glint + rim;
    intensity *= (.50 + .76 * depth) * light;
    intensity *= .76 + .24 * fade;
    vec3 gold = vec3(smoothstep(.04, .60, intensity),
                     smoothstep(.02, 1.26 + heat * .28, intensity),
                     smoothstep(1.03, 1.84, intensity) * .88);
    float opacity = clamp(.07 + .31 * depth + silk * .62 + rim + .19 * glint + .12 * wave, 0., 1.);
    // The thin material transmits the glow of the core when it crosses it.
    vec2 projected = vPosition.xy * cameraPosition.z / (cameraPosition.z - vPosition.z);
    float toEye = distance(projected, eye.xy * cameraPosition.z / (cameraPosition.z - eye.z));
    opacity *= mix(.24, 1., smoothstep(.03, .37, toEye));
    gl_FragColor = vec4(gold, opacity * fade);
  }
`

export const nucleus = /* glsl */ `
  uniform float flow;
  uniform float light;
  uniform float heat;
  varying vec2 vUv;
  ${noise}
  void main() {
    vec2 p = (vUv - .5) * 2.;
    float radial = length(p);
    float smoke = vapor(p * 10. - flow * .72);
    float r = radial * (.78 + .45 * smoke);
    float glow = .88 * exp(-r * 7.) + .16 * exp(-r * 3.8);
    glow += .15 * smoke * exp(-r * 3.6);
    float hot = exp(-r*r * 58.);
    vec3 c = glow * vec3(1.7, 1.1 - heat * .45, .025)
           + hot * vec3(1.55, 1.54, .24 + .57 * heat)
           + vec3(1., 1., .35) * exp(-r*r*200.);
    gl_FragColor = vec4(c * light * (1. - smoothstep(.6, 1., radial)), 1.);
  }
`

const bloom = /* glsl */ `
  uniform sampler2D frame;
  uniform float size;
  varying vec2 vUv;

  vec3 halo(float spread) {
    // Sample a ring halfway between mip levels to hide texel boundaries.
    float lod = log2(size * spread);
    vec2 offset = vec2(spread * .61, 0.);
    vec3 s = textureLod(frame, vUv, lod).rgb * 2.;
    s += textureLod(frame, vUv + offset.xy, lod).rgb;
    s += textureLod(frame, vUv - offset.xy, lod).rgb;
    s += textureLod(frame, vUv + offset.yx, lod).rgb;
    s += textureLod(frame, vUv - offset.yx, lod).rgb;
    return s / 6.;
  }

  void main() {
    vec3 surface = textureLod(frame, vUv, 0.).rgb;
    vec3 mist = halo(.007) * .30 + halo(.021) * .28 + halo(.051) * .22 + halo(.105) * .15;
    mist *= vec3(1., .88, .43);
    vec3 color = surface + mist * (.99 - surface * .81);
    color.b += .28 * mist.g * smoothstep(.57, 1., surface.g);
    gl_FragColor = vec4(color, 1.);
  }
`

export function createBloom(renderer) {
  const frame = new WebGLRenderTarget(1, 1, {
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    samples: 4,
    depthBuffer: false,
  })
  const screen = new Scene()
  const ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 2)
  const uniforms = { frame: { value: frame.texture }, size: { value: 1 } }
  const material = new ShaderMaterial({ uniforms, vertexShader, fragmentShader: bloom })
  screen.add(new Mesh(new PlaneGeometry(2, 2), material))
  return {
    resize(size) {
      frame.setSize(size, size)
      uniforms.size.value = size
    },
    draw(scene, camera) {
      renderer.setRenderTarget(frame)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(screen, ortho)
    },
  }
}
