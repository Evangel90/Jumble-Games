import * as Tone from 'tone'
import type { Phase } from '../stage/trapdoor/round'

/**
 * The Jumble Games score: original, procedural, adaptive (Tone.js). Nothing is sampled,
 * so there is no licensing question. Layers:
 *
 *   broadcast  four-on-the-floor theme in A minor (i–VI–III–VII), energy follows the phase
 *   tension    sub drone + heartbeat that speeds up + noise riser into the reveal
 *   crowd      filtered noise bed with cheers / gasps
 *   stingers   lock hit, survive stab, fall boom, drumroll, finale chord, UI ticks
 */

const CHORDS = [
  ['A3', 'C4', 'E4'],
  ['F3', 'A3', 'C4'],
  ['C4', 'E4', 'G4'],
  ['G3', 'B3', 'D4'],
]
const ROOTS = ['A1', 'F1', 'C2', 'G1']
const ARP = [0, 1, 2, 1, 0, 2, 1, 2]

type Energy = { kick: boolean; clap: boolean; hats: 0 | 1 | 2; bass: boolean; pad: boolean; arp: boolean }
const OFF: Energy = { kick: false, clap: false, hats: 0, bass: false, pad: false, arp: false }

/** Tone's monophonic synths reject two triggers at the same instant: keep times strictly increasing. */
const lastAt = new WeakMap<object, number>()
function at(synth: object, t = Tone.now()) {
  const prev = lastAt.get(synth) ?? 0
  const next = Math.max(t, prev + 0.002)
  lastAt.set(synth, next)
  return next
}

class Score {
  started = false
  private muted = false
  private energy: Energy = OFF
  private step = 0

  // Buses
  private master!: Tone.Gain
  private broadcast!: Tone.Gain
  private tension!: Tone.Gain
  private crowdGain!: Tone.Gain
  private crowdFilter!: Tone.Filter

  // Instruments
  private kick!: Tone.MembraneSynth
  private clap!: Tone.NoiseSynth
  private hat!: Tone.NoiseSynth
  private bass!: Tone.MonoSynth
  private pad!: Tone.PolySynth
  private arp!: Tone.Synth
  private heart!: Tone.MembraneSynth
  private heartLoop!: Tone.Loop
  private riserGain!: Tone.Gain
  private riserFilter!: Tone.Filter
  private boom!: Tone.MembraneSynth
  private crash!: Tone.NoiseSynth
  private stab!: Tone.PolySynth
  private sweep!: Tone.Synth
  private snare!: Tone.NoiseSynth
  private blip!: Tone.Synth
  private hands!: Tone.NoiseSynth
  private handsGain!: Tone.Gain

  private starting: Promise<void> | null = null
  /** Safe to call from several places at once: the audio graph is built exactly once. */
  start() {
    this.starting ??= this.build()
    return this.starting
  }

  private async build() {
    await Tone.start()
    this.started = true

    const limiter = new Tone.Limiter(-1).toDestination()
    const comp = new Tone.Compressor({ threshold: -20, ratio: 3, attack: 0.01, release: 0.2 }).connect(limiter)
    this.master = new Tone.Gain(this.muted ? 0 : 0.9).connect(comp)
    const reverb = new Tone.Reverb({ decay: 5, wet: 0.28 }).connect(this.master)

    this.broadcast = new Tone.Gain(0).connect(this.master)
    this.tension = new Tone.Gain(0).connect(this.master)

    // ---- broadcast theme ----------------------------------------------------------
    this.kick = new Tone.MembraneSynth({ pitchDecay: 0.03, octaves: 6, envelope: { attack: 0.001, decay: 0.32, sustain: 0 } })
      .connect(this.broadcast)
    this.kick.volume.value = -4
    this.clap = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.16, sustain: 0 } })
    this.clap.chain(new Tone.Filter(1800, 'bandpass'), this.broadcast)
    this.clap.volume.value = -12
    this.hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.045, sustain: 0 } })
    this.hat.chain(new Tone.Filter(8000, 'highpass'), this.broadcast)
    this.hat.volume.value = -22
    this.bass = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: { type: 'lowpass', Q: 3 },
      envelope: { attack: 0.005, decay: 0.2, sustain: 0.2, release: 0.1 },
      filterEnvelope: { attack: 0.005, decay: 0.15, sustain: 0.1, baseFrequency: 120, octaves: 3 },
    }).connect(this.broadcast)
    this.bass.volume.value = -10
    this.pad = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 28 },
      envelope: { attack: 0.4, decay: 0.3, sustain: 0.6, release: 1.4 },
    })
    this.pad.chain(new Tone.Filter(1400, 'lowpass'), new Tone.Chorus(2, 2.5, 0.4).start(), reverb)
    this.pad.volume.value = -24
    this.arp = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.002, decay: 0.12, sustain: 0, release: 0.05 } })
    this.arp.chain(new Tone.Filter(2600, 'lowpass'), new Tone.FeedbackDelay('8n.', 0.28), this.broadcast)
    this.arp.volume.value = -22

    const transport = Tone.getTransport()
    transport.bpm.value = 118
    new Tone.Loop((time) => this.tick16(time), '16n').start(0)

    // ---- tension ------------------------------------------------------------------
    const droneFilter = new Tone.Filter(160, 'lowpass').connect(this.tension)
    new Tone.LFO('0.08hz', 110, 260).connect(droneFilter.frequency).start()
    for (const [note, detune] of [['A1', 0], ['A1', 9], ['E2', -6]] as const) {
      const o = new Tone.Oscillator(note, 'sawtooth').connect(droneFilter)
      o.detune.value = detune
      o.volume.value = -14
      o.start()
    }
    // A thin, uneasy high tone that only exists inside the tension bus.
    const shimmer = new Tone.Oscillator('A#4', 'sine')
    shimmer.volume.value = -36
    shimmer.chain(new Tone.Tremolo(5, 0.7).start(), this.tension)
    shimmer.start()

    this.heart = new Tone.MembraneSynth({ pitchDecay: 0.08, octaves: 3, envelope: { attack: 0.002, decay: 0.28, sustain: 0 } })
      .connect(this.tension)
    this.heart.volume.value = 2
    this.heartLoop = new Tone.Loop((time) => {
      this.heart.triggerAttackRelease('A0', '16n', time, 0.9)
      this.heart.triggerAttackRelease('A0', '16n', time + 0.2, 0.6)
    }, 1.05)

    this.riserFilter = new Tone.Filter(200, 'lowpass')
    this.riserGain = new Tone.Gain(0).connect(this.master)
    new Tone.Noise('white').chain(this.riserFilter, this.riserGain).start()

    // ---- crowd --------------------------------------------------------------------
    this.crowdFilter = new Tone.Filter(900, 'bandpass')
    this.crowdFilter.Q.value = 0.5
    this.crowdGain = new Tone.Gain(0).connect(this.master)
    const crowdLfo = new Tone.LFO('0.23hz', 0.7, 1).start()
    const wobble = new Tone.Gain(1)
    crowdLfo.connect(wobble.gain)
    new Tone.Noise('pink').chain(this.crowdFilter, new Tone.Filter(3200, 'lowpass'), wobble, this.crowdGain).start()

    // ---- stingers / sfx -----------------------------------------------------------
    this.boom = new Tone.MembraneSynth({ pitchDecay: 0.4, octaves: 4, envelope: { attack: 0.001, decay: 1.6, sustain: 0, release: 0.4 } })
    this.boom.chain(reverb)
    this.boom.connect(this.master)
    this.boom.volume.value = -2
    this.crash = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 1.4, sustain: 0 } })
    this.crash.chain(new Tone.Filter(5000, 'highpass'), reverb)
    this.crash.volume.value = -16
    this.stab = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 18 },
      envelope: { attack: 0.005, decay: 0.35, sustain: 0.15, release: 0.6 },
    })
    this.stab.chain(new Tone.Filter(3200, 'lowpass'), reverb)
    this.stab.connect(this.master)
    this.stab.volume.value = -16
    this.sweep = new Tone.Synth({ oscillator: { type: 'sawtooth' }, envelope: { attack: 0.01, decay: 1.2, sustain: 0, release: 0.2 } })
    this.sweep.chain(new Tone.Filter(1200, 'lowpass'), reverb)
    this.sweep.volume.value = -18
    this.snare = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.07, sustain: 0 } })
    this.snare.chain(new Tone.Filter(2500, 'bandpass'), this.master)
    this.snare.volume.value = -14
    this.blip = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.03 } })
      .connect(this.master)
    this.blip.volume.value = -20
    // Applause: thousands of hands = many short, bright noise bursts, slightly roomy.
    this.handsGain = new Tone.Gain(0).connect(this.master)
    this.hands = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.03, sustain: 0 } })
    this.hands.chain(new Tone.Filter(1400, 'highpass'), new Tone.Filter(6500, 'lowpass'), new Tone.Reverb({ decay: 1.6, wet: 0.35 }), this.handsGain)
    this.hands.volume.value = -14

    transport.start()
  }

  private tick16(time: number) {
    const s = this.step++
    const bar = Math.floor(s / 16) % 4
    const pos = s % 16
    const e = this.energy
    const chord = CHORDS[bar]
    if (e.kick && pos % 4 === 0) this.kick.triggerAttackRelease('C1', '8n', time)
    if (e.clap && (pos === 4 || pos === 12)) this.clap.triggerAttackRelease('16n', time)
    if (e.hats === 1 && pos % 4 === 2) this.hat.triggerAttackRelease('32n', time, 0.9)
    if (e.hats === 2) this.hat.triggerAttackRelease('32n', time, pos % 4 === 2 ? 1 : 0.35)
    if (e.bass && pos % 2 === 0) {
      const root = Tone.Frequency(ROOTS[bar]).transpose(pos % 4 === 2 ? 12 : 0)
      this.bass.triggerAttackRelease(root.toFrequency(), '16n', time, pos % 4 === 0 ? 1 : 0.7)
    }
    if (e.pad && pos === 0) this.pad.triggerAttackRelease(chord, '1m', time, 0.6)
    if (e.arp) {
      const n = Tone.Frequency(chord[ARP[pos % 8] % 3]).transpose(pos >= 8 ? 24 : 12)
      this.arp.triggerAttackRelease(n.toFrequency(), '32n', time, 0.5 + (pos % 4 === 0 ? 0.3 : 0))
    }
  }

  private fade(bus: Tone.Gain, to: number, s: number) {
    bus.gain.cancelScheduledValues(Tone.now())
    bus.gain.rampTo(to, s)
  }

  crowd(level: number, s = 1.2) {
    if (!this.started) return
    this.crowdGain.gain.rampTo(level * 0.55, s)
  }

  /** Broad musical state per show phase. */
  setPhase(phase: Phase, length = 0) {
    if (!this.started) return
    this.heartLoop.stop()
    switch (phase) {
      case 'loading':
      case 'intro':
        this.energy = { kick: true, clap: true, hats: 2, bass: true, pad: true, arp: true }
        this.fade(this.broadcast, 0.9, 0.5)
        this.fade(this.tension, 0, 0.5)
        this.crowd(0.9)
        break
      case 'choosing':
        this.energy = { kick: true, clap: false, hats: 1, bass: true, pad: true, arp: false }
        this.fade(this.broadcast, 0.6, 1.5)
        this.fade(this.tension, 0, 1)
        this.crowd(0.35, 2)
        break
      case 'stepping':
        this.lockHit()
        this.fade(this.broadcast, 0, 1.2)
        this.fade(this.tension, 0.8, 2)
        this.crowd(0.12, 1.5)
        break
      case 'blackout': {
        this.energy = OFF
        this.fade(this.tension, 1, 2)
        this.crowd(0.05, 2)
        // Heartbeat speeds up across the wait; noise riser takes the last few seconds.
        const start = Tone.now()
        this.heartLoop.interval = 1.05
        this.heartLoop.start()
        const accel = window.setInterval(() => {
          const k = Math.min(1, (Tone.now() - start) / Math.max(1, length))
          this.heartLoop.interval = 1.05 - 0.5 * k
          if (k >= 1) clearInterval(accel)
        }, 500)
        const riserAt = Math.max(0, length - 6)
        this.riserFilter.frequency.cancelScheduledValues(start)
        this.riserGain.gain.cancelScheduledValues(start)
        this.riserFilter.frequency.setValueAtTime(200, start + riserAt)
        this.riserFilter.frequency.exponentialRampToValueAtTime(7000, start + length)
        this.riserGain.gain.setValueAtTime(0, start + riserAt)
        this.riserGain.gain.linearRampToValueAtTime(0.22, start + length)
        this.riserGain.gain.linearRampToValueAtTime(0, start + length + 0.15)
        break
      }
      case 'reveal':
        this.fade(this.tension, 0.45, 0.3)
        this.crowd(0.2, 0.5)
        break
      case 'rescue':
        this.fade(this.tension, 0.6, 1)
        this.crowd(0.5, 0.8)
        break
      case 'results':
        this.finale()
        this.energy = { kick: true, clap: true, hats: 2, bass: true, pad: true, arp: true }
        this.fade(this.broadcast, 0.9, 0.2)
        this.fade(this.tension, 0, 1.5)
        break
    }
  }

  lockHit() {
    if (!this.started) return
    this.boom.triggerAttackRelease('C1', '2n', at(this.boom))
    this.crash.triggerAttackRelease('2n', at(this.crash))
  }

  survive(isYou: boolean) {
    if (!this.started) return
    const t = at(this.stab)
    this.stab.triggerAttackRelease(isYou ? ['A3', 'C#4', 'E4', 'A4', 'E5'] : ['C4', 'E4', 'G4', 'C5'], '8n', t, isYou ? 1 : 0.7)
    this.crowdGain.gain.cancelScheduledValues(t)
    this.crowdGain.gain.rampTo(isYou ? 0.6 : 0.4, 0.15)
    this.crowdGain.gain.rampTo(0.15, 1.6, t + 0.4)
  }

  fall(isYou: boolean) {
    if (!this.started) return
    const t = at(this.sweep)
    this.boom.triggerAttackRelease('F#0', '1n', at(this.boom, t), isYou ? 1 : 0.8)
    this.sweep.triggerAttack(520, t)
    this.sweep.frequency.exponentialRampToValueAtTime(45, t + 1.1)
    this.sweep.triggerRelease(t + 1.15)
    // A gasp: low, dark swell.
    this.crowdFilter.frequency.cancelScheduledValues(t)
    this.crowdFilter.frequency.setValueAtTime(420, t)
    this.crowdFilter.frequency.linearRampToValueAtTime(900, t + 1.8)
    this.crowdGain.gain.cancelScheduledValues(t)
    this.crowdGain.gain.rampTo(0.45, 0.1)
    this.crowdGain.gain.rampTo(0.12, 1.4, t + 0.3)
  }

  /** A burst of applause from the stands that swells and thins out over `seconds`. */
  applause(seconds: number, strength = 1) {
    if (!this.started) return
    const t0 = at(this.hands)
    this.handsGain.gain.cancelScheduledValues(t0)
    this.handsGain.gain.setValueAtTime(this.handsGain.gain.value, t0)
    this.handsGain.gain.linearRampToValueAtTime(0.55 * strength, t0 + 0.4)
    this.handsGain.gain.linearRampToValueAtTime(0.0001, t0 + seconds)
    let t = t0
    while (t < t0 + seconds) {
      const k = (t - t0) / seconds
      this.hands.triggerAttackRelease('64n', t, 0.35 + Math.random() * 0.65 * (1 - k * 0.6))
      t += 0.012 + Math.random() * (0.03 + 0.05 * k)
    }
    lastAt.set(this.hands, t)
  }

  drumroll(seconds: number) {
    if (!this.started) return
    const t = at(this.snare)
    const n = Math.floor(seconds / 0.045)
    for (let i = 0; i < n; i++) this.snare.triggerAttackRelease('64n', t + i * 0.045, 0.25 + 0.75 * (i / n))
    lastAt.set(this.snare, t + n * 0.045)
  }

  finale() {
    if (!this.started) return
    const t = Tone.now()
    this.boom.triggerAttackRelease('A0', '1n', at(this.boom, t))
    this.crash.triggerAttackRelease('1n', at(this.crash, t))
    this.stab.triggerAttackRelease(['A3', 'C4', 'E4', 'A4', 'C5', 'E5'], '2n', at(this.stab, t), 1)
    this.crowdGain.gain.cancelScheduledValues(t)
    this.crowdGain.gain.rampTo(0.75, 0.3)
    this.crowdGain.gain.rampTo(0.45, 4, t + 1)
  }

  /** Countdown / UI ticks. */
  tick(kind: 'hover' | 'pick' | 'count' | 'seal') {
    if (!this.started) return
    const t = at(this.blip)
    if (kind === 'hover') this.blip.triggerAttackRelease('E6', '64n', t, 0.25)
    if (kind === 'pick') this.blip.triggerAttackRelease('A5', '32n', t, 0.9)
    if (kind === 'count') this.blip.triggerAttackRelease('A6', '32n', t, 0.8)
    if (kind === 'seal') this.blip.triggerAttackRelease('E5', '64n', t, 0.4)
  }

  /** Duck the music under a voice line. */
  duck(on: boolean) {
    if (!this.started) return
    this.master.gain.rampTo(this.muted ? 0 : on ? 0.55 : 0.9, on ? 0.15 : 0.6)
  }

  setMuted(m: boolean) {
    this.muted = m
    if (this.started) this.master.gain.rampTo(m ? 0 : 0.9, 0.2)
  }
  get isMuted() {
    return this.muted
  }
}

export const score = new Score()
