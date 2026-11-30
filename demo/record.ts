/**
 * Records the portfolio walkthrough of the Body Alignment Clinic site.
 *
 *   npm run demo:record                     (from the repo root)
 *   npm run demo:record -- --only=loop      (desktop | loop | mobile, comma separated)
 *
 * What one run does:
 *   1. makes sure the site's optimised images exist,
 *   2. starts a private copy of the dev server on its own port,
 *   3. records three takes in headless Chromium with Playwright's recordVideo,
 *   4. hands the raw recordings to ffmpeg (see postprocess.ts),
 *   5. writes the finished files to demo/output/ and stills to demo/output/frames/.
 *
 * The site has no login and no database, so there is nothing to seed: the
 * only made-up data is the patient who fills in the request form, in
 * fixtures/demo-data.json.
 *
 * The website's own code is not changed. The one thing the recording does
 * differently from a visitor's browser is the form: VITE_FORM_ENDPOINT is
 * pointed at an address that Playwright answers itself, so the form ends on
 * "Message sent" and nothing is sent anywhere.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, BrowserContext, Locator, Page } from 'playwright'
import { createServer } from 'vite'
import type { Intro, Timeline } from './postprocess.ts'
import { assertFfmpeg, duration, extractFrames, FPS, megabytes, renderLoop, renderWalkthrough } from './postprocess.ts'

declare global {
  interface Window {
    __demoKind?: 'arrow' | 'touch'
    __intro: { duration: number; ready(): Promise<void>; seek(t: number): void }
    __demo: {
      ripple(x?: number, y?: number): void
      scrollTo(top: number, ms: number): Promise<number>
      showAt(x: number, y: number): void
    }
  }
}

const DEMO = import.meta.dirname
const ROOT = resolve(DEMO, '..')
const RAW = join(DEMO, '.raw')
const OUT = join(DEMO, 'output')

/** Answered by Playwright (see `recordTake`), never by a real server. */
const FORM_ENDPOINT = '/__demo/enquiry'

interface DemoData {
  intro: { title: string; pitch: string }
  enquiry: { name: string; phone: string; email: string; appointment: string; reason: string }
}
const data = JSON.parse(readFileSync(join(DEMO, 'fixtures/demo-data.json'), 'utf8')) as DemoData

const DESKTOP = { width: 1920, height: 1080, scale: 1, kind: 'arrow' } as const
/** 390x844 CSS pixels, captured at 2x so the phone cut is sharp enough to show large. */
const PHONE = { width: 390, height: 844, scale: 2, kind: 'touch' } as const
type Shape = typeof DESKTOP | typeof PHONE

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

/* -------------------------------------------------------------------------- */
/*  The stage: one page being recorded, and the human-looking ways to use it   */
/* -------------------------------------------------------------------------- */

class Stage {
  page: Page
  shape: Shape
  /** wall-clock time the recording started */
  t0: number
  timeline: Timeline = { start: 0, end: 0, cuts: [] }
  warnings: string[] = []
  private mouse = { x: 0, y: 0 }

  constructor(page: Page, shape: Shape, t0: number) {
    this.page = page
    this.shape = shape
    this.t0 = t0
  }

  /** seconds since the recording started */
  now(): number {
    return (Date.now() - this.t0) / 1000
  }

  /**
   * A pause for the viewer, not for the app: time to take in what just
   * happened. Readiness is never waited on with a timer; see `settle`.
   */
  async beat(ms: number): Promise<void> {
    await sleep(ms)
  }

  markStart(): void {
    this.timeline.start = this.now()
  }
  markEnd(): void {
    this.timeline.end = this.now()
  }

  /**
   * Wait until the page is ready to be looked at: no colour flood or
   * cross-fade still running, every image on screen decoded, fonts loaded.
   */
  async settle(): Promise<void> {
    await this.page.waitForFunction(() => {
      if (document.documentElement.classList.contains('vt-flood')) return false
      const transitioning = document
        .getAnimations()
        .some((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'))
      if (transitioning) return false
      if (document.fonts.status !== 'loaded') return false
      return [...document.images].every((img) => {
        const r = img.getBoundingClientRect()
        const onScreen = r.width > 0 && r.bottom > 0 && r.top < window.innerHeight
        return !onScreen || (img.complete && img.naturalWidth > 0)
      })
    })
  }

  /** Load a page and wait for it to be completely drawn. */
  async open(path: string): Promise<void> {
    await this.page.goto(path, { waitUntil: 'networkidle' })
    await this.page.locator('.hero h1').waitFor()
    await this.settle()
  }

  /** Put the pointer somewhere without showing the journey (used before the take starts). */
  async park(x: number, y: number): Promise<void> {
    await this.page.mouse.move(x, y)
    this.mouse = { x, y }
  }

  /** Move the pointer along a slight arc, easing in and out, like a hand would. */
  async glide(x: number, y: number, ms?: number): Promise<void> {
    const from = { ...this.mouse }
    const distance = Math.hypot(x - from.x, y - from.y)
    if (distance < 2) return
    const time = ms ?? Math.min(1000, Math.max(380, 300 + distance * 0.5))
    // bow the path a little, perpendicular to the direction of travel
    const bow = Math.min(40, distance * 0.08)
    const nx = -(y - from.y) / distance
    const ny = (x - from.x) / distance
    const began = Date.now()
    for (;;) {
      const t = Math.min(1, (Date.now() - began) / time)
      const e = ease(t)
      const arc = Math.sin(Math.PI * e) * bow
      await this.page.mouse.move(from.x + (x - from.x) * e + nx * arc, from.y + (y - from.y) * e + ny * arc)
      if (t >= 1) break
      await sleep(8)
    }
    this.mouse = { x, y }
  }

  /** Ease the page to a scroll position. */
  async scrollTo(top: number, ms: number): Promise<void> {
    await this.page.evaluate(([y, t]) => window.__demo.scrollTo(y!, t!), [top, ms])
  }

  /** Scroll so an element sits `offset` pixels below the top of the window. */
  async scrollToEl(target: Locator, offset: number, ms: number): Promise<void> {
    await target.waitFor({ state: 'attached' })
    const top = await target.evaluate((el, gap) => el.getBoundingClientRect().top + window.scrollY - gap, offset)
    await this.scrollTo(top, ms)
    await this.settle()
  }

  /** Where to aim on an element, scrolling it into the comfortable part of the window first if needed. */
  private async aim(target: Locator, fx: number, fy: number): Promise<{ x: number; y: number }> {
    await target.waitFor({ state: 'visible' })
    const viewport = this.page.viewportSize()!
    let box = (await target.boundingBox())!
    const navClearance = this.shape.kind === 'touch' ? 80 : 100
    // the nav bar and its menu stay put when the page scrolls, so scrolling can't bring them closer
    const pinned = await target.evaluate((el) => {
      for (let node: Element | null = el; node; node = node.parentElement) {
        const position = getComputedStyle(node).position
        if (position === 'fixed' || position === 'sticky') return true
      }
      return false
    })
    if (!pinned && (box.y < navClearance || box.y + box.height > viewport.height - 30)) {
      const current = await this.page.evaluate(() => window.scrollY)
      await this.scrollTo(current + box.y + box.height / 2 - viewport.height * 0.5, 900)
      await this.settle()
      box = (await target.boundingBox())!
    }
    return { x: box.x + box.width * fx, y: box.y + box.height * fy }
  }

  /** Glide to an element and press it (on the phone: tap it). `at` picks the spot, as fractions of its width and height. */
  async click(target: Locator, at: [number, number] = [0.5, 0.5]): Promise<void> {
    const point = await this.aim(target, at[0], at[1])
    if (this.shape.kind === 'touch') {
      // A real touch tap, so nothing is left hovered the way a mouse would leave it.
      // The dot arrives a moment before it presses, so the eye gets there first.
      await this.page.evaluate(([x, y]) => window.__demo.showAt(x!, y!), [point.x, point.y])
      await this.beat(260)
      await this.page.touchscreen.tap(point.x, point.y)
      return
    }
    await this.glide(point.x, point.y)
    await this.beat(160) // long enough for the hover state to show
    await this.page.mouse.down()
    await sleep(90)
    await this.page.mouse.up()
  }

  /** Glide to an element without pressing it. */
  async hover(target: Locator, at: [number, number] = [0.5, 0.5]): Promise<void> {
    const point = await this.aim(target, at[0], at[1])
    await this.glide(point.x, point.y)
  }

  /** Click something that changes page, then wait for the new page and its transition to finish. */
  async clickThrough(target: Locator, path: string, at?: [number, number]): Promise<void> {
    await this.click(target, at)
    await this.page.waitForURL((url) => url.pathname === path)
    await this.page.locator('.hero h1').waitFor()
    await this.settle()
  }

  /** Click into a field and type at a human pace. */
  async type(target: Locator, text: string, delay = 55): Promise<void> {
    await this.click(target, [0.3, 0.5])
    await this.beat(180)
    await target.pressSequentially(text, { delay })
    await this.beat(260)
  }

  /**
   * Choose from a native <select>. Its drop-down list is drawn by the
   * operating system and never appears in headless video, so the pointer goes
   * to the field, shows a press, and the value changes in place.
   */
  async choose(target: Locator, label: string): Promise<void> {
    const point = await this.aim(target, 0.3, 0.5)
    await this.glide(point.x, point.y)
    await this.beat(160)
    await this.page.evaluate(([x, y]) => window.__demo.ripple(x, y), [point.x, point.y])
    await target.focus()
    await this.beat(380)
    await target.selectOption({ label })
    await this.beat(420)
  }

  /**
   * Wait on something outside our control (a third-party frame) and cut the
   * waiting out of the video, keeping `keep` seconds of it so the arrival
   * still reads as a load and not a jump.
   */
  async waitAndCut(wait: () => Promise<unknown>, keep = 0.5): Promise<boolean> {
    const from = this.now() + keep
    let arrived = true
    try {
      await wait()
    } catch {
      arrived = false
    }
    const to = this.now()
    if (to > from) this.timeline.cuts.push({ from, to })
    return arrived
  }
}

/* -------------------------------------------------------------------------- */
/*  The flows                                                                  */
/* -------------------------------------------------------------------------- */

const navLink = (page: Page, label: string) => page.locator('header.nav nav.links').getByRole('link', { name: label, exact: true })
const sheetLink = (page: Page, label: string) => page.locator('#nav-sheet').getByRole('link', { name: label, exact: true })

async function flipTheme(s: Stage, toggle: Locator, to: 'light' | 'dark'): Promise<void> {
  const flipped = () =>
    s.page
      .waitForFunction((theme) => document.documentElement.dataset.theme === theme, to, { timeout: 3000 })
      .then(
        () => true,
        () => false,
      )
  await s.click(toggle)
  if (!(await flipped())) {
    // Rarely the press doesn't register. Keep a picture of why, and press again.
    await s.page.screenshot({ path: join(RAW, 'theme-switch-missed.png') })
    s.warnings.push(`The theme switch needed a second press (see ${join(RAW, 'theme-switch-missed.png')}).`)
    await s.click(toggle)
    if (!(await flipped())) throw new Error(`The theme did not change to ${to} after two presses.`)
  }
  await s.settle()
}

/**
 * Wait, for a few seconds at most, for the photos in the part of the diary that
 * is on screen. Never fails: the photos further down are lazy and only load
 * once they are scrolled to, so there is no fixed number to wait for.
 */
async function diaryPhotos(page: Page): Promise<void> {
  const frame = await (await page.locator('.acuity iframe').elementHandle())?.contentFrame()
  await frame
    ?.waitForFunction(
      () => {
        const photos = [...document.images].filter((img) => {
          const r = img.getBoundingClientRect()
          return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight
        })
        return photos.length > 0 && photos.every((img) => img.complete && img.naturalWidth > 0)
      },
      null,
      { timeout: 4000 },
    )
    .catch(() => {})
}

/** Show the live Acuity diary once it has loaded. Returns false (and says so) if Acuity doesn't answer. */
async function showDiary(s: Stage, hold: number): Promise<boolean> {
  const { page } = s
  const iframe = page.locator('.acuity iframe')
  const loaded = await s.waitAndCut(async () => {
    // its heading is up…
    await page.frameLocator('.acuity iframe').getByText('Select Appointment').first().waitFor({ timeout: 25_000 })
    await diaryPhotos(page)
    // …and Acuity's script has finished resizing the frame to fit.
    await iframe.evaluate(
      (el) =>
        new Promise<void>((done) => {
          let last = el.getBoundingClientRect().height
          let still = 0
          const tick = () => {
            const now = el.getBoundingClientRect().height
            still = now === last ? still + 1 : 0
            last = now
            // about a second and a half without a change: Acuity resizes the frame more than once
            if (still >= 90) done()
            else requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        }),
    )
  })
  if (!loaded) {
    s.warnings.push('The Acuity diary did not load within 25s, so the diary step shows an empty frame. Run again.')
    return false
  }
  // move the pointer into the margin so it isn't parked on top of the diary
  if (s.shape.kind === 'arrow') await s.glide(250, 600)
  else await s.beat(900)
  await s.scrollToEl(page.locator('.acuity'), s.shape.kind === 'touch' ? 82 : 104, 1300)
  // photos that only started loading when they scrolled into view
  await s.waitAndCut(() => diaryPhotos(page), 0.1)
  await s.beat(hold)
  return true
}

/** Desktop walkthrough: the four brands, dark mode, then a booking and a request. */
async function desktopFlow(s: Stage): Promise<void> {
  const { page } = s

  // 1. Home, fully loaded.
  await s.open('/')
  await s.park(1240, 236)
  await s.beat(900)
  s.markStart()
  await s.beat(1500)
  await s.scrollToEl(page.locator('#services-h'), 130, 1500)
  await s.beat(1300)

  // 2. Pilates: the first colour flood, from the tile that was clicked.
  await s.clickThrough(page.locator('.tiles a.tile[href="/the-pilates-clinic"]'), '/the-pilates-clinic', [0.5, 0.4])
  await s.beat(1500)
  await s.scrollToEl(page.locator('#about-h'), 190, 1300)
  await s.beat(1200)

  // 3. Hyper 8: red, the eight movement tiles acting out their words, the plans.
  await s.clickThrough(navLink(page, 'Hyper 8'), '/hyper-8')
  await s.beat(1400)
  await s.scrollToEl(page.locator('#moves-h'), 200, 1300)
  await s.beat(2300)
  const moves = page.locator('.moves li')
  await s.hover(moves.first(), [0.3, 0.6])
  const lastMove = (await moves.last().boundingBox())!
  await s.glide(lastMove.x + lastMove.width * 0.6, lastMove.y + lastMove.height * 0.6, 1700)
  await s.beat(700)
  await s.scrollToEl(page.locator('#plans'), 104, 1300)
  await s.beat(1700)

  // 4. Academy: yellow.
  await s.clickThrough(navLink(page, 'Body Alignment Academy'), '/body-alignment-academy')
  await s.beat(1400)
  await s.scrollToEl(page.locator('#courses'), 104, 1400)
  await s.beat(1200)

  // 5. The theme switch: light floods out from it, and dark floods back.
  const toggle = page.locator('header.nav .bar-theme')
  await flipTheme(s, toggle, 'light')
  await s.beat(1100)
  await s.scrollToEl(page.locator('#incl-h'), 240, 1300)
  await s.beat(1000)
  await flipTheme(s, toggle, 'dark')
  await s.beat(900)

  // 6. Back to clinic blue, and on to booking.
  await s.clickThrough(navLink(page, 'Body Alignment Clinic'), '/body-alignment-clinic')
  await s.beat(1300)
  await s.clickThrough(page.locator('.hero .ctas a[href="/book-appointment"]'), '/book-appointment')
  await s.beat(900)
  await s.scrollToEl(page.locator('#clinic-h'), 124, 1100)
  await s.beat(1200)

  // 7. Sam's page, with the clinic's live diary.
  await s.clickThrough(page.locator('.cards a.card[href="/book-with-sam"]'), '/book-with-sam', [0.5, 0.45])
  await showDiary(s, 2200)

  // 8. The emergency and home visit request form.
  await s.clickThrough(page.locator('header.nav a.cta'), '/book-appointment')
  await s.beat(800)
  await s.click(page.locator('.hero .ctas a', { hasText: 'Emergency & home visits' }))
  await page.waitForURL((url) => url.hash === '#emergency')
  await waitForScrollToStop(page, '#emergency')
  await s.settle()
  await s.beat(900)

  const form = page.locator('#emergency form')
  const who = data.enquiry
  await s.type(form.locator('[name="name"]'), who.name)
  await s.type(form.locator('[name="phone"]'), who.phone)
  await s.type(form.locator('[name="email"]'), who.email, 45)
  await s.choose(form.locator('[name="appointment"]'), who.appointment)
  await s.type(form.locator('[name="reason"]'), who.reason, 30)

  // 9. Send.
  await s.click(form.locator('button[type="submit"]'))
  const sent = page.locator('#emergency .result')
  await sent.locator('h3', { hasText: 'Message sent' }).waitFor()
  await s.beat(500)
  // the form has been replaced by the confirmation; rest the pointer beside it
  const card = (await sent.boundingBox())!
  await s.glide(card.x + card.width * 0.72, card.y + card.height * 0.5)
  await s.beat(2400)
  s.markEnd()
  await s.beat(900)
}

/** The grid loop: only the colour floods. Ends on the exact frame it started on. */
async function loopFlow(s: Stage): Promise<void> {
  const { page } = s
  const rest = { x: 1240, y: 236 } // empty blue above the hero photo: nothing to hover

  await s.open('/')
  await s.park(rest.x, rest.y)
  await s.beat(900)
  s.markStart()
  await s.beat(600)

  await s.clickThrough(navLink(page, 'The Pilates Clinic'), '/the-pilates-clinic')
  await s.beat(1500)
  await s.clickThrough(navLink(page, 'Hyper 8'), '/hyper-8')
  await s.beat(1500)
  await s.clickThrough(navLink(page, 'Body Alignment Academy'), '/body-alignment-academy')
  await s.beat(1500)
  await s.clickThrough(page.locator('header.nav a.home'), '/')
  await s.beat(900)

  await s.glide(rest.x, rest.y, 800)
  await s.beat(700)
  s.markEnd()
  await s.beat(900)
}

/** Phone walkthrough: the menu, a flood, booking. */
async function phoneFlow(s: Stage): Promise<void> {
  const { page } = s
  const burger = page.locator('header.nav button.burger')
  const sheetOpen = page.locator('#nav-sheet.open')

  // 1. Home.
  await s.open('/')
  await s.beat(900)
  s.markStart()
  await s.beat(1500)
  await s.scrollToEl(page.locator('#services-h'), 96, 1500)
  await s.beat(1400)

  // 2. Menu, then Pilates: the flood starts under the thumb.
  await s.click(burger)
  await sheetOpen.waitFor()
  await s.beat(1000)
  await s.clickThrough(sheetLink(page, 'The Pilates Clinic'), '/the-pilates-clinic', [0.3, 0.5])
  await s.beat(1500)
  await s.scrollToEl(page.locator('#about-h'), 130, 1400)
  await s.beat(1200)

  // 3. Booking, from the menu.
  await s.click(burger)
  await sheetOpen.waitFor()
  await s.beat(1100)
  await s.clickThrough(page.locator('#nav-sheet .sheet-actions a[href="/book-appointment"]'), '/book-appointment')
  await s.beat(1400)
  await s.scrollToEl(page.locator('#clinic-h'), 96, 1300)
  await s.beat(1400)

  // 4. Sam's diary.
  await s.clickThrough(page.locator('.cards a.card[href="/book-with-sam"]'), '/book-with-sam', [0.6, 0.5])
  await showDiary(s, 2400)
  s.markEnd()
  await s.beat(900)
}

/** The site scrolls to #anchors itself, smoothly. Wait for that to arrive and stop. */
async function waitForScrollToStop(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel)
    return !!el && el.getBoundingClientRect().top < window.innerHeight * 0.4
  }, selector)
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let last = window.scrollY
        let still = 0
        const tick = () => {
          still = window.scrollY === last ? still + 1 : 0
          last = window.scrollY
          if (still >= 10) done()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
}

/* -------------------------------------------------------------------------- */
/*  Recording                                                                  */
/* -------------------------------------------------------------------------- */

interface Take {
  name: string
  raw: string
  timeline: Timeline
  warnings: string[]
}

async function recordTake(
  browser: Browser,
  baseURL: string,
  name: string,
  shape: Shape,
  flow: (s: Stage) => Promise<void>,
): Promise<Take> {
  process.stdout.write(`  recording ${name} … `)
  const dir = join(RAW, name)
  rmSync(dir, { recursive: true, force: true })

  const context: BrowserContext = await browser.newContext({
    baseURL,
    viewport: { width: shape.width, height: shape.height },
    deviceScaleFactor: shape.scale,
    isMobile: shape.kind === 'touch',
    hasTouch: shape.kind === 'touch',
    // the whole demo is in the site's dark theme (the site follows the device setting)
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    recordVideo: { dir, size: { width: shape.width * shape.scale, height: shape.height * shape.scale }, fps: 30 },
  })
  await context.addInitScript(`window.__demoKind = ${JSON.stringify(shape.kind)}`)
  // Dark mode as a saved choice, the way a visitor who picked it would have it.
  // Following the device setting alone isn't enough: while video is recording,
  // Chromium's emulated colour scheme can drop back to light on a navigation,
  // and the site (correctly) follows it. A saved choice takes precedence.
  // The theme switch in the desktop take still saves over this as it is used.
  await context.addInitScript(`try { if (!localStorage.getItem('bac-theme')) localStorage.setItem('bac-theme', 'dark') } catch {}`)
  await context.addInitScript({ path: join(DEMO, 'overlay.js') })
  // The form's "server": pauses long enough for "Sending…" to be seen, then says yes.
  await context.route(`**${FORM_ENDPOINT}`, async (route) => {
    await sleep(900)
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
  })

  const page = await context.newPage()
  // the video starts with the page, so the trim times are measured from here
  const recordingStarted = Date.now()
  page.setDefaultTimeout(20_000)
  // Off camera (the take is trimmed to start later): load every page the take
  // visits, in this context, at this size, so its photos are already cached.
  // Otherwise a photo can still be loading as a page floods in, which on the
  // dark theme shows as a black box.
  await cacheImages(page)
  const stage = new Stage(page, shape, recordingStarted)

  try {
    await flow(stage)
  } finally {
    await context.close()
  }

  const raw = join(RAW, `${name}.webm`)
  rmSync(raw, { force: true })
  renameSync(await page.video()!.path(), raw)
  rmSync(dir, { recursive: true, force: true })
  console.log(`${duration(raw).toFixed(1)}s raw`)
  return { name, raw, timeline: stage.timeline, warnings: stage.warnings }
}

/** Load every page the takes visit once, off camera, so the dev server has everything compiled. */
/** Every page the takes visit. */
const PAGES = ['/', '/the-pilates-clinic', '/hyper-8', '/body-alignment-academy', '/body-alignment-clinic', '/book-appointment', '/book-with-sam']

/**
 * Visit every page and scroll it top to bottom, so all of its images (the
 * lazy ones too, at the sizes this viewport picks) are in the context's cache.
 */
async function cacheImages(page: Page): Promise<void> {
  for (const path of PAGES) {
    await page.goto(path, { waitUntil: 'networkidle' })
    await page.locator('.hero h1').waitFor()
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight * 0.8) {
        window.scrollTo({ top: y, behavior: 'instant' })
        await new Promise((done) => setTimeout(done, 60))
      }
    })
    await page.waitForLoadState('networkidle')
    // bounded: an image that is never shown (display: none) never loads
    await page
      .waitForFunction(() => [...document.images].every((img) => img.complete || img.getClientRects().length === 0), null, {
        timeout: 8000,
      })
      .catch(() => {})
  }
  await page.goto('about:blank')
}

async function warmUp(browser: Browser, baseURL: string): Promise<void> {
  const context = await browser.newContext({ baseURL, viewport: { width: DESKTOP.width, height: DESKTOP.height } })
  const page = await context.newPage()
  for (const path of PAGES) {
    await page.goto(path, { waitUntil: 'networkidle' })
    await page.locator('.hero h1').waitFor()
  }
  await context.close()
}

/** A file from content/images as a data URI. */
function logo(name: string): string {
  const bytes = readFileSync(join(ROOT, 'content/images', name))
  const type = bytes[0] === 0x89 ? 'image/png' : bytes.subarray(0, 4).toString() === 'RIFF' ? 'image/webp' : 'image/jpeg'
  return `data:${type};base64,${bytes.toString('base64')}`
}

/**
 * Render the intro (intro.html) frame by frame at the video's exact size.
 * Its animations are paused and moved to each frame's time, so the motion is
 * perfectly smooth whatever the machine is doing. Returns the frame pattern
 * for ffmpeg and how many frames there are.
 */
async function renderIntro(browser: Browser, shape: Shape, dir: string): Promise<Intro> {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const font = (pkg: string, name: string) =>
    readFileSync(join(ROOT, 'node_modules/@fontsource-variable', pkg, 'files', name)).toString('base64')
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const html = readFileSync(join(DEMO, 'intro.html'), 'utf8')
    .replace('{{SORA}}', font('sora', 'sora-latin-wght-normal.woff2'))
    .replace('{{MANROPE}}', font('manrope', 'manrope-latin-wght-normal.woff2'))
    .replaceAll('{{LOGO_CLINIC}}', logo('logo-clinic.png'))
    .replaceAll('{{LOGO_PILATES}}', logo('banner-pilates.webp'))
    .replaceAll('{{LOGO_HYPER8}}', logo('logo-hyper8.jpg'))
    .replaceAll('{{LOGO_ACADEMY}}', logo('logo-academy.jpg'))
    .replace('{{TITLE}}', escape(data.intro.title))
    .replace('{{PITCH}}', escape(data.intro.pitch))

  const context = await browser.newContext({
    viewport: { width: shape.width, height: shape.height },
    deviceScaleFactor: shape.scale,
    colorScheme: 'dark',
  })
  const page = await context.newPage()
  await page.setContent(html, { waitUntil: 'load' })
  const length = await page.evaluate(async () => {
    await window.__intro.ready()
    return window.__intro.duration
  })
  const frames = Math.round(length * FPS)
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.__intro.seek(t), i / FPS)
    await page.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.png`), animations: 'allow' })
  }
  await context.close()
  return { pattern: join(dir, '%04d.png'), frames }
}

/* -------------------------------------------------------------------------- */
/*  One command                                                                */
/* -------------------------------------------------------------------------- */

/** The site's images are generated, not committed. Build them if this is a fresh checkout. */
function ensureImages(): void {
  const dir = join(ROOT, 'public/img')
  if (existsSync(dir) && readdirSync(dir).length > 0) return
  console.log('• optimised images are missing; building them (a few minutes, first time only)')
  const result = spawnSync(process.execPath, ['scripts/optimize-images.mjs'], { cwd: ROOT, stdio: 'inherit' })
  if (result.status !== 0) throw new Error('scripts/optimize-images.mjs failed')
}

async function main(): Promise<void> {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length).split(',')
  const wanted = (name: string) => !only || only.includes(name)

  assertFfmpeg()
  ensureImages()
  mkdirSync(RAW, { recursive: true })
  mkdirSync(OUT, { recursive: true })

  console.log('• starting the site')
  process.env.VITE_FORM_ENDPOINT = FORM_ENDPOINT
  const server = await createServer({
    root: ROOT,
    configFile: join(ROOT, 'vite.config.ts'),
    logLevel: 'error',
    clearScreen: false,
    // its own port, so it never collides with a dev server that is already open
    server: { host: '127.0.0.1', port: 5310, strictPort: false, hmr: false, watch: { ignored: ['**/demo/**'] } },
  })
  await server.listen()
  const baseURL = server.resolvedUrls!.local[0]!.replace(/\/$/, '')

  const browser = await chromium.launch()
  // Playwright's video is captured in CSS pixels whatever deviceScaleFactor says,
  // which would make the phone cut 390 pixels wide. A browser whose whole screen
  // is scaled captures at true 2x instead.
  const phoneBrowser = wanted('mobile')
    ? await chromium.launch({ args: [`--force-device-scale-factor=${PHONE.scale}`] })
    : undefined
  const takes: Take[] = []
  const intros: Partial<Record<Shape['kind'], Intro>> = {}
  try {
    console.log(`• warming up ${baseURL}`)
    await warmUp(browser, baseURL)

    console.log('• recording')
    if (wanted('desktop')) takes.push(await recordTake(browser, baseURL, 'desktop', DESKTOP, desktopFlow))
    if (wanted('loop')) takes.push(await recordTake(browser, baseURL, 'loop', DESKTOP, loopFlow))
    if (phoneBrowser) takes.push(await recordTake(phoneBrowser, baseURL, 'mobile', PHONE, phoneFlow))

    if (wanted('desktop') || wanted('mobile')) console.log('• rendering the intro')
    if (wanted('desktop')) intros.arrow = await renderIntro(browser, DESKTOP, join(RAW, 'intro-desktop'))
    if (wanted('mobile')) intros.touch = await renderIntro(browser, PHONE, join(RAW, 'intro-mobile'))
  } finally {
    await browser.close()
    await phoneBrowser?.close()
    await server.close()
  }

  console.log('• post-processing with ffmpeg')
  const results: { file: string; frames: string; stills: number }[] = []
  for (const take of takes) {
    const output = join(OUT, { desktop: 'bac-walkthrough-desktop.mp4', loop: 'bac-loop.mp4', mobile: 'bac-walkthrough-mobile.mp4' }[take.name]!)
    if (take.name === 'desktop') {
      renderWalkthrough({ input: take.raw, output, timeline: take.timeline, width: 1920, height: 1080, intro: intros.arrow })
    } else if (take.name === 'mobile') {
      renderWalkthrough({
        input: take.raw,
        output,
        timeline: take.timeline,
        width: PHONE.width * PHONE.scale,
        height: PHONE.height * PHONE.scale,
        intro: intros.touch,
      })
    } else {
      renderLoop({ input: take.raw, output, timeline: take.timeline, width: 1280, height: 720 })
    }
    const frames = join(OUT, 'frames', take.name)
    const stills = extractFrames(output, frames, take.name === 'loop' ? 1 : 3, take.name === 'mobile' ? 390 : 960)
    results.push({ file: output, frames, stills })
  }

  console.log('\nDone.\n')
  for (const r of results) {
    console.log(`  ${r.file}`)
    console.log(`    ${duration(r.file).toFixed(1)}s · ${megabytes(r.file)} MB · ${r.stills} review stills in ${r.frames}`)
  }
  const warnings = takes.flatMap((t) => t.warnings.map((w) => `${t.name}: ${w}`))
  if (warnings.length) {
    console.log('\nCheck these:')
    for (const w of warnings) console.log(`  ! ${w}`)
    process.exitCode = 2
  }
}

await main()
