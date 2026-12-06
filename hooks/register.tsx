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
const MINI_W = 9 // a sub-agent's Clawd: the same Clawd, smaller
const MINI_IN = Math.floor((SPRITE_W - MINI_W) / 2) // a mini centered under Clawd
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
const LEGS = [1, 3, 7, 9] // two pairs with a gap between them, like the real Clawd
const LOOT = { gold: 0xf4c430, deep: 0xa86f12, glint: 0xfffbe6, cloth: 0xd9534f, dots: 0xf6e3d0, stick: 0x8a5a3a }
const INK = { green: 0x7ee787, red: 0xff6b6b, ok: 0x3fdc6a, pen: 0xf4c430, page: 0x9fd8ff }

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
  | 'cheer'
  | 'sleep'
  | 'sit'
  | 'act'
type ActKind = 'bash' | 'read' | 'edit' | 'write' | 'search' | 'web' | 'agent' | 'todo' | 'tool'
type Act = {
  id: number
  kind: ActKind
  t: number
  age: number // steps since the prop appeared, across same-kind calls
  endT: number | null
  ok: boolean | null
  command: string
  ticker: Seg[] // what scrolls over Clawd's head
  seed: number
  side: 1 | -1
}
type Seg = [text: string, color: number]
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
}
// a sub-agent's Clawd: out with a bindle, back with what it found (or empty-handed)
type Minion = { id: number; x: number; dir: 1 | -1; phase: 'out' | 'away' | 'back'; ok: boolean }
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
// a line over Clawd's head after a tool answered: a failure, or a fresh commit
type Banner = { kind: 'fail' | 'commit'; segs: Seg[]; t: number; ttl: number }
let banner: Banner | null = null
let taskSeq = 0
const tasks = new Map<string, { status: TaskStatus; label: string }>()

const rand = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!
const grounded = () => alt <= 0 && vh === 0
const dim = (c: number) => (c === DEFAULT ? DEFAULT : (c >> 1) & 0x7f7f7f)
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
      vx: rand(-1.4, 1.4),
      vy: rand(-1.3, -0.4),
      g: 0.09,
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

function startAct(kind: ActKind, command: string, ticker: Seg[] = []): number {
  const id = ++actSeq
  // the same kind of tool again keeps its prop up instead of dropping a new one
  const keep = act && act.kind === kind ? act : null
  if (act && !keep) endScene()
  if (kind === 'agent') {
    // the clone splits off Clawd's side in a puff of sparks
    minions.push({ id, x: x + MINI_IN + dir * 3, dir: dir, phase: 'out', ok: true })
    emitSparks(dir > 0 ? x + SPRITE_W + 1 : x - 2, GROUND - 6, 6)
  }
  const side = keep ? keep.side : dir
  dir = side
  act = {
    id,
    kind,
    t: 0,
    age: keep ? keep.age : 0,
    endT: null,
    ok: null,
    command,
    ticker,
    seed: keep ? keep.seed : id * 977 + Math.floor(Math.random() * 1000),
    side,
  }
  if (alt > 0 || vh > 0) {
    alt = 0
    vh = 0
  }
  setMode('act')
  return id
}

function endScene() {
  act = null
}

// where the commit graph starts so it sits centered over Clawd
function commitStart(): number {
  let n = 8
  for (const [text] of banner?.segs ?? []) n += [...text].length
  return Math.max(0, Math.min(cols - n, Math.round(x) + 5 - Math.floor(n / 2)))
}

function tickerLength(a: Act): number {
  let n = 0
  for (const [text] of a.ticker) n += [...text].length
  return n
}

// how much of the ticker has typed itself out; it hurries once the tool answered
function tickerTyped(a: Act): number {
  if (a.kind === 'read' || a.kind === 'todo') return tickerLength(a) // a name or a list appears whole
  const fast = a.endT === null ? 0 : (a.t - a.endT) * 6
  return Math.min(tickerLength(a), Math.floor(a.t * 1.4 + fast))
}

function finishAct(id: number, ok: boolean, kind: ActKind, command: string, label = '', output = '') {
  if (act && act.id === id) {
    act.endT = act.t
    act.ok = ok
  }
  const minion = minions.find(m => m.id === id)
  if (minion) {
    minion.phase = 'back'
    minion.ok = ok
    minion.x = minion.dir === 1 ? cols + 2 : -MINI_W - 2
    minion.dir = minion.dir === 1 ? -1 : 1
  }
  if (!ok) {
    rainT = (kind === 'bash' && TEST_RE.test(command) ? 90 : 60) + ACT_HOLD
    show({ kind: 'fail', segs: [['✗ ', INK.red], [label || command || kind, 0xff9b9b]], t: 0, ttl: rainT - ACT_HOLD }, id)
    vh = 1.6 // a startled jump before the slump
    return
  }
  nodT = 6
  if (kind === 'bash' && COMMIT_RE.test(command)) {
    // `[main a3f9c2e] message` is the first line git prints for a commit
    const m = /\[([^\s\]]+)(?: \(root-commit\))? ([0-9a-f]{7,40})\]/.exec(output)
    const segs: Seg[] = [[m ? m[2]!.slice(0, 7) : 'commit', 0xf4c430]]
    if (m) segs.push([' ' + m[1]!, 0x7fb2f0])
    show({ kind: 'commit', segs, t: 0, ttl: 60 }, id)
  }
  if (kind === 'bash' && TEST_RE.test(command)) {
    pendingDance = true
  }
}
let pendingDance = false
let queuedBanner: Banner | null = null

// a banner waits for its tool's ticker to finish, then takes the line over Clawd's head
function show(b: Banner, id: number) {
  if (act && act.id === id) queuedBanner = b
  else {
    banner = b
    if (b.kind === 'commit') {
      hops = 2
      setMode('cheer', 40)
    }
  }
}

function simulate() {
  step++
  const maxX = Math.max(0, cols - SPRITE_W)

  if (blink > 0) blink--
  else if (mode !== 'sleep' && Math.random() < 0.018) blink = 3
  if (rainT > 0) rainT--
  if (banner && !(act && act.ticker.length > 0)) {
    if (banner.kind === 'commit' && banner.t === 10) {
      emitSparks(commitStart() + 6, 1, 10, [0xffffff, 0x9cf2b0, 0x3fdc6a, 0x2c9a4a, 0x1f5f33])
    }
    if (++banner.t >= banner.ttl) banner = null
  }
  if (nodT > 0) nodT--

  if (alt > 0 || vh > 0) {
    vh -= GRAVITY
    alt += vh
    if (alt <= 0) land()
  }

  if (act) {
    act.t++
    act.age++
    if (mode !== 'act') setMode('act')
    const typedDone = tickerTyped(act) >= tickerLength(act)
    if (act.endT !== null && act.t - act.endT >= ACT_HOLD && act.t >= ACT_MIN && typedDone) {
      endScene()
      if (queuedBanner) {
        banner = queuedBanner
        queuedBanner = null
      }
      if (banner?.kind === 'commit' && banner.t === 0) {
        hops = 2
        setMode('cheer', 40)
      } else if (pendingDance) {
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
          x: x + (dir > 0 ? -1 : SPRITE_W),
          y: GROUND - 1 - alt + rand(-1, 1),
          vx: -dir * rand(0.2, 0.7),
          vy: rand(-0.12, 0),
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
      if (step % 5 === 0) emitConfetti(x + 5, GROUND - 6, 4)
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
      if (step % 4 === 0) emitConfetti(x + 5, GROUND - 6, 3)
      if (modeT <= 0 && grounded()) nextIdle()
      break
    case 'cheer':
      look = 0
      if (grounded() && hops > 0) {
        hops--
        vh = 1.7
      }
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
      if (step % 6 === 0) emitDust(m.x + (m.dir > 0 ? 1 : MINI_W - 2), GROUND, 1) // kicks up dust as it sets off
      if (m.x < -MINI_W - 1 || m.x > cols + 1) m.phase = 'away'
    } else if (m.phase === 'back') {
      const target = x + MINI_IN // merges back into Clawd
      m.dir = target > m.x ? 1 : -1
      m.x += m.dir * (m.ok ? 1.1 : 0.55) // empty-handed, it trudges
      if (m.ok && step % 5 === 0) spawn({ x: m.x + (m.dir > 0 ? MINI_W - 1 : 0) + rand(-1, 1), y: GROUND - 9, vy: -0.25, glyph: '·', color: LOOT.gold, life: 8 })
      if (Math.abs(m.x - target) < 1.5) {
        // hands its find to Clawd: a golden burst; empty-handed, just a puff
        const fade = m.ok ? [LOOT.glint, LOOT.gold, LOOT.deep, 0xb5583d, 0x7a4a3a] : SPARK_FADE
        emitSparks(x - 1, GROUND - 6, m.ok ? 6 : 3, fade)
        emitSparks(x + SPRITE_W, GROUND - 6, m.ok ? 6 : 3, fade)
        if (m.ok) jump(1.4)
        return false
      }
    }
    return true
  })

  parts = parts.filter(p => {
    p.life--
    p.vy += p.g
    p.x += p.vx + (p.wiggle ? Math.sin(p.life / 4) * 0.25 : 0)
    p.y += p.vy
    return p.life > 0 && p.y > -3 && p.y < H + 2 && p.x > -2 && p.x < cols + 2
  })
  if (parts.length > 220) parts = parts.slice(-220)
}

function sceneStep(a: Act) {
  const d = a.side
  switch (a.kind) {
    case 'search': {
      const speed = 0.25
      x += dir * speed
      dist += speed
      // keep the magnifier on screen
      if (x < 6) dir = 1
      else if (x > cols - SPRITE_W - 6) dir = -1
      a.side = dir
      look = dir
      if (a.t % 14 === 0) {
        spawn({ x: x + (dir > 0 ? 17 : -7), y: GROUND - 6, vy: -0.2, glyph: '?', color: 0x9aa4b8, life: 14 })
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
          spawn({ x: tipX + s * 2, y: GROUND - 8, vx: s, glyph: s > 0 ? ')' : '(', color: WAVE_FADE[0]!, fade: WAVE_FADE, life: 14 })
        }
      }
      if (a.t % 5 === 0 && a.endT === null) {
        const s = Math.random() < 0.5 ? 1 : -1
        spawn({ x: tipX + s * 22, y: GROUND - 8 + rand(0, 3), vx: -s * 0.9, glyph: pick(['•', '·', '∙']), color: 0x9bd39b, life: 22 })
      }
      break
    }
    case 'read':
      // eyes scan back and forth along the line
      look = Math.floor(a.t / 5) % 2 ? 1 : -1
      break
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

  // an open eye, one pixel wide and one and a half tall, drawn with partial blocks
  const openEye = (cx: number, y: number) => {
    if (cx < 0 || cx >= w || y < 0 || y + 1 >= H) return
    const r = Math.floor(y / 2)
    if (y % 2 === 0) {
      eyeCells.set(r * w + cx, { cp: 0x2586, bgFrom: y * w + cx }) // ▆ lower 3/4
    } else {
      eyeCells.set(r * w + cx, { cp: 0x2582, bgFrom: (y - 1) * w + cx }) // ▂ lower 1/4
      eyeCells.set((r + 1) * w + cx, { cp: 0x2580, bgFrom: (y + 2) * w + cx }) // ▀ upper half
    }
  }

  // ----- agents' Clawds: a little Clawd running the errand -----
  // Same build as Clawd at 7 x 4 with its eyes; it scampers out with a bindle
  // over its shoulder and comes back holding up a golden find (or trudges back
  // empty-handed when the sub-agent failed).
  for (const m of minions) {
    if (m.phase === 'away') continue
    const mx = Math.round(m.x)
    const d = m.dir
    const trudge = m.phase === 'back' && !m.ok
    const carrying = m.phase === 'back' && m.ok
    const stride = Math.floor(step / (trudge ? 3 : 2)) % 4
    // a little hop on every step on the way out; steady with the gem or when sad
    const mt = GROUND - 4 - (m.phase === 'out' && stride % 2 ? 1 : 0)
    for (let i = 0; i < 5; i++) set(mx + 2 + i, SHADOW_ROW, C.shadow)
    ;[1, 2, 6, 7].forEach((lx, i) => { // two pairs, gap in the middle
      const lifted = (stride === 0 && i % 2 === 0) || (stride === 2 && i % 2 === 1)
      set(mx + lx + (lifted ? d : 0), mt + 4, C.leg)
    })
    for (let yy = 0; yy < 4; yy++) {
      for (let xx = 1; xx < 8; xx++) {
        let color = C.body
        if (yy === 3 || xx === 7) color = C.dark
        else if (yy === 0 || xx === 1) color = C.light
        set(mx + xx, mt + yy, color)
      }
    }
    const back = d > 0 ? 0 : 8 // the arm on the trailing side
    const front = 8 - back
    if (m.phase === 'out') {
      // bindle: a stick over the shoulder, a red polka-dot bundle behind
      set(mx + back, mt + 1, C.body)
      set(mx + back, mt, LOOT.stick)
      set(mx + back - d, mt - 1, LOOT.stick)
      const bx = mx + back - d * 2 // the knot, where the stick ends
      const by = mt - 3
      set(bx, by, LOOT.cloth)
      for (let i = 1; i <= 3; i++) {
        set(bx - d * i, by, LOOT.cloth)
        set(bx - d * i, by + 1, LOOT.cloth)
      }
      set(bx - d * 2, by - 1, LOOT.cloth) // rounded top
      set(bx - d * 2, by, LOOT.dots)
      set(bx - d * 3, by + 1, LOOT.dots)
      set(mx + front, mt + 1 + (stride % 2), C.body)
    } else if (carrying) {
      // proudly holds its find up high in the leading claw: a glinting cut gem
      const f = mx + front
      set(f, mt, C.body)
      set(f, mt - 1, C.body) // a short arm straight up
      set(mx + back, mt + 1 + (stride % 2), C.body)
      const glint = Math.floor(step / 3) % 2
      set(f - 1, mt - 4, LOOT.gold) // crown
      set(f, mt - 4, glint ? LOOT.glint : LOOT.gold)
      set(f + 1, mt - 4, LOOT.gold)
      set(f - 2, mt - 3, LOOT.gold) // girdle, the widest row
      set(f - 1, mt - 3, LOOT.glint)
      set(f, mt - 3, LOOT.gold)
      set(f + 1, mt - 3, LOOT.gold)
      set(f + 2, mt - 3, LOOT.deep)
      set(f - 1, mt - 2, LOOT.deep) // pavilion, darker, resting in the claw
      set(f, mt - 2, LOOT.gold)
      set(f + 1, mt - 2, LOOT.deep)
    } else {
      // arms hanging low
      set(mx, mt + 2, C.body)
      set(mx + 8, mt + 2, C.body)
    }
    // eyes like Clawd's, looking ahead; empty-handed, heavy-lidded and low
    const ex = d > 0 ? 1 : 0
    if (trudge) {
      set(mx + 2 + ex, mt + 2, C.eye)
      set(mx + 5 + ex, mt + 2, C.eye)
    } else {
      openEye(mx + 2 + ex, mt + 1)
      openEye(mx + 5 + ex, mt + 1)
    }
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
        const busy = a.endT === null || tickerTyped(a) < tickerLength(a)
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
        flat(d, -1)
        flat(other(d), 0)
        break
      default:
        flat(-1, 0)
        flat(1, 0)
    }
  } else if ((mode === 'party' && airborne) || mode === 'dance' || mode === 'cheer') {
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
      // a closed eye: a short line, widening outward
      const out = ex < 5 ? -1 : 1
      set(cx, top + 2, C.eye)
      set(cx + out, top + 2, C.eye)
      continue
    }
    openEye(cx, top + 1)
  }

  // ----- things Clawd holds -----
  if (a) {
    const d = a.side
    if (a.kind === 'search') drawLens(d, sx, top)
    if (a.kind === 'web') drawAntenna(a, sx, top)
    if (a.kind === 'tool') {
      // a pulsing pixel star held out in front
      const cx = d > 0 ? sx + 13 : sx - 3
      const cy = top + 1
      // eight rays like the Claude star: long straight ones, short diagonals, pulsing
      const bright = Math.floor(step / 4) % 2 === 0
      set(cx, cy, 0xffffff)
      for (let k = 1; k <= 2; k++) {
        const color = k === 1 ? (bright ? 0xffffff : 0xf6b79c) : bright ? C.light : C.body
        set(cx + k, cy, color)
        set(cx - k, cy, color)
        set(cx, cy + k, color)
        set(cx, cy - k, color)
      }
      for (const [ox, oy] of [[1, 1], [-1, -1], [1, -1], [-1, 1]] as const) set(cx + ox, cy + oy, C.light)
    }
  }
  if (mode === 'ponder') {
    const f = 1 - modeT / 22
    text(sx + 5, Math.floor((top - 2) / 2), at(SPIN.slice(0, 6), f), at([0x7a4a3a, 0xb5583d, 0xd77757, 0xeb9a7e, 0xf6b79c, 0xffffff], f))
  }

  // where the failure line sits: beside the rain cloud, never under it
  const tickerUp = !!a && a.ticker.length > 0
  let failStart = -1
  let failChars: Seg[] = []
  if (banner?.kind === 'fail' && !tickerUp) {
    for (const [s, color] of banner.segs) for (const ch of s) failChars.push([ch, color])
    failChars = failChars.slice(0, 26)
    const right = sx + 13
    const left = sx - 1 - failChars.length
    failStart = right + failChars.length <= w ? right : left >= 0 ? left : Math.max(0, Math.min(w - failChars.length, sx + 5 - Math.floor(failChars.length / 2)))
  }
  // the cloud shares the top line with the text: it waits while a ticker holds the
  // line, and stays away when there is no room for the failure beside it
  const cloudFits = failStart < 0 || failStart >= sx + 13 || failStart + failChars.length <= sx

  // ----- rain cloud over a failure -----
  if (rainT > 0 && !tickerUp && cloudFits) {
    const cx = sx + 1
    const cy = Math.max(0, top - 4)
    const drift = Math.round(Math.sin(step / 6))
    const cloudTop = [2, 3, 4, 6, 7]
    for (const c of cloudTop) set(cx + c + drift, cy, 0xc4c9d4)
    rect(cx + 1 + drift, cy + 1, 8, 1, 0x8d93a0)
    {
      spawn({ x: cx + 1 + drift + Math.floor(rand(0, 8)), y: cy + 2, vy: 0.55, glyph: pick(['╷', '╎', '·']), color: 0x6fa8ff, life: Math.max(1, Math.floor((top - cy - 3) / 0.55)) })
    }
  }

  // particles
  for (const p of parts) {
    const cx = Math.round(p.x)
    const cy = Math.floor(p.y / 2)
    const age = 1 - p.life / p.max
    text(cx, cy, p.glyphs ? at(p.glyphs, age) : p.glyph, p.fade ? at(p.fade, age) : p.color)
  }

  // ----- the ticker over Clawd's head: the command, the file, what changed -----
  if (a && a.ticker.length > 0) {
    const chars: Seg[] = []
    for (const [s, color] of a.ticker) for (const ch of s) chars.push([ch, color])
    const typed = tickerTyped(a)
    const done = typed >= chars.length
    let status: Seg | null = null
    if (!done) status = Math.floor(step / 3) % 2 ? ['▌', INK.green] : null
    else if (a.kind === 'todo') status = null
    else if (a.ok === null) status = a.kind === 'bash' ? [BRAILLE[step % BRAILLE.length]!, 0xf4c430] : null
    else status = a.ok ? ['✓', INK.ok] : ['✗', INK.red]
    const shown = chars.slice(0, typed)
    const width = Math.min(w, 32)
    const flowing = done && shown.length + 2 > width
    let view: Seg[]
    if (!flowing) {
      view = shown.length + 2 > width ? shown.slice(-(width - 2)) : shown
    } else {
      // too long to fit: the text flows past, right to left; the status stays put after it
      const loop: Seg[] = [...shown, [' ', DEFAULT], [' ', DEFAULT], [' ', DEFAULT]]
      const off = Math.floor(a.t / 2) % loop.length
      view = Array.from({ length: width - 2 }, (_, i) => loop[(off + i) % loop.length]!)
    }
    const body = view.length
    if (status) view = [...view, [' ', DEFAULT], status]
    // anchored so typing grows rightward from a fixed start over Clawd
    const span = Math.min(width, chars.length + 2)
    const start = Math.max(0, Math.min(w - span, sx + 5 - Math.floor(span / 2)))
    // reading: a highlight bar slides along the name, like eyes along a line
    const sweep = a.kind === 'read' ? Math.floor(a.t / 2) % (view.length + 8) : -99
    view.forEach(([glyph, color], i) => {
      let ch = glyph
      let c = color
      let bg = DEFAULT
      if (flowing && (i === 0 || i === body - 1)) c = dim(color)
      if (a.kind === 'todo' && ch === '◐') ch = MOON[Math.floor(step / 3) % MOON.length]!
      if (i >= 2 && Math.abs(i - sweep) <= 1) {
        c = 0xffffff
        bg = i === sweep ? 0x4f8fd0 : 0x35648f
      }
      text(start + i, 0, ch, c, bg)
    })
  }

  // ----- a banner after a tool answered, when no ticker holds the line -----
  if (banner && !(a && a.ticker.length > 0)) {
    const b = banner
    if (b.kind === 'fail') {
      // a red line beside the rain cloud, naming what failed
      const shown = failChars
      const start = failStart
      const pulse = b.t < 12 && Math.floor(b.t / 2) % 2 === 1
      shown.forEach(([ch, color], i) => text(start + i, 0, ch, i === 0 && pulse ? 0xffffff : color))
    } else {
      // a little git graph: old commits, then the new one pops in with its hash and branch
      const start = commitStart()
      const old = Math.min(3, Math.floor(b.t / 3))
      for (let i = 0; i < old; i++) text(start + i * 2, 0, '●─', 0x6e6a78)
      if (b.t >= 10) {
        const node = b.t < 14 ? '✺' : Math.floor(b.t / 4) % 2 ? '●' : '◉'
        text(start + 6, 0, node, b.t < 14 ? 0xffffff : INK.ok)
        const chars: Seg[] = []
        for (const [s, color] of b.segs) for (const ch of s) chars.push([ch, color])
        chars.slice(0, Math.max(0, (b.t - 13) * 2)).forEach(([ch, color], i) => text(start + 8 + i, 0, ch, color))
      }
    }
  }

  // ----- props -----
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
    // the handle runs from the rim's lower corner back toward Clawd's hand
    const hx = d > 0 ? lx : lx + 3
    set(hx, ly + 3, 0x6e4426)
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
      // a glyph without a background of its own goes behind pixels: Clawd hides what passes behind him
      const covered = px[2 * r * w + c] !== DEFAULT || px[(2 * r + 1) * w + c] !== DEFAULT
      if (glyph && !(covered && tb[i] === DEFAULT)) {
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
  return toBase64(new Uint8Array(out.buffer))
}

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

const baseName = (p: unknown) => (typeof p === 'string' ? p.split('/').pop() || p : '')
const lineCount = (s: unknown) => (typeof s === 'string' && s.length > 0 ? s.split('\n').length : 0)

function tickerFor(kind: ActKind, tool: string, input: Record<string, unknown>, command: string): Seg[] {
  switch (kind) {
    case 'bash':
      return command ? [['$ ', C.body], [command, INK.green]] : []
    case 'edit': {
      const segs: Seg[] = [['✎ ', INK.pen], [baseName(input.file_path ?? input.notebook_path) || tool, DEFAULT]]
      if (tool === 'Edit') segs.push([` −${lineCount(input.old_string)}`, INK.red], [` +${lineCount(input.new_string)}`, INK.ok])
      return segs
    }
    case 'write':
      return [['✚ ', INK.ok], [baseName(input.file_path) || tool, DEFAULT], [` +${lineCount(input.content)}`, INK.ok]]
    case 'read':
      return [['≡ ', INK.page], [baseName(input.file_path) || tool, DEFAULT]]
    case 'todo':
      return taskTicker()
    default:
      return []
  }
}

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
  const valid = (v: unknown): v is TaskStatus => v === 'pending' || v === 'in_progress' || v === 'completed'
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const doneBefore = new Set([...tasks].filter(([, t]) => t.status === 'completed').map(([k]) => k))
  if (tool === 'TodoWrite' && Array.isArray(input.todos)) {
    tasks.clear()
    input.todos.forEach((t: unknown, i) => {
      const todo = (t ?? {}) as Record<string, unknown>
      tasks.set(String(i + 1), { status: valid(todo.status) ? todo.status : 'pending', label: str(todo.activeForm) || str(todo.content) })
    })
  } else if (tool === 'TaskCreate') {
    tasks.set(String(++taskSeq), { status: 'pending', label: str(input.activeForm) || str(input.subject) })
  } else if (tool === 'TaskUpdate' && typeof input.taskId === 'string') {
    const task = tasks.get(input.taskId) ?? { status: 'pending' as TaskStatus, label: '' }
    if (input.status === 'deleted') tasks.delete(input.taskId)
    else {
      if (valid(input.status)) task.status = input.status
      task.label = str(input.activeForm) || str(input.subject) || task.label
      tasks.set(input.taskId, task)
    }
  }
  // a task newly done: a nod and a spark over Clawd's head
  for (const [k, t] of tasks) {
    if (t.status === 'completed' && !doneBefore.has(k)) {
      nodT = 6
      emitSparks(x + 5, 2, 5, [0xffffff, 0x9cf2b0, 0x3fdc6a, 0x2c9a4a, 0x1f5f33])
      break
    }
  }
}

// the task list as one line: ✓ done, ◐ in progress, ○ to do, the count, what is being worked on
function taskTicker(): Seg[] {
  const list = [...tasks.values()]
  if (list.length === 0) return []
  const done = list.filter(t => t.status === 'completed').length
  const busy = list.find(t => t.status === 'in_progress')
  const segs: Seg[] = []
  if (list.length <= 10) {
    for (const t of list) {
      segs.push(t.status === 'completed' ? ['✓', INK.ok] : t.status === 'in_progress' ? ['◐', 0xf4c430] : ['○', 0x8a8a96])
    }
  } else {
    segs.push([`✓${done}`, INK.ok])
    if (busy) segs.push([' ◐', 0xf4c430])
    segs.push([` ○${list.length - done - (busy ? 1 : 0)}`, 0x8a8a96])
  }
  segs.push([` ${done}/${list.length}`, DEFAULT])
  const short = (t: string) => ([...t].length > 16 ? [...t].slice(0, 15).join('') + '…' : t)
  if (busy?.label) segs.push([' · ', 0x8a8a96], [short(busy.label), DEFAULT])
  else if (done === list.length) segs.push([' · ', 0x8a8a96], ['all done', INK.ok])
  return segs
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
    let label = ''
    try {
      wake()
      working = true
      const input = e as unknown as Record<string, unknown>
      kind = kindOf(e.tool)
      command = typeof input.command === 'string' ? input.command.replace(/\s+/g, ' ').trim() : ''
      if (kind === 'todo') noteTasks(e.tool, input)
      const ticker = tickerFor(kind, e.tool, input, command)
      label = kind === 'bash' ? command : kind === 'todo' ? e.tool : (ticker[1]?.[0] ?? e.tool)
      id = startAct(kind, command, ticker)
    } catch {
      // Clawd never stands in a tool's way
    }
    let ran
    try {
      ran = await next(e)
    } catch (err) {
      if (id) finishAct(id, false, kind, command, label)
      throw err
    }
    try {
      const result = (ran as { result?: unknown }).result
      const stdout = result && typeof result === 'object' && typeof (result as { stdout?: unknown }).stdout === 'string' ? (result as { stdout: string }).stdout : ''
      if (id) finishAct(id, ran.deny === undefined && ran.isError !== true, kind, command, label, stdout)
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
