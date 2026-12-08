<script lang="ts">
  import { STROBE_HARMONICS, type StrobeState } from '../lib/strobe'
  import { TONE_COLORS, type Tone } from './Gauge.svelte'

  interface Props {
    /** Phase of the input against the target note, measured in the audio worklet. */
    strobe: StrobeState
    /** Cents off target, or null when nothing is detected (only used for the label). */
    cents: number | null
    tolerance: number
    tone: Tone
    /** False while showing a held (stale) reading. */
    live: boolean
  }

  let { strobe, cents, tolerance, tone, live }: Props = $props()

  /** Bands across each ring. One band is one full cycle of the ring's harmonic. */
  const BANDS = 6
  /** A ring fades out below this level (dBFS) and is fully lit above the second. */
  const FADE_DB = [-72, -48]

  let canvas: HTMLCanvasElement
  let width = 0
  let height = 0

  // Read from inside the animation loop without re-running the effect on every update.
  let drawColor = TONE_COLORS.idle
  let inZone = false
  let moving = false
  $effect(() => {
    drawColor = TONE_COLORS[tone]
    inZone = tone === 'good'
    moving = live
  })

  $effect(() => {
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      width = rect.width
      height = rect.height
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()

    // What is drawn eases toward the measured phase (readings arrive ~90 times a second).
    const shown = STROBE_HARMONICS.map(() => 0)
    const alpha = STROBE_HARMONICS.map(() => 0)
    let epoch = strobe.epoch
    let last = performance.now()
    let raf = 0

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const follow = Math.min(1, dt * 30)
      if (epoch !== strobe.epoch) {
        // A new target note: start over rather than sweeping across to it.
        epoch = strobe.epoch
        shown.fill(0)
        alpha.fill(0)
      }

      ctx.clearRect(0, 0, width, height)
      const gap = 8
      const rings = STROBE_HARMONICS.length
      const ringH = Math.min(56, (height - gap * (rings - 1)) / rings)
      const total = ringH * rings + gap * (rings - 1)
      const top = (height - total) / 2
      const period = width / BANDS

      for (let i = 0; i < rings; i++) {
        shown[i] += (strobe.phase[i] - shown[i]) * follow
        // Fade a ring that has no signal in its harmonic, since its phase is then just noise.
        const db = 20 * Math.log10(Math.max(strobe.amp[i], 1e-6))
        const level = Math.max(0, Math.min(1, (db - FADE_DB[0]) / (FADE_DB[1] - FADE_DB[0])))
        alpha[i] += ((moving ? level : level * 0.35) - alpha[i]) * follow

        const y = top + i * (ringH + gap)
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(0, y, width, ringH, 10)
        ctx.clip()
        ctx.fillStyle = 'rgba(255,255,255,0.04)'
        ctx.fillRect(0, y, width, ringH)

        // Phase rises when the string is sharp, so the pattern moves right; flat moves it left.
        const offset = (((shown[i] % 1) + 1) % 1) * period
        ctx.globalAlpha = (inZone ? 0.95 : 0.7) * alpha[i]
        ctx.fillStyle = drawColor
        if (inZone && moving) {
          ctx.shadowColor = drawColor
          ctx.shadowBlur = 18
        }
        for (let x = offset - period; x < width; x += period) {
          ctx.fillRect(x, y, period / 2, ringH)
        }
        ctx.restore()
      }

      // Fixed centre guide, the line the bands should stand still behind.
      ctx.fillStyle = 'rgba(244,244,245,0.9)'
      ctx.fillRect(width / 2 - 1, top - 8, 2, total + 16)

      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
    }
  })
</script>

<div class="absolute inset-0 flex flex-col justify-center">
  <canvas bind:this={canvas} class="size-full max-h-56 select-none" aria-label={cents === null ? 'No pitch detected' : Math.abs(cents) <= tolerance ? 'In tune' : cents < 0 ? 'Flat' : 'Sharp'}></canvas>
</div>
<p class="pointer-events-none absolute inset-x-1 bottom-0 flex justify-between text-xs font-medium text-zinc-500" aria-hidden="true">
  <span>♭ flat</span>
  <span>sharp ♯</span>
</p>
