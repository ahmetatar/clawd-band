// Builds preview/index.html: every Clawd scene, animated by the mod's own code.
// Run from the repository root: bun preview/build.ts
import { mkdir } from 'node:fs/promises'

const root = new URL('..', import.meta.url).pathname
const src = await Bun.file(root + 'hooks/register.tsx').text()

// Everything above the hooks: the simulation and the renderer, wrapped in a
// factory so each card on the page gets its own Clawd.
const cut = src.indexOf('// ---------- hooks ----------')
if (cut < 0) throw new Error('hooks marker not found in register.tsx')
const body = src.slice(0, cut).replace(/^import type .*$/m, '')

const factory = `export function createClawd() {
${body}
  return {
    simulate,
    paint,
    startAct,
    finishAct,
    noteTasks,
    tickerFor,
    rows: ROWS,
    setup(w: number) {
      cols = w
      x = Math.max(0, Math.round(w / 2 - SPRITE_W / 2))
      lastActivity = step
    },
    // put Clawd where a scene of this kind sits centered
    center(kind: ActKind | 'none') {
      const width = ({ search: 5, tool: 4 } as Record<string, number>)[kind] || 0
      x = Math.max(0, Math.round((cols - SPRITE_W - (width ? width + 2 : 0)) / 2))
      dir = 1
      alt = 0
      vh = 0
    },
    place(px: number) {
      x = px
      dir = 1
    },
    dance() {
      emitConfetti(x + 5, GROUND - 7, 12)
      setMode('dance', 48)
    },
    prompt() {
      wake()
      working = true
      if (!act) {
        jump(1.5)
        setMode('run')
      }
    },
    complete() {
      lastActivity = step
      working = false
      if (act) pendingParty = true
      else {
        hops = 3
        setMode('party', 70)
        emitConfetti(x + 5, GROUND - 7, 14)
      }
    },
    sleep() {
      working = false
      lastActivity = -1e9
      if (mode !== 'drop') setMode('sleep')
    },
    idle() {
      working = false
      lastActivity = step
    },
  }
}
`
await mkdir(root + 'preview/.gen', { recursive: true })
await Bun.write(root + 'preview/.gen/clawd.ts', factory)

const out = await Bun.build({ entrypoints: [root + 'preview/app.ts'], minify: true, target: 'browser' })
if (!out.success) {
  for (const log of out.logs) console.error(log)
  process.exit(1)
}
const js = await out.outputs[0]!.text()
const html = (await Bun.file(root + 'preview/template.html').text()).replace('/*__APP__*/', () => js)
await Bun.write(root + 'preview/index.html', html)
console.log('wrote preview/index.html')
