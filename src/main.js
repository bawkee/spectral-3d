import { MathUtils, Vector2 } from 'three'
import { createWisp } from './wisp.js'

const stage = document.querySelector('#stage')
const panel = document.querySelector('.dock')
const header = document.querySelector('header')
const pause = document.querySelector('#pause')
const fullscreen = document.querySelector('#fullscreen')
const animate = document.querySelector('#animate')
const actions = document.querySelector('#actions')
const speed = document.querySelector('#speed')
const moods = document.querySelectorAll('[data-mood]')
const effects = document.querySelectorAll('[data-action]')
const durations = { pulse: 1.6, twirl: 1.85, speak: 2.8 }
const state = {
  position: new Vector2(),
  velocity: new Vector2(),
  pointer: new Vector2(),
  tracking: false,
  mood: 'neutral',
  paused: false,
  effects: { twirl: 1, pulse: 1, speak: 1 },
}
const center = new Vector2()
const target = new Vector2()
let flight
let radius
let wisp
try {
  wisp = createWisp(stage.querySelector('canvas'))
} catch (error) {
  document.querySelector('#error').hidden = false
  throw error
}

function resize() {
  const top = header.getBoundingClientRect().bottom
  const bottom = panel.getBoundingClientRect().top
  center.set(stage.clientWidth / 2, (top + bottom) / 2)
  radius = Math.max(35, Math.min((bottom - top) * .257, stage.clientWidth * .234))
  state.position.copy(center)
  state.velocity.set(0, 0)
  flight = null
  wisp.resize(radius)
  wisp.draw(0, state)
}

function toggleIcon(button, active, label) {
  button.classList.toggle('active', active)
  button.setAttribute('aria-label', label)
  button.title = label
}

function setPaused(paused) {
  state.paused = paused
  toggleIcon(pause, paused, paused ? 'Play' : 'Pause')
}

function glide(x, y) {
  setPaused(false)
  const margin = radius * .86
  const dock = panel.getBoundingClientRect()
  const overDock = x >= dock.left - margin && x <= dock.right + margin
  const floor = overDock ? dock.top : stage.clientHeight
  target.set(
    MathUtils.clamp(x, margin, stage.clientWidth - margin),
    MathUtils.clamp(y, margin, floor - margin),
  )
  const distance = state.position.distanceTo(target)
  const duration = .62 + .76 * Math.min(1, distance / (radius * 4))
  const start = state.position.clone()
  // Match incoming velocity when redirecting mid-flight. A slight lift
  // at mid-arc keeps a long horizontal trip buoyant.
  flight = {
    start,
    tangent: state.velocity.clone().multiplyScalar(duration).clampLength(0, distance * 1.4),
    lift: Math.min(distance * .16, radius * .55, Math.min(start.y, target.y) * .35),
    progress: 0,
    duration,
  }
}

function move(dt) {
  if (!flight) return
  const { start, tangent, duration, lift } = flight
  flight.progress = Math.min(1, flight.progress + dt / duration)
  const u = flight.progress
  const blend = u * u * (3 - 2 * u)
  state.position.lerpVectors(start, target, blend).addScaledVector(tangent, u * (1 - u) ** 2)
  state.position.y -= lift * Math.sin(Math.PI * u) ** 2
  state.velocity.subVectors(target, start).multiplyScalar(6 * u * (1 - u))
  state.velocity.addScaledVector(tangent, (1 - u) * (1 - 3 * u))
  state.velocity.y -= lift * Math.PI * Math.sin(2 * Math.PI * u)
  state.velocity.divideScalar(duration)
  if (u === 1) flight = null
}

function showActions(visible) {
  actions.hidden = !visible
  animate.setAttribute('aria-expanded', visible)
}

animate.addEventListener('click', () => showActions(actions.hidden))
document.addEventListener('pointerdown', event => {
  if (!actions.contains(event.target) && !animate.contains(event.target)) showActions(false)
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !actions.hidden) {
    showActions(false)
    animate.focus()
  }
})
for (const button of moods) {
  button.addEventListener('click', () => {
    state.mood = button.dataset.mood
    for (const other of moods) other.setAttribute('aria-pressed', other === button)
    showActions(false)
    setPaused(false)
  })
}
for (const button of effects) {
  button.addEventListener('click', () => {
    const name = button.dataset.action
    if (state.effects[name] === 1) state.effects[name] = 0
    button.classList.add('playing')
    setPaused(false)
  })
}
speed.addEventListener('input', () => {
  document.querySelector('output').value = speed.value + '×'
})
pause.addEventListener('click', () => setPaused(!state.paused))
document.querySelector('#center').addEventListener('click', () => glide(center.x, center.y))
fullscreen.hidden = !document.fullscreenEnabled
fullscreen.addEventListener('click', async () => {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
})
document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement)
  toggleIcon(fullscreen, active, active ? 'Exit fullscreen' : 'Fullscreen')
})
window.addEventListener('pointermove', event => {
  state.tracking = true
  state.pointer.set(event.clientX, event.clientY)
})
document.documentElement.addEventListener('pointerleave', () => { state.tracking = false })
stage.addEventListener('click', event => glide(event.clientX, event.clientY))
window.addEventListener('resize', resize)

let last = performance.now()
function frame(now) {
  const dt = MathUtils.clamp((now - last) / 1000, 0, .075) * speed.valueAsNumber
  last = now
  if (!state.paused) {
    move(dt)
    for (const button of effects) {
      const name = button.dataset.action
      if (state.effects[name] < 1) {
        state.effects[name] = Math.min(1, state.effects[name] + dt / durations[name])
        if (state.effects[name] === 1) button.classList.remove('playing')
      }
    }
    wisp.draw(dt, state)
  }
  requestAnimationFrame(frame)
}
resize()
requestAnimationFrame(frame)
