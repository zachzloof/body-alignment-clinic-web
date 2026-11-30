/*
 * Injected into every page of the recording with context.addInitScript().
 *
 * Headless video has no mouse pointer, so this draws one: a cursor that
 * follows real mouse events (or, on the phone take, a dot at each real touch),
 * plus a ripple on every press. It also gives the
 * recorder two small helpers (a smooth scroll and a manual ripple).
 *
 * `window.__demoKind` is set to 'arrow' (desktop) or 'touch' (phone) by the
 * recorder before this script runs.
 *
 * Nothing here touches the site's own code or styles.
 */
;(() => {
  // only the page itself, never the embedded booking diary
  if (window.top !== window) return
  if (window.__demo) return

  const kind = window.__demoKind === 'touch' ? 'touch' : 'arrow'

  const css = `
    /* a recording has no use for a scrollbar */
    html { scrollbar-width: none; }

    #demo-overlay {
      position: fixed; inset: 0; z-index: 2147483647;
      pointer-events: none; overflow: hidden;
      /* its own layer in view transitions, so the cursor stays on top of the
         colour flood instead of being painted over by it */
      view-transition-name: demo-overlay;
    }
    ::view-transition-old(demo-overlay) { display: none; }
    ::view-transition-new(demo-overlay) { animation: none; }
    ::view-transition-group(demo-overlay) { animation: none; z-index: 2147483647; }

    #demo-cursor {
      position: absolute; left: 0; top: 0;
      opacity: 0; will-change: transform;
      transition: opacity 0.2s;
    }
    #demo-cursor.on { opacity: 1; }
    #demo-cursor .shape { display: block; transition: transform 0.12s cubic-bezier(0.3, 0.7, 0.3, 1); }

    /* desktop: an arrow whose tip is the hot spot */
    #demo-cursor.arrow .shape {
      width: 30px; height: 30px; transform-origin: 0 0;
      filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.35));
    }
    #demo-cursor.arrow.down .shape { transform: scale(0.86); }

    /* phone: a fingertip-sized dot centred on the hot spot */
    #demo-cursor.touch .shape {
      width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%;
      background: rgba(13, 15, 18, 0.32);
      border: 2px solid rgba(255, 255, 255, 0.9);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
    }
    #demo-cursor.touch.down .shape { transform: scale(0.8); background: rgba(13, 15, 18, 0.5); }

    .demo-ripple {
      position: absolute; left: 0; top: 0;
      width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%;
      border: 3px solid rgba(255, 255, 255, 0.95);
      background: rgba(13, 15, 18, 0.16);
      box-shadow: 0 0 0 1.5px rgba(13, 15, 18, 0.55);
      animation: demo-ripple 0.55s cubic-bezier(0.2, 0.7, 0.3, 1) both;
    }
    @keyframes demo-ripple {
      from { transform: translate(var(--x), var(--y)) scale(0.25); opacity: 1; }
      to { transform: translate(var(--x), var(--y)) scale(1.25); opacity: 0; }
    }
  `

  const arrow = `
    <svg class="shape" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 2.2 3 19.6 7.7 15.4 10.8 22.3 13.9 20.9 10.9 14.2 17.2 14.2Z"
        fill="#0d0f12" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />
    </svg>`

  let layer
  let cursor
  let idle
  let x = -100
  let y = -100

  function place() {
    if (cursor) cursor.style.transform = `translate(${x}px, ${y}px)`
  }

  function ripple(rx = x, ry = y) {
    if (!layer) return
    const r = document.createElement('span')
    r.className = 'demo-ripple'
    r.style.setProperty('--x', `${rx}px`)
    r.style.setProperty('--y', `${ry}px`)
    layer.append(r)
    r.addEventListener('animationend', () => r.remove())
  }

  function install() {
    if (document.getElementById('demo-overlay')) return
    const style = document.createElement('style')
    style.id = 'demo-overlay-style'
    style.textContent = css
    layer = document.createElement('div')
    layer.id = 'demo-overlay'
    layer.setAttribute('aria-hidden', 'true')
    cursor = document.createElement('div')
    cursor.id = 'demo-cursor'
    cursor.className = kind
    cursor.innerHTML = kind === 'arrow' ? arrow : '<span class="shape"></span>'
    layer.append(cursor)
    // on <html>, outside <body>, so the app never sees or re-renders it
    document.documentElement.append(style, layer)
    place()
  }

  if (kind === 'arrow') {
    // desktop: follow the real mouse
    window.addEventListener(
      'mousemove',
      (e) => {
        x = e.clientX
        y = e.clientY
        place()
        cursor?.classList.add('on')
      },
      { capture: true, passive: true },
    )
    window.addEventListener(
      'mousedown',
      (e) => {
        cursor?.classList.add('down')
        ripple(e.clientX, e.clientY)
      },
      { capture: true, passive: true },
    )
    window.addEventListener('mouseup', () => cursor?.classList.remove('down'), { capture: true, passive: true })
  } else {
    // phone: real touch events. The dot is only there while a finger would be:
    // it appears at the tap, presses, and fades.
    window.addEventListener(
      'touchstart',
      (e) => {
        const t = e.touches[0]
        if (!t) return
        showAt(t.clientX, t.clientY)
        cursor?.classList.add('down')
        ripple(x, y)
      },
      { capture: true, passive: true },
    )
    window.addEventListener(
      'touchend',
      () => {
        cursor?.classList.remove('down')
        idle = setTimeout(() => cursor?.classList.remove('on'), 450)
      },
      { capture: true, passive: true },
    )
  }

  /** Show the pointer at a spot without any input happening (the finger arriving, before it taps). */
  function showAt(sx, sy) {
    clearTimeout(idle)
    x = sx
    y = sy
    place()
    cursor?.classList.add('on')
  }

  /** Ease the page to a scroll position; resolves when it has arrived. */
  function scrollTo(top, ms) {
    const max = document.documentElement.scrollHeight - window.innerHeight
    const to = Math.max(0, Math.min(top, max))
    const from = window.scrollY
    if (Math.abs(to - from) < 2) return Promise.resolve(to)
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
    return new Promise((resolve) => {
      const t0 = performance.now()
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms)
        window.scrollTo({ top: from + (to - from) * ease(t), behavior: 'instant' })
        if (t < 1) requestAnimationFrame(step)
        else resolve(to)
      }
      requestAnimationFrame(step)
    })
  }

  window.__demo = { ripple, scrollTo, showAt }

  if (document.documentElement && document.readyState !== 'loading') install()
  else document.addEventListener('DOMContentLoaded', install)
})()
