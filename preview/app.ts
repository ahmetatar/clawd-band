import { createClawd } from './.gen/clawd'

type Clawd = ReturnType<typeof createClawd>
type Ctx = { c: Clawd; id: number }
type Cue = [at: number, run: (s: Ctx) => void]
type Card = { group: string; title: string; tag: string; text: string; length: number; cues: Cue[]; start?: (c: Clawd) => void }

const COLS = 36
const CW = 14 // cell width in css px
const CH = 28 // cell height: two square pixels
const TICK_MS = 66
const DEFAULT = 0x01000000
const BG = '#16161b'
const FG = '#e8e6e3'

type Kind = Parameters<Clawd['startAct']>[0]
const NAMES: Record<string, string> = { bash: 'Bash', edit: 'Edit', write: 'Write', read: 'Read' }
const tool = (kind: Kind, command: string, ok: boolean, end: number, input: Record<string, unknown> = {}, output = ''): Cue[] => [
  [1, s => {
    s.c.center(kind)
    s.id = s.c.startAct(kind, command, s.c.tickerFor(kind, NAMES[kind] ?? '', input, command))
  }],
  [end, s => s.c.finishAct(s.id, ok, kind, command, kind === 'bash' ? command : String(input.file_path ?? '').split('/').pop(), output)],
]
const TASKS = ['Reading the code', 'Writing the parser', 'Adding tests', 'Running the tests', 'Updating the docs']
const todos = (statuses: string[]) => ({ todos: statuses.map((status, i) => ({ status, content: TASKS[i]!, activeForm: TASKS[i]! })) })
const todoAt = (at: number, statuses: string[]): Cue[] => [
  [at, s => {
    s.c.noteTasks('TodoWrite', todos(statuses))
    if (at < 10) s.c.center('none')
    s.id = s.c.startAct('todo', '', s.c.tickerFor('todo', 'TodoWrite', {}, ''))
  }],
  [at + 20, s => s.c.finishAct(s.id, true, 'todo', '')],
]

const CARDS: Card[] = [
  { group: 'tools', title: 'Terminal', tag: 'Bash', text: 'The command types itself out in green over Clawd\'s head and flows past when it is long. A spinner runs, then ✓ or ✗. Clawd taps away at the keys.', length: 97, cues: tool('bash', 'npm run build -- --filter=web --verbose', true, 80) },
  { group: 'tools', title: 'Editing', tag: 'Edit', text: 'The file\'s name and the change over Clawd\'s head: lines removed in red, lines added in green. Clawd writes in the air.', length: 68, cues: tool('edit', '', true, 50, { file_path: 'src/components/Header.tsx', old_string: 'a\nb', new_string: 'a\nb\nc\nd\ne' }) },
  { group: 'tools', title: 'Writing', tag: 'Write', text: 'The new file\'s name and how many lines it holds.', length: 68, cues: tool('write', '', true, 50, { file_path: 'docs/CHANGELOG.md', content: Array(42).fill('x').join('\n') }) },
  { group: 'tools', title: 'Reading', tag: 'Read', text: 'The file\'s name over Clawd\'s head, a light sweeping across it while Clawd\'s eyes scan back and forth.', length: 73, cues: tool('read', '', true, 55, { file_path: 'hooks/register.tsx' }) },
  { group: 'tools', title: 'Searching', tag: 'Grep · Glob', text: 'A stroll with a magnifying glass. A golden ! and sparks when it finds something.', length: 100, cues: tool('search', '', true, 80) },
  { group: 'tools', title: 'On the web', tag: 'WebFetch · WebSearch', text: 'An antenna sprouts; signal waves ripple out and data bits fly back in.', length: 95, cues: tool('web', '', true, 75) },
  { group: 'tools', title: 'Sub-agents', tag: 'Agent', text: 'A little Clawd scampers off with a bindle over its shoulder and comes back holding up a gold gem, which it hands to Clawd in a golden burst.', length: 76, cues: tool('agent', '', true, 34) },
  {
    group: 'tools',
    title: 'Tasks',
    tag: 'TodoWrite · TaskCreate · TaskUpdate',
    text: 'The task list as one line over Clawd\'s head: ✓ done, a spinning ◐ in progress, ○ to do, the count and what is being worked on. Each finished task sparkles.',
    length: 160,
    cues: [
      ...todoAt(4, ['in_progress', 'pending', 'pending', 'pending', 'pending']),
      ...todoAt(34, ['completed', 'in_progress', 'pending', 'pending', 'pending']),
      ...todoAt(64, ['completed', 'completed', 'in_progress', 'pending', 'pending']),
      ...todoAt(94, ['completed', 'completed', 'completed', 'in_progress', 'pending']),
      ...todoAt(124, ['completed', 'completed', 'completed', 'completed', 'completed']),
    ],
  },
  { group: 'tools', title: 'Any other tool', tag: 'MCP · others', text: 'Clawd holds up a spinning Claude star.', length: 80, cues: tool('tool', '', true, 60) },

  { group: 'reactions', title: 'Thinking', tag: 'between tools', text: 'Runs back and forth on a trail of spinner sparks, stopping now and then to ponder.', length: 2000, cues: [[2, s => s.c.prompt()]] },
  { group: 'reactions', title: 'Something failed', tag: 'tool error', text: 'The line ends in a red ✗; Clawd jumps, then slumps under a rain cloud beside a red line naming what failed.', length: 102, cues: [...tool('bash', 'npm run lint', false, 26), [2, s => s.c.place(2)]] },
  { group: 'reactions', title: 'git commit', tag: 'Bash', text: 'A new node pops onto a little git graph over Clawd\'s head, with the commit\'s hash and branch, and Clawd jumps for joy.', length: 104, cues: tool('bash', 'git commit -m "feat: clawd"', true, 26, {}, '[main a3f9c2e] feat: clawd\n 1 file changed') },
  { group: 'reactions', title: 'Tests passed', tag: 'Bash', text: 'A passing test command (test, jest, vitest, pytest…) means a confetti dance.', length: 64, cues: [[2, s => { s.c.idle(); s.c.center('none'); s.c.dance() }]] },
  { group: 'reactions', title: 'Turn finished', tag: 'turn.complete', text: 'Three happy jumps and a burst of confetti.', length: 80, cues: [[2, s => { s.c.center('none'); s.c.complete() }]] },

  { group: 'idle', title: 'Hanging out', tag: 'idle', text: 'Drops in, waves, wanders, blinks, hops with hearts and hums a tune.', length: 2000, cues: [[1, s => s.c.idle()]] },
  { group: 'idle', title: 'Asleep', tag: 'after 3 min', text: 'Nods off with floating z Z until your next prompt.', length: 400, cues: [[30, s => s.c.sleep()]] },
]

const hex = (n: number) => '#' + (n & 0xffffff).toString(16).padStart(6, '0')

function draw(g: CanvasRenderingContext2D, cells: string, rows: number) {
  const bin = atob(cells)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const u = new Uint32Array(bytes.buffer)
  g.fillStyle = BG
  g.fillRect(0, 0, COLS * CW, rows * CH)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLS; c++) {
      const o = (r * COLS + c) * 3
      const cp = u[o]!
      const fg = u[o + 1]!
      const bg = u[o + 2]!
      const x = c * CW
      const y = r * CH
      if (bg !== DEFAULT) {
        g.fillStyle = hex(bg)
        g.fillRect(x, y, CW, CH)
      }
      if (cp === 0x20) continue
      g.fillStyle = fg === DEFAULT ? FG : hex(fg)
      const part = { 0x2580: [0, 0.5], 0x2584: [0.5, 0.5], 0x2588: [0, 1], 0x2586: [0.25, 0.75], 0x2582: [0.75, 0.25] }[cp]
      if (part) {
        g.fillRect(x, y + Math.round(part[0]! * CH), CW, Math.round(part[1]! * CH))
      } else {
        g.fillText(String.fromCodePoint(cp), x + CW / 2, y + CH / 2 + 1)
      }
    }
  }
}

const groups: Record<string, HTMLElement> = {
  tools: document.getElementById('tools')!,
  reactions: document.getElementById('reactions')!,
  idle: document.getElementById('idle')!,
}

const live: { card: Card; s: Ctx; g: CanvasRenderingContext2D; t: number; visible: boolean }[] = []

for (const card of CARDS) {
  const el = document.createElement('article')
  el.className = 'card'
  el.innerHTML = `
    <div class="screen"><canvas></canvas></div>
    <div class="meta">
      <div class="head"><h3></h3><span class="tag"></span></div>
      <p></p>
    </div>`
  el.querySelector('h3')!.textContent = card.title
  el.querySelector('.tag')!.textContent = card.tag
  el.querySelector('p')!.textContent = card.text
  groups[card.group]!.append(el)

  const c = createClawd()
  c.setup(COLS)
  const canvas = el.querySelector('canvas')!
  const dpr = window.devicePixelRatio || 1
  canvas.width = COLS * CW * dpr
  canvas.height = c.rows * CH * dpr
  canvas.style.width = `${COLS * CW}px`
  canvas.style.height = `${c.rows * CH}px`
  const g = canvas.getContext('2d')!
  g.scale(dpr, dpr)
  g.font = `${CH * 0.72}px "SF Mono", Menlo, "DejaVu Sans Mono", monospace`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const entry = { card, s: { c, id: 0 }, g, t: 0, visible: true }
  live.push(entry)
  new IntersectionObserver(([e]) => (entry.visible = !!e?.isIntersecting)).observe(el)
}

setInterval(() => {
  for (const e of live) {
    const t = e.t++ % e.card.length
    for (const [at, run] of e.card.cues) if (at === t) run(e.s)
    e.s.c.simulate()
    if (e.visible) draw(e.g, e.s.c.paint(), e.s.c.rows)
  }
}, TICK_MS)
