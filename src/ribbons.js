import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, DynamicDrawUsage,
  MathUtils, Mesh, ShaderMaterial, Vector3,
} from 'three'
import { poses } from './poses.js'
import { silk, vertexShader } from './light.js'

const spans = 144
const across = 8
const stride = across + 1
const { sin, cos, PI } = Math
const { smoothstep } = MathUtils

// Width and twist are independent of the path. Each bend travels down
// the length of the strip while the free ends sweep through larger arcs.
function twistAt(u, band, t) {
  const ripple = .54 * sin(13 * u - 1.65 * t + band) + .28 * sin(24 * u + t)
  if (band === 2) return .98 * cos(13 * u + .7) + ripple
  return 1.05 * cos(12 * u - .9) + ripple + .27 * sin(t + band)
}

export function createRibbons(uniforms) {
  const curves = poses.neutral.ribbons.map(knots =>
    new CatmullRomCurve3(knots.map(point => new Vector3(...point))))
  const count = curves.length * (spans + 1) * stride
  const positions = new BufferAttribute(new Float32Array(count * 3), 3)
  const uv = new BufferAttribute(new Float32Array(count * 2), 2)
  const indices = new BufferAttribute(new Uint16Array(curves.length * spans * across * 6), 1)
  const sections = []
  for (let band = 0; band < curves.length; band++) {
    for (let i = 0; i <= spans; i++) {
      const start = (band * (spans + 1) + i) * stride
      for (let j = 0; j <= across; j++) {
        uv.setXY(start + j, band + i / spans * .99999, j / across)
      }
      if (i < spans) sections.push({ start, depth: 0 })
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions.setUsage(DynamicDrawUsage))
  geometry.setAttribute('uv', uv)
  geometry.setIndex(indices.setUsage(DynamicDrawUsage))
  const material = new ShaderMaterial({
    uniforms, vertexShader, fragmentShader: silk, side: DoubleSide,
    transparent: true, depthWrite: false, forceSinglePass: true,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  const path = Array.from({ length: spans + 1 }, () => new Vector3())
  const tangent = new Vector3()
  const side = new Vector3()
  const normal = new Vector3()
  const vertex = new Vector3()

  function bend(curve, band, weights, t, drag) {
    curve.points.forEach((point, index) => {
      point.set(0, 0, 0)
      for (const [mood, weight] of Object.entries(weights)) {
        const [x, y, z] = poses[mood].ribbons[band][index]
        point.x += x * weight
        point.y += y * weight
        point.z += z * weight
      }
    })
    for (let i = 0; i <= spans; i++) {
      const u = i / spans
      const p = curve.getPoint(u, path[i])
      const free = (1 - smoothstep(u, 0, .28)) + smoothstep(u, .7, 1)
      const phase = band * 2.5 + 9 * u
      const amplitude = (.068 + .145 * free) * (1 - weights.sadness * .42)
      const lag = free * .55 + .13 * (1 - p.z)
      p.x += amplitude * (sin(phase + 1.11 * t) + .34 * cos(phase * 2.7 + 1.85 * t)) - drag.x * lag
      p.y += amplitude * (cos(phase - 1.4 * t) + .33 * sin(phase * 2 - t)) - drag.y * lag
      p.z += .14 * sin(phase + t * .95) + .09 * cos(phase * 1.94 - t * 1.3)
      if (band === 1) p.y += weights.annoyance * smoothstep(u, .7, 1) * .24 * sin(7 * t)
    }
  }

  function shape(band, time) {
    for (let i = 0; i <= spans; i++) {
      const u = i / spans
      // Average the tangent across tight turns to keep the twist continuous.
      tangent.subVectors(path[Math.min(spans, i + 8)], path[Math.max(0, i - 8)]).normalize()
      // Narrow the strip when it points straight at the camera.
      side.set(-tangent.y, tangent.x, 0)
      side.divideScalar(Math.max(.4, side.length()))
      side.applyAxisAngle(tangent, twistAt(u, band, time))
      normal.crossVectors(tangent, side)
      const end = smoothstep(u, 0, .31) * (1 - smoothstep(u, .66, 1))
      const width = (.008 + .157 * end) * (1 + .18 * sin(17 * u + time * 1.66 + band))
      const start = (band * (spans + 1) + i) * stride
      for (let j = 0; j <= across; j++) {
        const v = 2 * j / across - 1
        const fold = .26 * (1 - v * v) * sin(16 * u - time + band) + .044 * sin(5 * v + 18 * u - time)
        vertex.copy(path[i]).addScaledVector(side, width * v).addScaledVector(normal, width * fold)
        positions.setXYZ(start + j, vertex.x, vertex.y, vertex.z)
      }
    }
  }

  // Transparent bands pass through one another. Sort short strips in
  // camera depth each frame, retaining one draw call for the whole body.
  function sortStrips(rotation) {
    normal.set(0, 0, 1).applyQuaternion(rotation.clone().invert())
    for (const strip of sections) {
      strip.depth = vertex.fromBufferAttribute(positions, strip.start + across / 2).dot(normal)
    }
    sections.sort((a, b) => a.depth - b.depth)
    let offset = 0
    for (const { start } of sections) {
      for (let j = start; j < start + across; j++) {
        indices.setXYZ(offset, j, j + 1, j + stride)
        indices.setXYZ(offset + 3, j + stride, j + 1, j + stride + 1)
        offset += 6
      }
    }
    indices.needsUpdate = true
  }

  function update(weights, t, drag) {
    curves.forEach((curve, band) => {
      bend(curve, band, weights, t, drag)
      shape(band, t)
    })
    positions.needsUpdate = true
    sortStrips(mesh.quaternion)
  }
  return { mesh, update }
}
