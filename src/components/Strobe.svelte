<script lang="ts">
  import { TONE_COLORS, type Tone } from './Gauge.svelte'

  interface Props {
    /** Cents off target, or null when nothing is detected. */
    cents: number | null
    tolerance: number
    tone: Tone
    /** False while showing a held (stale) reading. */
    live: boolean
  }

  let { cents, tolerance, tone, live }: Props = $props()

  /** Bands per second per cent of error, for the slowest ring. */
  const RATE = 0.2
  /** Each ring runs this much faster than the first, so small errors show up on the fast ones. */
  const RINGS = [1, 2, 4]
  const BANDS = 6
  const MAX_CENTS = 30

  let canvas: HTMLCanvasElement
  let width = 0
  let height = 0

  // Read from inside the animation loop without re-running the effect on every reading.
  let target = 0
  let moving = false
  $effect(() => {
    target = cents === null ? 0 : Math.max(-MAX_CENTS, Math.min(MAX_CENTS, cents))
    moving = cents !== null && live
  })

  const color = $derived(TONE_COLORS[tone])
  let drawColor = TONE_COLORS.idle
  let inZone = false
  $effect(() => {
    drawColor = color
    inZone = tone === 'good'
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

    const phases = RINGS.map(() => 0)
    let smooth = 0
    let last = performance.now()
    let raf = 0

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      // Ease toward the reading so a jump in pitch speeds the bands up instead of snapping.
      smooth += (target - smooth) * Math.min(1, dt * 12)
      if (moving) RINGS.forEach((m, i) => (phases[i] += smooth * RATE * m * dt))

      ctx.clearRect(0, 0, width, height)
      const gap = 8
      const ringH = Math.min(56, (height - gap * (RINGS.length - 1)) / RINGS.length)
      const total = ringH * RINGS.length + gap * (RINGS.length - 1)
      const top = (height - total) / 2
      const period = width / BANDS
      const bright = moving ? 1 : 0.35

      RINGS.forEach((_, i) => {
        const y = top + i * (ringH + gap)
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(0, y, width, ringH, 10)
        ctx.clip()
        ctx.fillStyle = 'rgba(255,255,255,0.04)'
        ctx.fillRect(0, y, width, ringH)

        // Positive cents (sharp) drift right, flat drifts left.
        const offset = (((phases[i] % 1) + 1) % 1) * period
        ctx.globalAlpha = (inZone ? 0.95 : 0.7) * bright
        ctx.fillStyle = drawColor
        if (inZone && moving) {
          ctx.shadowColor = drawColor
          ctx.shadowBlur = 18
        }
        for (let x = offset - period; x < width; x += period) {
          ctx.fillRect(x, y, period / 2, ringH)
        }
        ctx.restore()
      })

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
  <canvas bind:this={canvas} class="h-full max-h-56 w-full select-none" aria-label={cents === null ? 'No pitch detected' : Math.abs(cents) <= tolerance ? 'In tune' : cents < 0 ? 'Flat' : 'Sharp'}></canvas>
</div>
<p class="pointer-events-none absolute inset-x-1 bottom-0 flex justify-between text-xs font-medium text-zinc-500" aria-hidden="true">
  <span>♭ flat</span>
  <span>sharp ♯</span>
</p>
