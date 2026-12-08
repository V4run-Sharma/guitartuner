/**
 * Strobe tuning by phase comparison.
 *
 * A hardware strobe tuner compares the input against a reference at the target pitch; the
 * pattern drifts at the difference frequency and stands still when they match. Here the
 * reference is a software oscillator: the signal is mixed with cos/sin of the reference
 * (I/Q demodulation) and low-passed, which leaves a slowly rotating vector whose angle is
 * the phase of the input relative to the reference. A string that is df Hz sharp rotates it
 * df times a second, so even a fraction of a cent shows up as a visible drift.
 *
 * Each ring tracks one harmonic (the h-th partial against h times the target), and drifts h
 * times faster, so the higher rings resolve smaller errors.
 */

/** Harmonics shown as rings, slowest first. */
export const STROBE_HARMONICS = [1, 2, 4] as const

/** Low-pass cutoff after mixing: wide enough for a few Hz of drift, narrow enough to reject the rest. */
const BASEBAND_HZ = 15

export interface PhaseReading {
  /** Phase of each harmonic relative to the reference, in cycles (-0.5..0.5]. Rises when sharp. */
  phase: number[]
  /** Amplitude of each harmonic (full scale = 1). */
  amp: number[]
}

/** Runs inside the audio worklet, one sample at a time. */
export class PhaseTracker {
  private readonly rate: number
  private readonly coef: number
  private freq = 0
  private ref = 0
  private readonly i1 = new Float64Array(STROBE_HARMONICS.length)
  private readonly i2 = new Float64Array(STROBE_HARMONICS.length)
  private readonly q1 = new Float64Array(STROBE_HARMONICS.length)
  private readonly q2 = new Float64Array(STROBE_HARMONICS.length)

  constructor(sampleRate: number) {
    this.rate = sampleRate
    this.coef = 1 - Math.exp((-2 * Math.PI * BASEBAND_HZ) / sampleRate)
  }

  get active(): boolean {
    return this.freq > 0
  }

  /** Set the reference frequency (0 turns tracking off). Changing it restarts the measurement. */
  setFreq(freq: number): void {
    this.freq = freq > 0 ? freq : 0
    this.ref = 0
    this.i1.fill(0)
    this.i2.fill(0)
    this.q1.fill(0)
    this.q2.fill(0)
  }

  step(x: number): void {
    if (this.freq === 0) return
    this.ref += this.freq / this.rate
    if (this.ref >= 1) this.ref -= 1
    const a = this.coef
    for (let k = 0; k < STROBE_HARMONICS.length; k++) {
      // Fractional part keeps the argument small, so precision holds up over long runs.
      const turn = (this.ref * STROBE_HARMONICS[k]) % 1
      const angle = 2 * Math.PI * turn
      this.i1[k] += a * (x * Math.cos(angle) - this.i1[k])
      this.i2[k] += a * (this.i1[k] - this.i2[k])
      this.q1[k] += a * (x * Math.sin(angle) - this.q1[k])
      this.q2[k] += a * (this.q1[k] - this.q2[k])
    }
  }

  read(): PhaseReading {
    const phase: number[] = []
    const amp: number[] = []
    for (let k = 0; k < STROBE_HARMONICS.length; k++) {
      // x = A cos(w t + p) mixed with cos/sin(w_ref t) leaves (A/2)(cos d, -sin d), d = (w - w_ref) t + p.
      phase.push(Math.atan2(-this.q2[k], this.i2[k]) / (2 * Math.PI))
      amp.push(2 * Math.hypot(this.i2[k], this.q2[k]))
    }
    return { phase, amp }
  }
}

/**
 * Main-thread view of the worklet's phase readings. Not reactive: the strobe canvas reads it
 * every animation frame, which is cheaper than pushing ~90 updates a second through signals.
 */
export class StrobeState {
  /** Unwrapped phase of each ring in cycles; a ring's pattern is offset by this many bands. */
  readonly phase: number[] = STROBE_HARMONICS.map(() => 0)
  readonly amp: number[] = STROBE_HARMONICS.map(() => 0)
  /** Bumped when the target changes, so the display can jump instead of sweeping. */
  epoch = 0
  /** Frequency being compared against (0 when off). */
  freq = 0
  /** Matches the id the worklet echoes back, so stale readings after a change are ignored. */
  id = 0
  private raw: number[] | null = null

  reset(freq: number): void {
    this.freq = freq
    this.id++
    this.epoch++
    this.raw = null
    this.phase.fill(0)
    this.amp.fill(0)
  }

  update(id: number, reading: PhaseReading): void {
    if (id !== this.id) return
    for (let k = 0; k < this.phase.length; k++) {
      const p = reading.phase[k]
      if (this.raw) {
        // Take the shortest way round, so the phase keeps counting past a full cycle.
        let d = p - this.raw[k]
        d -= Math.round(d)
        this.phase[k] += d
      }
      this.amp[k] = reading.amp[k]
    }
    this.raw = reading.phase.slice()
  }
}
