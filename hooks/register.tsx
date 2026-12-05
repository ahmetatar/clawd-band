import type { EngineInterface, Register } from 'claude-code'

// A pixel Clawd living in the band above the prompt.
// Pixels are drawn with half blocks (two square pixels per terminal cell),
// particles and screen text as glyphs on top.
// While Claude works, each tool gets its own little scene: a terminal for
// Bash, a book for Read, a page and pencil for Edit/Write, a magnifier for
// Grep/Glob, an antenna for the web, mini Clawds for agents, a board for tasks.

const KEY = 'clawd'
const ROWS = 5
const H = ROWS * 2
const GROUND = H - 2 // pixel row the planted feet end on
const SHADOW_ROW = H - 1
const SPRITE_W = 11
const TICK_MS = 66 // ~15 fps
const SLEEP_AFTER_STEPS = Math.round((3 * 60 * 1000) / TICK_MS)
const DEFAULT = 0x01000000 // terminal default color, also "transparent pixel"
const GRAVITY = 0.55
const ACT_MIN = 26 // shortest a tool scene stays, in steps
const ACT_HOLD = 14 // how long a scene lingers after its tool answered

const C = {
  body: 0xd77757,
  light: 0xeb9a7e,
  dark: 0xb5583d,
  leg: 0xa9523a,
  eye: 0x1b1a1f,
  blush: 0xf2a39b,
  shadow: 0x4d4844,
}
const SPARK_FADE = [0xf6b79c, 0xeb9a7e, 0xd77757, 0xb5583d, 0x7a4a3a]
const WAVE_FADE = [0xc8f4ff, 0x9be8ff, 0x7fd6f0, 0x5aa9e6, 0x3d6fa8]
const SPIN = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']
const BRAILLE = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const MOON = ['◐', '◓', '◑', '◒']
const CONFETTI = ['✦', '✧', '•', '*', '+', '·']
const CONFETTI_COLORS = [0xd77757, 0xf4c430, 0x7fb2f0, 0x9bd39b, 0xe88fb8, 0xeb9a7e]
const SYNTAX = [0x8a4bd6, 0x2f74d0, 0x2c9a4a, 0xd77757, 0xb08800, 0x8a8a96]
const CODE_GLYPHS = ['{', '}', '(', ')', ';', '=', '<', '>', '/', '*']
const CODE_COLORS = [0xc678dd, 0x61afef, 0x98c379, 0xe5c07b, 0xe06c75]
const LEGS = [2, 4, 6, 8]

const TEST_RE = /\b(test|tests|jest|vitest|pytest|mocha|rspec|phpunit|ctest)\b/
const COMMIT_RE = /\bgit\s+commit\b/

type Mode =
  | 'drop'
  | 'walk'
  | 'look'
  | 'wave'
  | 'hop'
  | 'run'
  | 'ponder'
  | 'party'
  | 'dance'
  | 'sleep'
  | 'sit'
  | 'act'
type ActKind = 'bash' | 'read' | 'edit' | 'write' | 'search' | 'web' | 'agent' | 'todo' | 'tool'
type Act = {
  id: number
  kind: ActKind
  t: number
  endT: number | null
  ok: boolean | null
  command: string
  seed: number
  side: 1 | -1
}
type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  g: number
  life: number
  max: number
  glyph: string
  color: number
  fade?: readonly number[]
  glyphs?: readonly string[]
  wiggle?: boolean
  burst?: number // a rocket: bursts in this color when it dies
}
type Minion = { id: number; x: number; dir: 1 | -1; phase: 'out' | 'away' | 'back' }
type TaskStatus = 'pending' | 'in_progress' | 'completed'
type Timer = { cancel: () => void }

// Where the band is drawn
let cols = 0
let requestId: string | null = null
let collapsed = false
let timer: Timer | null = null
let inFlight = false
let backoff = 0
let ticks = 0

// Clawd's world
let step = 0
let lastActivity = 0
let working = false
let x = 0
let dir: 1 | -1 = 1
let mode: Mode = 'drop'
let modeT = 0
let alt = 14 // height above the ground, in pixels
let vh = 0
let dist = 0
let blink = 0
let look = 0
let hops = 0
let humming = 0
let parts: Particle[] = []

// Work
let act: Act | null = null
let actSeq = 0
let pendingParty = false
let minions: Minion[] = []
let rainT = 0
let nodT = 0
let fireworks = 0
let fireworkGap = 0
let taskSeq = 0
const tasks = new Map<string, TaskStatus>()
let shownTasks: TaskStatus[] = []

const rand = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!
const grounded = () => alt <= 0 && vh === 0
const at = <T,>(xs: readonly T[], f: number): T => xs[Math.max(0, Math.min(xs.length - 1, Math.floor(f * xs.length)))]!

function setMode(m: Mode, t = 0) {
  mode = m
  modeT = t
}

function jump(v: number) {
  if (grounded()) vh = v
}

function spawn(p: Partial<Particle> & { x: number; y: number; glyph: string; color: number; life: number }) {
  parts.push({ vx: 0, vy: 0, g: 0, max: p.life, ...p })
}

function emitSparks(px: number, py: number, n: number, colors = SPARK_FADE) {
  for (let i = 0; i < n; i++) {
    const life = Math.round(rand(12, 20))
    spawn({ x: px, y: py, vx: rand(-0.8, 0.8), vy: rand(-0.6, 0.1), glyph: '✻', glyphs: SPIN.slice(0, 6), color: colors[0]!, fade: colors, life })
  }
}

function emitConfetti(px: number, py: number, n: number) {
  for (let i = 0; i < n; i++) {
    spawn({
      x: px,
      y: py,
      vx: rand(-1.6, 1.6),
      vy: rand(-2.4, -0.9),
      g: 0.12,
      glyph: pick(CONFETTI),
      color: pick(CONFETTI_COLORS),
      life: Math.round(rand(28, 46)),
    })
  }
}

function emitDust(px: number, py: number, n: number) {
  for (let i = 0; i < n; i++) {
    spawn({
      x: px,
      y: py,
      vx: (i % 2 ? 1 : -1) * rand(0.5, 1.2),
      vy: rand(-0.2, 0),
      glyph: pick(['·', '∙', '˙']),
      color: 0x8c837c,
      life: Math.round(rand(6, 10)),
    })
  }
}

function burst(px: number, py: number, color: number) {
  const n = 12
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const s = rand(0.9, 1.3)
    spawn({
      x: px,
      y: py,
      vx: Math.cos(a) * s * 1.6,
      vy: Math.sin(a) * s,
      g: 0.04,
      glyph: pick(['✦', '*', '+', '·', '✧']),
      color,
      fade: [0xffffff, color, color, 0x6a6a72],
      life: Math.round(rand(14, 20)),
    })
  }
  spawn({ x: px, y: py, glyph: '✺', color: 0xffffff, life: 3 })
}

// A small seeded generator, so a scene's code lines stay put frame to frame
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// One line of code on the page: [x offset, length, color] segments within 8 pixels
function codeLine(seed: number, i: number): [number, number, number][] {
  const r = rng(seed * 31 + i * 7919)
  const segs: [number, number, number][] = []
  let cx = Math.floor(r() * 3)
  while (cx < 8) {
    const len = Math.min(8 - cx, 1 + Math.floor(r() * 3))
    segs.push([cx, len, SYNTAX[Math.floor(r() * SYNTAX.length)]!])
    cx += len + (r() < 0.45 ? 1 : 0)
    if (r() < 0.2) break
  }
  return segs
}

// ---------- behaviour ----------

function wake() {
  lastActivity = step
  if (mode === 'sleep') {
    setMode('look', 20)
    vh = 1.8
    spawn({ x: x + 5, y: GROUND - 9, glyph: '!', color: 0xf4c430, vy: -0.2, life: 14 })
  }
}

function nextIdle() {
  if (pendingParty) {
    pendingParty = false
    hops = 3
    emitConfetti(x + 5, GROUND - 7, 14)
    return setMode('party', 70)
  }
  if (working) return setMode('run')
  if (step - lastActivity > SLEEP_AFTER_STEPS) return setMode('sleep')
  const r = Math.random()
  if (r < 0.5) {
    if (Math.random() < 0.35) dir = dir === 1 ? -1 : 1
    setMode('walk', Math.round(rand(60, 200)))
  } else if (r < 0.64) {
    setMode('look', Math.round(rand(35, 60)))
  } else if (r < 0.74) {
    setMode('wave', 42)
  } else if (r < 0.86) {
    hops = 2
    setMode('hop', 60)
  } else {
    humming = Math.round(rand(80, 140))
    setMode('walk', humming)
  }
}

function land() {
  const impact = -vh
  alt = 0
  if (impact > 1.2) {
    vh = impact * 0.35
    emitDust(x + 5, GROUND, 4)
  } else {
    vh = 0
  }
  if (mode === 'party' && impact > 1) emitConfetti(x + 5, GROUND - 6, 6)
}

function propWidth(kind: ActKind): number {
  switch (kind) {
    case 'bash':
      return 14
    case 'edit':
    case 'write':
      return 11
    case 'todo':
      return Math.min(10, Math.max(3, shownTasks.length)) * 2 + 1
    default:
      return 0
  }
}

// The side a scene's prop goes on: where it fits, facing it
function chooseSide(width: number): 1 | -1 {
  if (width === 0) return dir
  const right = cols - (x + SPRITE_W + 2)
  const left = x - 2
  if (dir === 1 && right >= width) return 1
  if (dir === -1 && left >= width) return -1
  if (right >= width) return 1
  if (left >= width) return -1
  x = Math.max(0, cols - SPRITE_W - 2 - width)
  return 1
}

function propX(a: Act): number {
  const width = propWidth(a.kind)
  return a.side === 1 ? Math.round(x) + SPRITE_W + 2 : Math.round(x) - 2 - width
}

function startAct(kind: ActKind, command: string): number {
  const id = ++actSeq
  if (act) endScene()
  if (kind === 'agent') minions.push({ id, x: dir > 0 ? x + SPRITE_W : x - 5, dir: dir, phase: 'out' })
  const side = chooseSide(propWidth(kind))
  dir = side
  act = { id, kind, t: 0, endT: null, ok: null, command, seed: id * 977 + Math.floor(Math.random() * 1000), side }
  if (alt > 0 || vh > 0) {
    alt = 0
    vh = 0
  }
  setMode('act')
  return id
}

function endScene() {
  if (!act) return
  const width = propWidth(act.kind)
  if (width > 0) {
    const px = propX(act)
    for (let i = 0; i < width; i += 2) emitDust(px + i, GROUND - rand(0, 5), 1)
  }
  act = null
}

function bashTyped(a: Act): number {
  const len = a.command.length
  const fast = a.endT === null ? 0 : (a.t - a.endT) * 6
  return Math.min(len, Math.floor(a.t * 1.4 + fast))
}

function finishAct(id: number, ok: boolean, kind: ActKind, command: string) {
  if (act && act.id === id) {
    act.endT = act.t
    act.ok = ok
  }
  const minion = minions.find(m => m.id === id)
  if (minion) {
    minion.phase = 'back'
    minion.x = minion.dir === 1 ? cols + 2 : -6
    minion.dir = minion.dir === 1 ? -1 : 1
  }
  if (!ok) {
    rainT = kind === 'bash' && TEST_RE.test(command) ? 90 : 50
    return
  }
  nodT = 6
  if (kind === 'bash' && COMMIT_RE.test(command)) {
    fireworks = 4
    fireworkGap = 0
  }
  if (kind === 'bash' && TEST_RE.test(command)) {
    pendingDance = true
  }
}
let pendingDance = false

function simulate() {
  step++
  const maxX = Math.max(0, cols - SPRITE_W)

  if (blink > 0) blink--
  else if (mode !== 'sleep' && Math.random() < 0.018) blink = 3
  if (rainT > 0) rainT--
  if (nodT > 0) nodT--

  if (alt > 0 || vh > 0) {
    vh -= GRAVITY
    alt += vh
    if (alt <= 0) land()
  }

  if (act) {
    act.t++
    if (mode !== 'act') setMode('act')
    const typedDone = act.kind !== 'bash' || bashTyped(act) >= act.command.length
    if (act.endT !== null && act.t - act.endT >= ACT_HOLD && act.t >= ACT_MIN && typedDone) {
      endScene()
      if (pendingDance) {
        pendingDance = false
        emitConfetti(x + 5, GROUND - 7, 12)
        setMode('dance', 48)
      } else {
        nextIdle()
      }
    }
  }

  modeT--
  switch (mode) {
    case 'drop':
      if (grounded()) setMode('wave', 50)
      break
    case 'walk': {
      const speed = 0.3
      x += dir * speed
      dist += speed
      look = dir
      if (humming > 0 && --humming % 12 === 0) {
        spawn({
          x: x + (dir > 0 ? 10 : 0),
          y: GROUND - 6 - alt,
          vx: rand(-0.15, 0.15),
          vy: -0.22,
          glyph: pick(['♪', '♫']),
          color: pick([0xf4c430, 0x7fb2f0, 0xe88fb8]),
          life: 44,
          wiggle: true,
        })
      }
      if (modeT <= 0) nextIdle()
      break
    }
    case 'run': {
      const speed = 0.75
      x += dir * speed
      dist += speed
      look = dir
      if (step % 2 === 0) {
        spawn({
          x: x + (dir > 0 ? 0 : SPRITE_W - 1),
          y: GROUND - 3 - alt + rand(-1, 1),
          vx: -dir * rand(0.2, 0.7),
          vy: rand(-0.35, -0.05),
          glyph: '·',
          glyphs: SPIN.slice(0, 6),
          color: SPARK_FADE[0]!,
          fade: SPARK_FADE,
          life: Math.round(rand(14, 22)),
        })
      }
      if (Math.random() < 0.008) setMode('ponder', 22)
      else if (Math.random() < 0.012) jump(1.3)
      if (!working) nextIdle()
      break
    }
    case 'ponder':
      look = 0
      if (modeT <= 0) {
        emitSparks(x + 5, GROUND - 10, 5)
        nextIdle()
      }
      break
    case 'look':
      if (modeT % 16 === 0) look = pick([-1, 0, 1])
      if (modeT <= 0) nextIdle()
      break
    case 'wave':
      look = 0
      if (modeT <= 0) nextIdle()
      break
    case 'hop':
      look = 0
      if (grounded() && hops > 0) {
        hops--
        vh = 1.4
        spawn({ x: x + 5, y: GROUND - 7, vx: rand(-0.2, 0.2), vy: -0.3, glyph: '♥', color: 0xe8607a, life: 32 })
      }
      if (modeT <= 0 && grounded()) nextIdle()
      break
    case 'party':
      look = 0
      if (grounded() && hops > 0) {
        hops--
        vh = 1.6
        emitConfetti(x + 5, GROUND - 6, 10)
      }
      if (modeT <= 0 && grounded()) nextIdle()
      break
    case 'dance':
      look = Math.floor(step / 6) % 2 ? 1 : -1
      if (grounded() && modeT > 4 && step % 6 === 0) vh = 1.2
      if (step % 9 === 0) emitConfetti(x + 5, GROUND - 6, 2)
      if (modeT <= 0 && grounded()) nextIdle()
      break
    case 'sit':
      if (modeT <= 0) nextIdle()
      break
    case 'sleep':
      if (step % 22 === 0) {
        spawn({ x: x + (dir > 0 ? 9 : 1), y: GROUND - 6, vx: 0.18, vy: -0.14, glyph: 'z', glyphs: ['z', 'z', 'Z', 'Z'], color: 0x8a8aa0, life: 56 })
      }
      break
    case 'act':
      if (!act) {
        nextIdle()
        break
      }
      sceneStep(act)
      break
  }

  if (x <= 0) {
    x = 0
    dir = 1
  } else if (x >= maxX) {
    x = maxX
    dir = -1
  }

  // agents' mini Clawds
  minions = minions.filter(m => {
    if (m.phase === 'out') {
      m.x += m.dir * 1.1
      if (m.x < -7 || m.x > cols + 2) m.phase = 'away'
    } else if (m.phase === 'back') {
      const target = x + 3
      m.dir = target > m.x ? 1 : -1
      m.x += m.dir * 1.1
      if (Math.abs(m.x - target) < 1.5) {
        emitSparks(m.x + 2, GROUND - 3, 6)
        jump(1.2)
        return false
      }
    }
    return true
  })

  // fireworks after a commit
  if (fireworks > 0 && --fireworkGap <= 0) {
    fireworks--
    fireworkGap = Math.round(rand(6, 12))
    const color = pick([0xff6b6b, 0xf4c430, 0x7fd6f0, 0x9bd39b, 0xe88fb8, 0xc678dd])
    spawn({ x: x + 5 + rand(-18, 18), y: GROUND, vy: -0.95, glyph: '╿', glyphs: ['╿', '│', '╵', '·'], color: 0xffd9a0, life: Math.round(rand(6, 8)), burst: color })
  }

  const born: Particle[] = []
  parts = parts.filter(p => {
    p.life--
    p.vy += p.g
    p.x += p.vx + (p.wiggle ? Math.sin(p.life / 4) * 0.25 : 0)
    p.y += p.vy
    if (p.life <= 0 && p.burst !== undefined) {
      const before = parts.length
      burst(p.x, p.y, p.burst)
      born.push(...parts.splice(before))
    }
    return p.life > 0 && p.y > -3 && p.y < H + 2 && p.x > -2 && p.x < cols + 2
  })
  parts.push(...born)
  if (parts.length > 220) parts = parts.slice(-220)
}

function sceneStep(a: Act) {
  const d = a.side
  switch (a.kind) {
    case 'search': {
      const speed = 0.25
      x += dir * speed
      dist += speed
      a.side = dir
      look = dir
      if (a.t % 14 === 0) {
        spawn({ x: x + (dir > 0 ? 14 : -4), y: GROUND - 4, vy: -0.2, glyph: '?', color: 0x9aa4b8, life: 14 })
      }
      if (a.ok === true && a.t === (a.endT ?? -1) + 1) {
        spawn({ x: x + 5, y: GROUND - 9, vy: -0.15, glyph: '!', color: 0xf4c430, life: 20 })
        emitSparks(x + (dir > 0 ? 14 : -4), GROUND - 5, 6, [0xffffff, 0xf4c430, 0xd9a400, 0x8a6a00])
      }
      break
    }
    case 'web': {
      look = d
      const tipX = Math.round(x) + 5
      if (a.t % 4 === 0) {
        for (const s of [1, -1] as const) {
          spawn({ x: tipX + s * 2, y: GROUND - 8, vx: s * 0.9, glyph: s > 0 ? ')' : '(', color: WAVE_FADE[0]!, fade: WAVE_FADE, life: 14 })
        }
      }
      if (a.t % 5 === 0 && a.endT === null) {
        const s = Math.random() < 0.5 ? 1 : -1
        spawn({ x: tipX + s * 22, y: GROUND - 8 + rand(0, 3), vx: -s * 0.9, glyph: pick(['•', '·', '∙']), color: 0x9bd39b, life: 22 })
      }
      break
    }
    case 'edit':
    case 'write': {
      look = d
      if (a.t % 4 === 0 && a.endT === null) {
        const px = propX(a)
        spawn({
          x: px + 5,
          y: 2,
          vx: d * rand(0.2, 0.6),
          vy: rand(-0.4, -0.1),
          g: 0.02,
          glyph: pick(CODE_GLYPHS),
          color: pick(CODE_COLORS),
          life: 18,
        })
      }
      break
    }
    case 'todo': {
      look = d
      break
    }
    case 'agent':
      look = 0
      break
    default:
      look = d
  }
}

// ---------- drawing ----------

function paint(): string {
  const w = cols
  const px = new Uint32Array(w * H).fill(DEFAULT)
  const tg = new Uint32Array(w * ROWS)
  const tf = new Uint32Array(w * ROWS)
  const tb = new Uint32Array(w * ROWS)
  // eye cells drawn with partial blocks: glyph and color, the background
  // taken from the pixel `bgFrom` once everything else is drawn
  const eyeCells = new Map<number, { cp: number; bgFrom: number }>()

  const set = (cx: number, cy: number, color: number) => {
    if (cx < 0 || cy < 0 || cx >= w || cy >= H) return
    px[cy * w + cx] = color
  }
  const rect = (x0: number, y0: number, rw: number, rh: number, color: number) => {
    for (let yy = y0; yy < y0 + rh; yy++) for (let xx = x0; xx < x0 + rw; xx++) set(xx, yy, color)
  }
  const text = (cx: number, cy: number, s: string, color: number, bg = DEFAULT) => {
    let i = 0
    for (const ch of s) {
      const c = cx + i++
      if (c < 0 || c >= w || cy < 0 || cy >= ROWS) continue
      tg[cy * w + c] = ch.codePointAt(0) ?? 0x20
      tf[cy * w + c] = color
      tb[cy * w + c] = bg
    }
  }

  const sx = Math.round(x)
  const lift = Math.max(0, Math.round(alt))
  const airborne = lift > 0 || vh > 0
  const walking = mode === 'walk' || mode === 'run' || (mode === 'act' && act?.kind === 'search')
  const moving = walking && !airborne
  const phase = moving ? Math.floor(dist / (mode === 'run' ? 1.6 : 1.1)) % 4 : -1
  const sad = rainT > 0 && mode !== 'act' && mode !== 'dance'
  let bob = 0
  if (mode === 'sleep') bob = Math.floor(step / 18) % 2 ? 0 : -1
  if (mode === 'sit' || sad) bob = -1
  if (nodT > 1 && nodT < 5) bob = -1
  // body rows 0..4, legs row 5
  const top = GROUND - 5 - bob - lift
  const a = mode === 'act' ? act : null
  // a prop drops in at the start of a scene
  const drop = a ? Math.max(0, 8 - a.t * 2) : 0

  // ----- props standing beside Clawd -----
  if (a && (a.kind === 'bash' || a.kind === 'edit' || a.kind === 'write' || a.kind === 'todo')) {
    const bx = propX(a)
    const dy = -drop
    if (a.kind === 'bash') drawTerminal(a, bx, dy)
    else if (a.kind === 'todo') drawBoard(a, bx, dy)
    else drawPage(a, bx, dy)
  }

  // shadow on the ground, shrinking as Clawd rises
  const sw = Math.max(3, 9 - lift * 2)
  for (let i = 0; i < sw; i++) set(sx + 5 - Math.floor(sw / 2) + i, SHADOW_ROW, C.shadow)

  // legs: one pixel; a lifted leg steps forward
  if (bob >= 0) {
    LEGS.forEach((lx, i) => {
      const lifted = (phase === 0 && i % 2 === 0) || (phase === 2 && i % 2 === 1)
      set(sx + lx + (lifted ? dir : 0), top + 5, C.leg)
    })
  }

  // body: 9 x 5, lit from the top left
  for (let yy = 0; yy < 5; yy++) {
    for (let xx = 1; xx < 10; xx++) {
      let color = C.body
      if (yy === 4 || xx === 9) color = C.dark
      else if (yy === 0 || xx === 1) color = C.light
      set(sx + xx, top + yy, color)
    }
  }

  // arms: one pixel wide
  const flat = (side: -1 | 1, dy: number) => {
    const ax = side < 0 ? 0 : 10
    set(sx + ax, top + 2 + dy, C.body)
    set(sx + ax, top + 3 + dy, C.dark)
  }
  const up = (side: -1 | 1) => {
    const ax = side < 0 ? 0 : 10
    set(sx + ax, top - 1, C.body)
    set(sx + ax, top, C.body)
    set(sx + ax, top + 1, C.dark)
  }
  const other = (s: 1 | -1): 1 | -1 => (s === 1 ? -1 : 1)
  if (a) {
    const d = a.side
    switch (a.kind) {
      case 'bash': {
        const busy = a.endT === null || bashTyped(a) < a.command.length
        const tap = busy && Math.floor(step / 2) % 2
        flat(-1, tap ? -1 : 0)
        flat(1, tap ? 0 : -1)
        break
      }
      case 'edit':
      case 'write':
        flat(d, a.endT === null ? (Math.floor(step / 3) % 2 ? -1 : -2) : -1)
        flat(other(d), 0)
        break
      case 'read':
      case 'search':
        flat(d, -1)
        flat(other(d), 0)
        break
      case 'todo':
        up(d)
        flat(other(d), 0)
        break
      case 'agent':
        if (a.t < 26) {
          flat(other(d), 0)
          if (Math.floor(step / 4) % 2) up(d)
          else flat(d, -1)
        } else {
          flat(-1, 0)
          flat(1, 0)
        }
        break
      case 'tool':
        up(-1)
        up(1)
        break
      default:
        flat(-1, 0)
        flat(1, 0)
    }
  } else if ((mode === 'party' && airborne) || mode === 'dance') {
    if (mode === 'dance' && Math.floor(step / 6) % 2) {
      up(-1)
      flat(1, 0)
    } else if (mode === 'dance') {
      flat(-1, 0)
      up(1)
    } else {
      up(-1)
      up(1)
    }
  } else if (mode === 'wave') {
    flat(-1, 0)
    if (Math.floor(step / 4) % 2) up(1)
    else flat(1, -1)
  } else if (mode === 'run') {
    const swing = Math.floor(dist / 1.6) % 2
    flat(-1, swing ? -1 : 0)
    flat(1, swing ? 0 : -1)
  } else if (mode === 'sleep' || mode === 'sit' || sad) {
    flat(-1, 1)
    flat(1, 1)
  } else {
    flat(-1, 0)
    flat(1, 0)
  }

  // blush
  set(sx + 2, top + 3, C.blush)
  set(sx + 8, top + 3, C.blush)

  // eyes: one pixel wide, one and a half tall (partial blocks)
  const lx = mode === 'sleep' ? 0 : look
  for (const ex of [3 + lx, 7 + lx]) {
    const cx = sx + ex
    if (mode === 'sleep' || mode === 'sit' || sad || blink > 0) {
      set(cx, top + 2, C.eye)
      continue
    }
    const y = top + 1 // the eye spans pixels y + 0.5 .. y + 2
    if (cx < 0 || cx >= w || y < 0 || y + 1 >= H) continue
    const r = Math.floor(y / 2)
    if (y % 2 === 0) {
      eyeCells.set(r * w + cx, { cp: 0x2586, bgFrom: y * w + cx }) // ▆ lower 3/4
    } else {
      eyeCells.set(r * w + cx, { cp: 0x2582, bgFrom: (y - 1) * w + cx }) // ▂ lower 1/4
      eyeCells.set((r + 1) * w + cx, { cp: 0x2580, bgFrom: (y + 2) * w + cx }) // ▀ upper half
    }
  }

  // ----- things Clawd holds -----
  if (a) {
    const d = a.side
    if (a.kind === 'read') drawBook(a, d > 0 ? sx + SPRITE_W : sx - 7, top)
    if (a.kind === 'search') drawLens(d, sx, top)
    if (a.kind === 'web') drawAntenna(a, sx, top)
    if ((a.kind === 'edit' || a.kind === 'write') && drop === 0) drawPencil(a, propX(a), d)
    if (a.kind === 'tool') {
      const glyph = SPIN[Math.floor(step / 2) % SPIN.length]!
      const row = Math.floor((top - 2) / 2)
      text(sx + 5, row, glyph, at(SPARK_FADE, (step % 10) / 20))
    }
  }
  if (mode === 'ponder') {
    const f = 1 - modeT / 22
    text(sx + 5, Math.floor((top - 2) / 2), at(SPIN.slice(0, 6), f), at([0x7a4a3a, 0xb5583d, 0xd77757, 0xeb9a7e, 0xf6b79c, 0xffffff], f))
  }

  // ----- rain cloud over a failure -----
  if (rainT > 0) {
    const cx = sx + 1
    const cy = Math.max(0, top - 4)
    const drift = Math.round(Math.sin(step / 6))
    const cloudTop = [2, 3, 4, 6, 7]
    for (const c of cloudTop) set(cx + c + drift, cy, 0xc4c9d4)
    rect(cx + 1 + drift, cy + 1, 8, 1, 0x8d93a0)
    if (step % 2 === 0) {
      spawn({ x: cx + 1 + drift + Math.floor(rand(0, 8)), y: cy + 2, vy: 0.55, glyph: pick(['╷', '╎', '·']), color: 0x6fa8ff, life: Math.max(1, Math.round((top - cy) / 0.55)) })
    }
  }

  // ----- mini Clawds -----
  for (const m of minions) {
    if (m.phase === 'away') continue
    const mx = Math.round(m.x)
    const legs = Math.floor(step / 2) % 2
    const y0 = GROUND - 3
    rect(mx + 1, y0, 3, 1, C.light)
    set(mx, y0 + 1, C.body)
    set(mx + 1, y0 + 1, C.eye)
    set(mx + 2, y0 + 1, C.body)
    set(mx + 3, y0 + 1, C.eye)
    set(mx + 4, y0 + 1, C.body)
    rect(mx + 1, y0 + 2, 3, 1, C.dark)
    set(mx + (legs ? 1 : 2), y0 + 3, C.leg)
    set(mx + (legs ? 3 : 4) - 1, y0 + 3, C.leg)
    set(mx + 2, SHADOW_ROW, C.shadow)
  }

  // particles
  for (const p of parts) {
    const cx = Math.round(p.x)
    const cy = Math.floor(p.y / 2)
    const age = 1 - p.life / p.max
    text(cx, cy, p.glyphs ? at(p.glyphs, age) : p.glyph, p.fade ? at(p.fade, age) : p.color)
  }

  // ----- props -----
  function drawTerminal(sc: Act, bx: number, dy: number) {
    const frame = 0x4a4a5a
    const screen = 0x16161c
    rect(bx, 2 + dy, 14, 1, frame)
    set(bx + 1, 2 + dy, 0xff5f57)
    set(bx + 3, 2 + dy, 0xfebc2e)
    set(bx + 5, 2 + dy, 0x28c840)
    rect(bx, 3 + dy, 14, 4, frame)
    rect(bx + 1, 3 + dy, 12, 4, screen)
    rect(bx, 7 + dy, 14, 1, frame)
    rect(bx + 5, 8 + dy, 4, 1, 0x3a3a46)
    if (dy !== 0) return
    // the command types itself out on the screen
    const typed = bashTyped(sc)
    const line = '$ ' + sc.command.slice(0, typed)
    let status: [string, number]
    if (typed < sc.command.length) status = [Math.floor(step / 3) % 2 ? '▌' : ' ', 0xe6edf3]
    else if (sc.ok === null) status = [BRAILLE[step % BRAILLE.length]!, 0xf4c430]
    else status = sc.ok ? ['✓', 0x3fdc6a] : ['✗', 0xff6b6b]
    const chars = [...line]
    const all: [string, number][] = chars.map((ch, i) => [ch, i === 0 ? C.body : 0x7ee787])
    all.push([' ', 0x7ee787], status)
    const view = all.slice(-12)
    view.forEach(([ch, color], i) => text(bx + 1 + i, 2, ch, color, screen))
  }

  function drawPage(sc: Act, bx: number, dy: number) {
    const paper = 0xf3efe4
    // shadow, sheet, folded corner
    rect(bx + 1, 8 + dy, 10, 1, 0x3e3a36)
    rect(bx, 1 + dy, 10, 7, paper)
    set(bx + 9, 1 + dy, DEFAULT)
    set(bx + 8, 1 + dy, 0xd9d3c4)
    set(bx + 9, 2 + dy, 0xd9d3c4)
    const rows = 5 // code lines on pixel rows 2..6
    if (sc.kind === 'write') {
      const typed = Math.floor(sc.t * 0.9)
      // which line is being written, and how far
      let left = typed
      let li = 0
      while (left >= 8) {
        left -= 8
        li++
      }
      const first = Math.max(0, li - rows + 1)
      for (let r = 0; r < rows; r++) {
        const idx = first + r
        if (idx > li) break
        for (const [ox, len, color] of codeLine(sc.seed, idx)) {
          for (let k = 0; k < len; k++) {
            if (idx === li && ox + k >= left) continue
            set(bx + 1 + ox + k, 2 + r + dy, color)
          }
        }
      }
      pencilAt = { x: bx + 1 + left, y: 2 + (li - first) + dy }
    } else {
      // a diff: a line goes red and out, a green one types in
      const cycle = Math.floor(sc.t / 40)
      const ph = sc.t % 40
      const target = 1 + (cycle % 3)
      for (let r = 0; r < rows; r++) {
        const y = 2 + r + dy
        const segs = codeLine(sc.seed, r + (r === target ? cycle * 10 : 0))
        if (r !== target) {
          for (const [ox, len, color] of segs) rect(bx + 1 + ox, y, len, 1, color)
          continue
        }
        if (ph < 10) {
          const on = Math.floor(ph / 2) % 2 === 0
          rect(bx, y, 10, 1, on ? 0xf6c9c6 : paper)
          for (const [ox, len] of codeLine(sc.seed, r + 500 + cycle * 10)) rect(bx + 1 + ox, y, len, 1, 0xd1453b)
          pencilAt = { x: bx + 8, y }
        } else if (ph < 14) {
          rect(bx, y, 10, 1, 0xf6c9c6)
          pencilAt = { x: bx + 1, y }
        } else {
          const n = ph < 34 ? Math.floor((ph - 14) * 0.45) : 9
          rect(bx, y, 10, 1, ph < 36 ? 0xcdeccf : paper)
          for (const [ox, len, color] of segs) {
            for (let k = 0; k < len; k++) if (ox + k < n) set(bx + 1 + ox + k, y, ph < 36 ? 0x2c9a4a : color)
          }
          pencilAt = { x: bx + 1 + Math.min(n, 8), y }
        }
      }
    }
  }

  function drawPencil(sc: Act, bx: number, d: 1 | -1) {
    const tip = pencilAt ?? { x: bx + 4, y: 3 }
    const wob = sc.endT === null ? Math.floor(step / 2) % 2 : 0
    const tx = tip.x
    const ty = tip.y - wob
    // the pencil leans back toward Clawd's hand
    const back = d === 1 ? -1 : 1
    set(tx, ty, 0x2d2d33)
    set(tx + back, ty - 1, 0xe8c39e)
    set(tx + back * 2, ty - 2, 0xf4c430)
    set(tx + back * 3, ty - 3, 0xf4c430)
    set(tx + back * 4, ty - 4, 0xe88fb8)
  }

  function drawBoard(sc: Act, bx: number, dy: number) {
    const n = Math.min(10, Math.max(3, shownTasks.length))
    const bw = n * 2 + 1
    const wood = 0x6b4f3a
    const face = 0x2b2420
    rect(bx, 2 + dy, bw, 6, wood)
    rect(bx + 1, 3 + dy, bw - 2, 4, face)
    // the clip on top
    const mid = bx + Math.floor(bw / 2)
    rect(mid - 1, 1 + dy, 3, 2, 0xb8b8c4)
    set(mid, 1 + dy, 0xe6e6ee)
    // legs
    set(bx + 1, 8 + dy, 0x4a3a2c)
    set(bx + bw - 2, 8 + dy, 0x4a3a2c)
    if (dy !== 0) return
    // the window of tasks around the one in progress
    let start = 0
    const busy = shownTasks.indexOf('in_progress')
    if (shownTasks.length > n) start = Math.max(0, Math.min(shownTasks.length - n, busy < 0 ? shownTasks.length - n : busy - 3))
    const slice = shownTasks.slice(start, start + n)
    slice.forEach((s, i) => {
      const cx = bx + 1 + i * 2
      if (s === 'completed') text(cx, 2, '✓', 0x3fdc6a, face)
      else if (s === 'in_progress') text(cx, 2, MOON[Math.floor(step / 3) % MOON.length]!, 0xf4c430, face)
      else text(cx, 2, '○', 0x8a8a96, face)
    })
    if (slice.length === 0) text(bx + 1, 2, '…', 0x8a8a96, face)
  }

  function drawBook(sc: Act, bx: number, top: number) {
    const page = 0xf6f2e8
    const spine = 0xcfc8b6
    const ink = 0x9a9aa6
    const cover = 0x4f6bd8
    const y = top + 1
    const rows = ['PPPSPPP', 'PLLSLLP', 'PLPSPLP', 'CCCCCCC']
    rows.forEach((row, r) => {
      ;[...row].forEach((ch, i) => {
        const color = ch === 'P' ? page : ch === 'S' ? spine : ch === 'L' ? ink : cover
        set(bx + i, y + r, color)
      })
    })
    // a highlight follows the line being read
    const spots = [
      [1, 1],
      [2, 1],
      [4, 1],
      [5, 1],
      [1, 2],
      [5, 2],
    ]
    const [hx, hy] = spots[Math.floor(sc.t / 3) % spots.length]!
    set(bx + hx!, y + hy!, 0xf4c430)
    // a page turns now and then
    const f = sc.t % 18
    if (f < 4) {
      const fx = 6 - f * 2
      for (let r = -1; r < 2; r++) set(bx + fx, y + r, 0xffffff)
    }
  }

  function drawLens(d: 1 | -1, sx0: number, top: number) {
    const bobY = Math.round(Math.sin(step / 4))
    const lx = d > 0 ? sx0 + 12 : sx0 - 5
    const ly = top - 1 + bobY
    const rim = 0xb8b8c4
    const glass = 0x9fd8ff
    for (const [ox, oy] of [
      [1, 0],
      [2, 0],
      [0, 1],
      [3, 1],
      [0, 2],
      [3, 2],
      [1, 3],
      [2, 3],
    ] as const) {
      set(lx + ox, ly + oy, rim)
    }
    set(lx + 1, ly + 1, 0xffffff)
    set(lx + 2, ly + 1, glass)
    set(lx + 1, ly + 2, glass)
    set(lx + 2, ly + 2, glass)
    const hx = d > 0 ? lx : lx + 3
    set(hx - d, ly + 4, 0x8a5a3a)
    set(hx - d * 2, ly + 5, 0x8a5a3a)
  }

  function drawAntenna(sc: Act, sx0: number, top: number) {
    set(sx0 + 5, top - 1, 0xa0a0b0)
    set(sx0 + 5, top - 2, 0xa0a0b0)
    const on = Math.floor(step / 3) % 2 === 0
    set(sx0 + 5, top - 3, on ? 0xff5f57 : 0xffd166)
    if (sc.ok === true && sc.t - (sc.endT ?? 0) < 6) set(sx0 + 5, top - 3, 0x3fdc6a)
  }

  // pack cells: half blocks for pixels, glyphs on top
  const out = new Uint32Array(w * ROWS * 3)
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c
      const o = i * 3
      const glyph = tg[i]!
      if (glyph) {
        out[o] = glyph
        out[o + 1] = tf[i]!
        out[o + 2] = tb[i]!
        continue
      }
      const eye = eyeCells.get(i)
      if (eye) {
        out[o] = eye.cp
        out[o + 1] = C.eye
        out[o + 2] = px[eye.bgFrom] ?? DEFAULT
        continue
      }
      const t = px[2 * r * w + c]!
      const b = px[(2 * r + 1) * w + c]!
      if (t === DEFAULT && b === DEFAULT) {
        out[o] = 0x20
        out[o + 1] = DEFAULT
        out[o + 2] = DEFAULT
      } else if (b === DEFAULT) {
        out[o] = 0x2580 // ▀
        out[o + 1] = t
        out[o + 2] = DEFAULT
      } else if (t === DEFAULT) {
        out[o] = 0x2584 // ▄
        out[o + 1] = b
        out[o + 2] = DEFAULT
      } else {
        out[o] = 0x2580
        out[o + 1] = t
        out[o + 2] = b
      }
    }
  }
  pencilAt = null
  return toBase64(new Uint8Array(out.buffer))
}
let pencilAt: { x: number; y: number } | null = null

function toBase64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64
  if (typeof native === 'function') return native.call(bytes)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(s)
}

// ---------- reading tool calls ----------

function kindOf(tool: string): ActKind {
  switch (tool) {
    case 'Bash':
      return 'bash'
    case 'Read':
      return 'read'
    case 'Edit':
    case 'NotebookEdit':
      return 'edit'
    case 'Write':
      return 'write'
    case 'Grep':
    case 'Glob':
      return 'search'
    case 'WebFetch':
    case 'WebSearch':
      return 'web'
    case 'Agent':
      return 'agent'
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'todo'
    default:
      return 'tool'
  }
}

function noteTasks(tool: string, input: Record<string, unknown>) {
  const ok = (s: unknown): s is TaskStatus => s === 'pending' || s === 'in_progress' || s === 'completed'
  if (tool === 'TodoWrite' && Array.isArray(input.todos)) {
    tasks.clear()
    input.todos.forEach((t: unknown, i) => {
      const s = (t as { status?: unknown } | null)?.status
      tasks.set(String(i + 1), ok(s) ? s : 'pending')
    })
  } else if (tool === 'TaskCreate') {
    tasks.set(String(++taskSeq), 'pending')
  } else if (tool === 'TaskUpdate' && typeof input.taskId === 'string') {
    if (input.status === 'deleted') tasks.delete(input.taskId)
    else if (ok(input.status)) tasks.set(input.taskId, input.status)
  }
  const before = shownTasks
  shownTasks = [...tasks.values()]
  // a task newly done sparkles
  shownTasks.forEach((s, i) => {
    if (s === 'completed' && before[i] !== 'completed') nodT = 6
  })
}

// ---------- hooks ----------

function startTimer($: EngineInterface) {
  if (timer) return
  timer = $.clock.every(TICK_MS, () => {
    ticks++
    if (!requestId || cols === 0 || collapsed || inFlight) return
    if (backoff > 0) {
      backoff--
      return
    }
    if (mode === 'sleep' && ticks % 3 !== 0) return // slow down while asleep
    simulate()
    inFlight = true
    $.ui
      .blit({ requestId, key: KEY, cells: paint() })
      .then(r => {
        if (r.deny) backoff = 15
      })
      .catch(() => {
        backoff = 15
      })
      .finally(() => {
        inFlight = false
      })
  })
}

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    timer = null
    startTimer($)
    return next(e)
  })

  on('prompt.submit', ($, e, next) => {
    wake()
    working = true
    if (!act) {
      jump(1.5)
      setMode('run')
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    let id = 0
    let kind: ActKind = 'tool'
    let command = ''
    try {
      wake()
      working = true
      const input = e as unknown as Record<string, unknown>
      kind = kindOf(e.tool)
      command = typeof input.command === 'string' ? input.command.replace(/\s+/g, ' ').trim() : ''
      if (kind === 'todo') noteTasks(e.tool, input)
      id = startAct(kind, command)
    } catch {
      // Clawd never stands in a tool's way
    }
    let ran
    try {
      ran = await next(e)
    } catch (err) {
      if (id) finishAct(id, false, kind, command)
      throw err
    }
    try {
      if (id) finishAct(id, ran.deny === undefined && ran.isError !== true, kind, command)
    } catch {
      // as above
    }
    return ran
  })

  on('turn.complete', ($, e, next) => {
    lastActivity = step
    working = false
    if (act) {
      pendingParty = true
    } else {
      hops = 3
      setMode('party', 70)
      emitConfetti(x + 5, GROUND - 7, 14)
    }
    return next(e)
  })

  on('turn.abort', ($, e, next) => {
    lastActivity = step
    working = false
    pendingParty = false
    endScene()
    setMode('sit', 45)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.props.hasSurvey || e.surface !== 'terminal') return next(e)
    const { Raster } = $.ui.resolve(e)
    const width = Math.min(512, Math.max(SPRITE_W + 8, e.props.bodyColumns))
    if (cols === 0) {
      x = Math.max(0, Math.round(width / 2 - SPRITE_W / 2))
      lastActivity = step
    }
    cols = width
    x = Math.min(x, Math.max(0, cols - SPRITE_W))
    requestId = e.requestId
    collapsed = e.props.isCollapsed
    if (e.props.isWorking) working = true
    return <Raster key={KEY} columns={cols} rows={ROWS} cells={paint()} />
  })
}
