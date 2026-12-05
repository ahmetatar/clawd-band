# clawd-band

**A tiny pixel Clawd that lives above your Claude Code prompt and acts out what Claude is doing.**

Clawd is drawn in true colour with half-block pixels, runs at ~15 fps, and reacts to
every prompt, tool call and turn in your session. It's a Claude Code *mod*: one hooks
module, no dependencies, nothing leaves your machine.

## What Clawd does

### While Claude works, every tool gets its own scene

| Tool | Scene |
| --- | --- |
| **Bash** | The command types itself out in green over Clawd's head and flows past when it's long; a braille spinner runs, then `✓` or `✗`. Clawd taps away at the keys. |
| **Edit** | The file's name and the change over Clawd's head: `✎ Header.tsx −2 +5`, removed lines in red, added in green. Clawd writes in the air. |
| **Write** | The new file's name and its size: `✚ CHANGELOG.md +42`. |
| **Read** | The file's name over Clawd's head, a highlight sliding along it while Clawd's eyes scan back and forth. |
| **Grep / Glob** | Clawd strolls around with a magnifying glass, `?` popping up as it searches, and a golden `!` with sparks when it finds something. |
| **WebFetch / WebSearch** | An antenna sprouts from Clawd's head, its tip blinking; signal waves `( )` ripple out and green data bits fly back in. |
| **Agent** | A little Clawd splits off its side in a puff of sparks and scampers off with a bindle over its shoulder. When the sub-agent is done it comes back holding a glinting gold gem up high and hands it over in a golden burst; if the sub-agent failed, it trudges back slowly, empty-handed and heavy-eyed. Parallel agents, parallel minis. |
| **TodoWrite / TaskCreate / TaskUpdate** | The task list as one line over Clawd's head: `✓✓◐○○ 2/5 · Adding tests`, a spinning `◐` for the task in progress. Each finished task sparkles; Clawd points up at the list. |
| **Anything else** | Clawd holds up a spinning Claude star `✻`. |

Between tools Clawd runs back and forth leaving a trail of spinner sparks, and now and
then stops to "ponder", growing a star `· ✢ ✳ ✶ ✻ ✽` above its head.

### Reactions

- **Tool succeeded:** a small nod.
- **Tool failed:** the line ends in a red `✗`; Clawd jumps, then slumps under a rain cloud next to a red line naming what failed (`✗ npm run lint`).
- **`git commit` succeeded:** a new node pops onto a little git graph over Clawd's head with the commit's hash and branch (`●─●─●─◉ a3f9c2e main`), and Clawd jumps for joy.
- **Tests passed** (a Bash command with `test`, `jest`, `vitest`, `pytest`…): a confetti dance. Failed tests mean a longer rain.
- **Turn finished:** three happy jumps and a burst of confetti.
- **Turn interrupted:** Clawd sits down.

### When you're idle

Clawd drops in when the session starts, waves, then wanders, looks around, blinks, hops
with little hearts, hums `♪ ♫`, and after three minutes of quiet falls asleep (`z Z`)
until your next prompt.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install clawd-band --marketplace ahmetatar/clawd-band
```

Answer `y` to add the marketplace, then pick a scope (user scope = Clawd in every session).

Or from a shell:

```sh
claude plugin install clawd-band --marketplace ahmetatar/clawd-band
```

In the desktop app, where `/plugin` doesn't run: click **+** next to the prompt box,
then **Plugins → Add marketplace** with `ahmetatar/clawd-band`, then **Add plugin**.

## Good to know

- **Terminal only.** Clawd draws on the terminal surface; elsewhere the band stays empty.
- **Space.** The band above the prompt is 5 rows tall. Collapse it any time with
  `ctrl+x ctrl+a` (or the `[-]` next to it); Clawd stops drawing while it's collapsed.
- **A truecolor terminal** (iTerm2, Ghostty, WezTerm, Kitty, the VS Code terminal…) looks best.
- **Light on the machine.** About 15 frames a second while awake, about 5 while asleep,
  none while collapsed.
- **The tickers show the actual command and file names** over Clawd's head. They're only drawn in
  your own terminal, but keep it in mind when screen sharing.
- Built and tested on Claude Code 2.1.337.

## Developing

```sh
git clone https://github.com/ahmetatar/clawd-band
claude --plugin-dir ./clawd-band     # run a session with your local copy
claude plugin validate ./clawd-band  # check it the way the engine will
claude plugin test ./clawd-band      # run hooks/*.test.tsx
```

Everything lives in `hooks/register.tsx`: the simulation (`simulate`), the pixel renderer
(`paint`) and the hooks that feed it.

`preview/index.html` is a gallery of every scene, animated by that same code in the browser.
Open it locally, and rebuild it after changing the mod:

```sh
bun preview/build.ts
```

## License

MIT. Clawd is Anthropic's Claude Code mascot; this is an unofficial fan mod.
