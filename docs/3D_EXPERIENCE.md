# Jumble Games: 3D experience plan

The goal: the moment a judge opens the link, it should feel like walking onto the floor of a huge live TV game show. The chain is slow, so nothing on screen is ever allowed to look like it is waiting.

## 1. The world: the Jumble Dome

The Jumble Dome is a stadium-sized TV studio built for one tournament. It belongs to the mega game-show genre, but it is our own design. It uses no names, logos, sets, costumes or music from any real show (see DECISIONS D2).

| Element | What it is | How we build it |
|---|---|---|
| **The stadium** | A tiered bowl that fades into darkness, with a thick lighting truss overhead and haze in the air | A low-poly bowl, instanced truss pieces, volumetric spotlight cones (drei `SpotLight`) |
| **The crowd** | Thousands of spectators who stand, cheer, gasp and fall silent on cue | Instanced flat sprites ("impostors") moved by a vertex shader. A crowd "mood" value drives them, and that same value drives the crowd audio. |
| **LED walls** | A ring of giant screens showing the round name, the countdown, seat portraits and replays. During hidden phases they show the encrypted handles. | Emissive planes with a shader-driven scrolling/glitch texture, plus HTML rendered to texture for text |
| **The Jackpot Vault** | A giant glass column of glowing tokens hanging above the arena. It shows the prize and holds the winner's moment. | Instanced coins, physics confetti, bloom |
| **The Game Master** | The contract, played as an off-screen announcer. It speaks only through LED-wall text and stingers. It has no face, because nobody can corrupt it. | Animated typography on the LED walls with sound stings. No AI voice. |
| **Contestants** | Eight semi-realistic fictional humans in seat-coloured bomber jackets, each with a glowing LED chest badge (glyph, or ciphertext while encrypted). See `docs/CASTING.md`. | AI-generated, rigged on Mixamo, compressed to GLB. Mixamo motion capture and ragdoll physics for falls. |

### Lighting rule: light means known, darkness means encrypted

- **Public moments are bright broadcast light.** This covers the lobby, results, replays and the winner: saturated colours, moving lights, confetti.
- **Hidden moments are a blackout.** Once picks lock and while the hidden state is being computed, the stadium lights cut. One cold spotlight stays on your own character, because you know your own move. The LED walls flip to scrolling ciphertext with the word ENCRYPTED.
- **Reveals bring the light back.** When the decryption arrives, the lights slam back on in sequence. That is the payoff for every round.

This rule also shows the judges our confidentiality design, without a single line of explanation text.

## 2. The three stages (one stadium, three set changes)

Every set change is a short cinematic of about 6 to 10 seconds. It also covers the transaction that starts the next game.

### Stage 1: Trapdoor Floor

- A 4×8 grid of glowing LED floor panels (32 tiles) on a platform over a deep pit with a faint red glow far below.
- **Choosing:** the camera looks down from a high overhead camera with a slow drift. You click a tile, or use the keyboard, and your Jumbler walks to it straight away. The tile pulses in your colour.
- **Other seats:** their picks are secret, so they stay on the start ledge, shuffling nervously, until the lock.
- **Lock and blackout:** at the lock, all Jumblers step forward into the dark. The LED walls show ENCRYPTED, the crowd hums, a heartbeat starts, and the floor creaks.
- **Reveal:**
  - The lights come up tile by tile.
  - Survivors are revealed standing on their tiles, which are lit.
  - Fallers are seen and heard dropping through the darkness into the pit, but never on a tile (D4).
  - Then there is a slow-motion cut to your own result.
- **Second chance (D5):** if a refill is needed, the pit lights up and a spotlight lottery picks who climbs back.

### Stage 2: Hidden Path (D35, D36)

- **The set:** a deep, lit shaft cut into the arena. Your 8×5 field of stone-and-steel pillars rises out of it row by row; drifting fog banks and a glow far below show the drop. A gantry overhead carries every player's safety cable on a trolley.
- **Opponents:** each crosses a single-file runway of 5 pillars beside your field, fully visible. A runway shows rows only, so columns stay private.
- **Your view:** pillars you've learned about keep their light (gold trail, green/red scans). In your next row, brighter pillars are likelier to be safe, from what you know.
- **A step:** you jump as soon as you lock in and balance on the pillar while it strains and sparks. Then it locks with a flash, or shatters: you drop, the cable bites, and you're winched back.
- **The scan:** once per game, a private test of one pillar; others see "SCAN USED" on the LED wall.
- **The end:** the path is decrypted and lit green row by row.

### Stage 3: Cover Duel (D41, D42)

- **The set (D44):** a round, two-step platform with a painted deck and two rows of three armoured barricades facing each other. Each barricade carries its name (LEFT / CENTRE / RIGHT) in lights. Behind each row is an LED wall in its finalist's colour; four lighting towers stand at the corners with beams in the finalists' colours. A cyan line runs down the middle. The host stands off to one side as the referee, in his own light.
- **Choosing (30 s):** the camera sits high behind the near row (yours, when you play). You pick by clicking the covers on the set or with the buttons. Your finalist walks to the cover you pick and crouches; that cover's top edge glows, and a red marker sits on the opponent's cover you aim at.
- **The tease:** an opponent who hasn't sealed yet is a backlit figure ducking between their covers and looking over the top. It is drawn at random by the viewer's browser, because the real hiding place is encrypted. Once they seal, the figure drops out of sight and their wall dims.
- **The wait (D45):** both rows go dark (darkness = encrypted) and the wall shows ciphertext. The camera cuts every 2.5 s between slow dollies (crane over both rows, your finalist behind their cover, the cover you aimed at, a track along the opponent's covers) while a light chases along the covers, the deck beats like a heart and the tower beams rake the rows, all quickening to the reveal.
- **The reveal:** a cut to the side. Both finalists rise from their real covers and fire paint blasters at the same moment. A hit bursts on the opponent and leaves a stain on their shirt; they slump while the shooter celebrates. A miss leaves a splat on the barricade that drips and stays for the rest of the duel. Specks of paint stay on the deck.
- **Round 5:** one barricade on each side blows in a shower of sparks, tips over into the middle, goes dark and smoulders; its buttons are disabled.
- **Lives:** three lamps per finalist on the HUD, the LED wall and the tag over the far row.
- **Champion:** crowd cutaway, then the winner from the front over their own barricade, under confetti in their colour, with every tower beam on them.

### Finale: The Reveal (the fairness proof)

- The lights come up on the whole stadium for the first time, the vault opens and confetti falls. "THE GAME MASTER REVEALS ALL."
- **The replay:** every hidden floor, the path and every pouch are publicly decrypted, then replayed broadcast-style. It uses a timeline scrubber, slow motion and on-screen labels.
- **Proof:** each decrypted value shows a "KMS-verified" stamp, with a link to the handle.
- This scene is the closing shot of the video.

## 3. Turning the wait into suspense

Each round has roughly 35 to 60 seconds of chain time: a 12 s block, plus a decryption that takes 10 s or more, plus the finalize transaction. The **director** is the layer that turns game events into scenes:

```
event stream ─► director ─► camera shots (Theatre.js sequences)
 (simulator      │       ─► animation states (one character controller per seat)
  or chain)      │       ─► lighting cues, LED-wall content
                 │       ─► audio cues (music stems, sound effects, crowd mood)
```

- **Your own moves react instantly.** Your character responds the moment you click; the transaction confirms in the background.
- **Every wait is a loop with an exit.** Suspense scenes loop for as long as the wait lasts and escalate over time: the camera pushes in slowly, the heartbeat speeds up, the lights flicker. The result plays as a separate "resolve" clip. Ten seconds and fifty seconds both feel intentional.
- **Results play before they reach the chain.** The result plays as soon as the relayer returns the decrypted values with their proof, before the finalize transaction lands. We then send the finalize together with the player's next move, saving one 12 s block per round (to be tested).
- **The countdown is part of the set.** The deadline timer is the big LED-wall clock, not a UI widget.

Event types (the boundary between the chain code and the 3D code):
`PhaseStarted`, `MoveLocked(seat)`, `AllLocked`, `AwaitingReveal`, `RoundResolved{...}`, `SeatEliminated`, `RefillDraw`, `StageTransition`, `TournamentRevealed{...}`.

## 4. Tech stack

| Concern | Choice |
|---|---|
| Rendering | React Three Fiber, drei, three.js |
| Post-processing | `@react-three/postprocessing`: bloom, vignette, depth of field for close-ups, film grain/chromatic aberration for the ENCRYPTED look |
| Physics | `@react-three/rapier` for tile flaps, falling bodies, crumbling pillars, marbles and confetti |
| Cinematics | Theatre.js for camera paths, light cues and stage transitions, designed in its studio UI and played back in code |
| Animation | GLB characters with Mixamo clips, played through `useAnimations` with crossfades, plus a small state machine per seat |
| State | zustand: the event store feeds the director |
| Audio | Howler.js with music stems (calm, tense, climax) crossfaded by the director. Crowd beds, stingers, positional sound effects. |
| UI overlay | Broadcast-style HUD in HTML/CSS: lower-third captions, scoreboard, countdown, "what the chain sees" panel |

## 5. Assets

| Asset | Source | Risk |
|---|---|---|
| Contestant character | Original Jumbler, modelled and rigged in code (section 5a) | Retargeting Mixamo clips onto our proportions can cause small foot slide or arm clipping. Fixed with per-bone offsets. The fallback is fully procedural animation. |
| Animations | Mixamo: idle, walk, nervous idle, fall, celebrate, defeat, climb, slam-button, plus a sitting idle for the duel | Mixamo's licence allows royalty-free use in games. We still record the licence in the README. |
| Stadium, truss, LED walls, pillars, tiles | **Mostly procedural in code**: instanced geometry and shaders | Low risk, and it doesn't depend on someone knowing Blender |
| Crowd | Instanced sprites with 6 to 8 poses | Low |
| Audio | CC0 or royalty-free libraries (Freesound CC0, Pixabay). Stingers are made ourselves. | Licences tracked in `CREDITS.md` |
| Fonts | Google Fonts with a condensed broadcast display face | — |

## 5a. Placeholder robot "Jumbler" (superseded by the human cast, D22)

The robot below stays in the code only as a stand-in while the human models are being made. Its skeleton uses Mixamo bone names, so the poses and state machine carry over to the human rigs unchanged.

- **Silhouette:** an athletic, slightly chunky toy-like humanoid, about 7 heads tall. It has rounded, hard-surface limbs with visible joint rings, magnetic boots and a small back-light pack (the Game 2 lantern).
- **Head:** a rounded-square broadcast monitor. The screen is the face, so it is faceless but readable. Pixel eyes show the emotion, which the director drives:

  | State | Screen |
  |---|---|
  | Idle | `•  •` blinking |
  | Nervous | `°  °` darting, sweat-drop pixel |
  | Locked in / encrypted | scrolling ciphertext |
  | Falling | `>  <` |
  | Safe | `^  ^` |
  | Eliminated | static noise, then `X  X` |
  | Winner | gold `★  ★` with confetti |
  | Reconnecting | a signal-bars icon |

  This gives eight faceless contestants real personality, and it reuses the LED-wall look.
- **Suit:** a two-tone suit in the seat colour, with a glowing chest glyph (◆ ▲ ● ■ ✚ ★ ⬢ ⬟) instead of numbers.
- **Built in code:** about 6 to 10k triangles of rounded primitives, merged into one skinned mesh. The skeleton is built with Mixamo bone names and a T-pose, so Mixamo clips apply directly. The screen face is a canvas texture, which costs almost nothing.
- **Motion:**
  - Mixamo motion capture for locomotion and emotes.
  - Rapier ragdoll for trapdoor falls and pillar collapses: real physics instead of a canned fall animation.
  - Procedural add-ons: look-at toward the camera, breathing, nervous jitter driven by the suspense level.
- **Originality checks:** not a bean shape and no visor (Among Us); no mask or tracksuit (Squid Game); not modelled on any real person.

## 6. Performance and loading budget

- **Target:** 60 fps on a MacBook Air M1 and 30+ fps on Intel Iris laptops. A low-graphics toggle turns off post-processing, shadows and volumetrics and lowers the render resolution (DPR 1).
- **Triangles:** at most about 250k on screen. Characters are 10 to 15k triangles, with lower-detail versions at distance.
- **Assets:** meshopt/Draco geometry and KTX2 textures, about 15 MB of 3D assets in total.
- **Shadows:** only the key spotlight and your own character's light cast real-time shadows.
- **Loading:** the ~50 MB FHE key download starts on the title screen and continues during the stadium fly-through intro. A judge never sees a bare spinner.

## 7. 3D milestones (run in parallel with the contract work)

| By | Milestone |
|---|---|
| Nov 28 | Character pipeline proven: rigged GLB with 6 clips loading in the browser at budget. Stadium grey box with the lighting rule (bright and blackout) working. |
| Dec 1 | Director + simulator: a full Game 1 round plays from simulated events, with camera, blackout, falls and placeholder sound. |
| Dec 4 | **Game 1 vertical slice:** final lighting, crowd, LED walls, trapdoor physics, audio. Connected to the real contract once Game 1 is live on Sepolia. |
| Dec 8 | Stage 2 set (fog pillars, lantern, silhouettes) and stage transitions |
| Dec 10 | Stage 3 duel set, marbles physics |
| Dec 12 | Finale reveal and replay, intro fly-through, polish pass, low-graphics mode, performance check on a mid-range laptop |
| Dec 13 | Capture the video footage from the engine |
