import {
  AdditiveBlending, BufferAttribute, BufferGeometry, MathUtils, Mesh, PerspectiveCamera,
  PlaneGeometry, Points, Scene, ShaderMaterial, Vector2, WebGLRenderer,
} from 'three'
import { createRibbons } from './ribbons.js'
import { createBloom, nucleus, vertexShader } from './light.js'
import { poses } from './poses.js'

const { sin, cos, PI } = Math
const { smoothstep, damp } = MathUtils
const diameter = 4.8

function createSparks(uniforms) {
  const geometry = new BufferGeometry()
  const seeds = Float32Array.from({ length: 3 * 145 }, () => Math.random())
  geometry.setAttribute('position', new BufferAttribute(seeds, 3))
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float flow;
      uniform float resolution;
      uniform vec2 trail;
      varying float strength;
      void main() {
        float life = fract(position.x + flow * (.09 + .12 * position.y));
        float angle = 6.283 * position.y + life * 1.8;
        float radius = .65 + life * (.49 + .89 * position.z);
        vec3 p = vec3(cos(angle), sin(angle), position.z - .5) * radius;
        p.xy -= trail * life * .53;
        strength = pow(sin(life * 3.14159), 2.) * (.48 + .36 * cos(flow * 3. + angle * 9.));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        gl_PointSize = resolution * (.015 + .03 * position.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float strength;
      void main() {
        float r = length(gl_PointCoord - .5);
        float falloff = exp(-85. * r * r) + .21 * exp(-16. * r * r);
        gl_FragColor = vec4(1., .68, .09, falloff * strength);
      }
    `,
  })
  return new Points(geometry, material)
}

export function createWisp(canvas) {
  const renderer = new WebGLRenderer({ canvas, alpha: false })
  const bloom = createBloom(renderer)
  const scene = new Scene()
  const distance = 9
  const camera = new PerspectiveCamera(2 * Math.atan(diameter / (2 * distance)) * 180 / PI, 1, .1, 20)
  camera.position.z = distance
  const gaze = new Vector2()
  const drag = new Vector2()
  const uniforms = {
    flow: { value: 0 }, light: { value: 1 }, heat: { value: 0 },
    resolution: { value: 1 }, trail: { value: drag },
  }
  const core = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    uniforms, vertexShader, fragmentShader: nucleus, transparent: true,
    depthWrite: false, blending: AdditiveBlending,
  }))
  const ribbons = createRibbons({ ...uniforms, eye: { value: core.position } })
  core.renderOrder = 1
  scene.add(core, ribbons.mesh, createSparks(uniforms))

  const weights = { neutral: 1, sadness: 0, joy: 0, anger: 0, annoyance: 0 }
  const targets = { ...weights }
  const moods = Object.keys(weights)
  let t = 0
  let radius = 1
  let size = 1
  function resize(bodyRadius) {
    radius = bodyRadius
    size = diameter * radius
    const pixels = Math.min(1250, Math.round(size * Math.max(1.15, devicePixelRatio)))
    renderer.setSize(pixels, pixels, false)
    canvas.style.width = canvas.style.height = size + 'px'
    uniforms.resolution.value = pixels / diameter
    bloom.resize(pixels)
  }

  function draw(dt, state) {
    let cx = 0
    let cy = 0
    let energy = 0
    let rate = 0
    for (const mood of moods) {
      const { core, rate: tempo } = poses[mood]
      // Two stages ease both ends and preserve momentum on a change of mind.
      targets[mood] = damp(targets[mood], Number(state.mood === mood), 7, dt)
      weights[mood] = damp(weights[mood], targets[mood], 7, dt)
      const weight = weights[mood]
      cx += core[0] * weight
      cy += core[1] * weight
      energy += core[2] * weight
      rate += tempo * weight
    }
    t += dt * rate
    const { joy, sadness, anger, annoyance } = weights
    const { pulse, speak, twirl } = state.effects
    const burst = sin(PI * pulse) ** 2 * (.66 - .34 * cos(6 * PI * pulse))
    const syllable = sin(PI * speak) ** 2 * (.52 + .29 * sin(39 * speak) + .19 * sin(73 * speak))
    const turn = smoothstep(twirl, 0, 1) * 2 * PI
    const travel = state.velocity
    const follow = 1 - Math.exp(-7 * dt)
    drag.x += (Math.tanh(travel.x / (4 * radius)) - drag.x) * follow
    drag.y += (Math.tanh(-travel.y / (4 * radius)) - drag.y) * follow
    const dx = state.pointer.x - state.position.x
    const dy = state.position.y - state.pointer.y
    const tracking = state.tracking ? 1 / Math.hypot(dx, dy, radius * .85) : 0
    gaze.x = damp(gaze.x, dx * tracking, 8, dt)
    gaze.y = damp(gaze.y, dy * tracking, 8, dt)
    const sway = .83 - .4 * anger - .35 * annoyance
    const lift = (.046 + .057 * joy) * sin(t * 1.55) + .024 * cos(t * 2.4) + .16 * sin(turn * .5)
    const x = state.position.x + radius * .042 * sin(t * .81)
    const y = state.position.y - radius * lift
    canvas.style.transform = 'translate3d(' + (x - size / 2) + 'px,' + (y - size / 2) + 'px,0)'

    const shiver = .022 * anger + .047 * syllable
    // Keep the eye inside the smaller opening in the more closed poses.
    const reach = 1 - .4 * annoyance - .3 * sadness - .24 * anger
    core.position.set(
      cx + gaze.x * .165 * reach + .032 * sin(t * 2.4) + shiver * sin(42 * t) + drag.x * .12,
      cy + gaze.y * .138 * reach + .025 * cos(t * 2.1) + shiver * sin(51 * t) + drag.y * .12,
      .25,
    )
    core.scale.setScalar(1.44 * energy * (1 + .067 * sin(t * 3.2) + .6 * syllable + .85 * burst))
    uniforms.flow.value = t
    uniforms.heat.value = anger
    uniforms.light.value = 1 - .24 * sadness + .072 * joy + .05 * anger + .15 * syllable + .3 * burst
    const body = ribbons.mesh
    body.rotation.set(
      sway * .15 * sin(.91 * t) - .07 * gaze.y + .22 * drag.y,
      sway * .21 * sin(.7 * t) + .085 * gaze.x - .21 * drag.x + turn,
      .15 * sway * sin(t * .78) + .075 * cos(1.47 * t) - .24 * drag.x + .26 * sin(turn),
    )
    body.scale.setScalar(1 + .024 * sin(2 * t) + .17 * burst + .045 * syllable)
    ribbons.update(weights, t, drag)
    bloom.draw(scene, camera)
  }
  return { resize, draw }
}
