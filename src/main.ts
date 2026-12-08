import { mount } from 'svelte'
import App from './App.svelte'
import './index.css'

const target = document.getElementById('app')!
const app = mount(App, { target })

/**
 * When a home-screen app launches, iOS resizes the viewport and fills in the safe-area insets
 * over the first few frames. Keep the app hidden until the size has held still for a moment
 * (or a short cap passes), so that settling isn't seen as the UI jumping.
 */
function revealWhenSettled(): void {
  const STABLE_FRAMES = 8
  const MAX_WAIT_MS = 800
  const start = performance.now()
  const size = () => `${window.innerWidth}x${window.innerHeight}x${window.visualViewport?.height ?? 0}`
  let last = size()
  let stable = 0
  const check = () => {
    const now = size()
    stable = now === last ? stable + 1 : 0
    last = now
    if (stable >= STABLE_FRAMES || performance.now() - start > MAX_WAIT_MS) target.classList.add('ready')
    else requestAnimationFrame(check)
  }
  requestAnimationFrame(check)
}
revealWhenSettled()

export default app
