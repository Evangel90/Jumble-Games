// Expands app/src/audio/lines.ts into every concrete line (per contestant / per count).
// Writes tools/audio/lines.json (input for make_voice.py) and docs/VOICE_SCRIPT.md.
//   node tools/audio/voice_script.mjs        (Node 22.18+, TypeScript types are stripped)
import { writeFileSync } from 'node:fs'
import { LINES, SPEAKERS } from '../../app/src/audio/lines.ts'

const NAMES = [['dami', 'Dami'], ['rosa', 'Rosa'], ['kenji', 'Kenji'], ['aisha', 'Aisha'], ['bjorn', 'Bjorn'], ['priya', 'Priya'], ['marcus', 'Marcus'], ['lena', 'Lena']]
const WORDS = ['zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']
const out = []
for (const [group, lines] of Object.entries(LINES)) {
  for (const l of lines) {
    const base = { group, who: l.who, hype: !!l.hype }
    if (l.text.includes('{name}')) for (const [id, name] of NAMES) out.push({ ...base, key: `${l.key}.${id}`, text: l.text.replaceAll('{name}', name) })
    else if (l.text.includes('{n}')) for (let n = 1; n <= 7; n++) out.push({ ...base, key: `${l.key}.n${n}`, text: l.text.replaceAll('{n}', WORDS[n]) })
    else out.push({ ...base, key: l.key, text: l.text })
  }
}
writeFileSync('tools/audio/lines.json', JSON.stringify(out, null, 1))
const md = `# Jumble Games: commentary script

The commentary is a football-style two-person booth:
- **${SPEAKERS.lead}** (lead): play-by-play, all energy.
- **${SPEAKERS.co}** (co-commentator): explains what the encryption is doing.

The voices are **generated** with Kokoro, an open-source text-to-speech model (Apache-2.0), by \`tools/audio/make_voice.py\`. The demo video's narration is a real person (see the brief). Players can switch the commentary voice off with **V**; captions stay on.

There are ${out.length} lines in total. This file is generated from \`app/src/audio/lines.ts\`.

| Who | Key | Line |
|---|---|---|
${out.map((l) => `| ${SPEAKERS[l.who]} | \`${l.key}\` | ${l.text} |`).join('\n')}
`
writeFileSync('docs/VOICE_SCRIPT.md', md)
console.log('lines', out.length)
