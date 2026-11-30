/**
 * ffmpeg post-processing: raw Playwright .webm recordings in, portfolio-ready
 * H.264 .mp4 files out.
 *
 * Every time below is in seconds on the raw recording's own clock.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export interface Timeline {
  /** first moment worth showing: the page is loaded and still */
  start: number
  /** last moment worth showing */
  end: number
  /** dead time inside the take to drop, e.g. waiting on a third-party frame */
  cuts: { from: number; to: number }[]
}

export const FPS = 30
/** the intro hands over to the recording with a short cross-fade (blue into blue) */
const INTRO_FADE = 0.3
const END_FADE = 0.35

/** The rendered intro: a numbered PNG sequence at FPS. */
export interface Intro {
  /** ffmpeg image pattern, e.g. .raw/intro-desktop/%04d.png */
  pattern: string
  frames: number
}

function run(bin: string, args: string[]): string {
  const result = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.error) throw new Error(`Could not run ${bin}: ${result.error.message}`)
  if (result.status !== 0) {
    throw new Error(`${bin} exited with ${result.status}\n${(result.stderr ?? '').split('\n').slice(-25).join('\n')}`)
  }
  return result.stdout
}

export function assertFfmpeg(): void {
  for (const bin of ['ffmpeg', 'ffprobe']) {
    const result = spawnSync(bin, ['-version'], { encoding: 'utf8' })
    if (result.error || result.status !== 0) {
      throw new Error(`${bin} was not found on PATH. Install ffmpeg (https://ffmpeg.org/download.html) and run again.`)
    }
  }
}

export function duration(file: string): number {
  const out = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  return Number.parseFloat(out.trim())
}

/** The stretches of the raw take that survive: start to end, minus the cuts. */
export function keepRanges(t: Timeline): [number, number][] {
  const ranges: [number, number][] = []
  let cursor = t.start
  for (const cut of [...t.cuts].sort((a, b) => a.from - b.from)) {
    if (cut.to <= cursor || cut.from >= t.end) continue
    if (cut.from > cursor) ranges.push([cursor, cut.from])
    cursor = Math.max(cursor, cut.to)
  }
  if (t.end > cursor) ranges.push([cursor, t.end])
  return ranges
}

const sec = (n: number) => n.toFixed(3)

/** Filter chain that trims the raw take to its kept ranges and normalises it. Output label: [body]. */
function bodyFilter(t: Timeline, width: number, height: number): { filter: string; length: number } {
  const ranges = keepRanges(t)
  if (ranges.length === 0) throw new Error('Nothing left to keep after trimming.')
  const parts: string[] = []
  if (ranges.length === 1) {
    const [a, b] = ranges[0]!
    parts.push(`[0:v]trim=start=${sec(a)}:end=${sec(b)},setpts=PTS-STARTPTS[cat]`)
  } else {
    parts.push(`[0:v]split=${ranges.length}${ranges.map((_, i) => `[in${i}]`).join('')}`)
    ranges.forEach(([a, b], i) => parts.push(`[in${i}]trim=start=${sec(a)}:end=${sec(b)},setpts=PTS-STARTPTS[seg${i}]`))
    parts.push(`${ranges.map((_, i) => `[seg${i}]`).join('')}concat=n=${ranges.length}:v=1:a=0[cat]`)
  }
  parts.push(`[cat]fps=${FPS},scale=${width}:${height}:flags=lanczos,setsar=1,format=yuv420p,settb=AVTB[body]`)
  return { filter: parts.join(';'), length: ranges.reduce((sum, [a, b]) => sum + (b - a), 0) }
}

const encode = (crf: number) => [
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf),
  '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', '-an',
]

/**
 * The full walkthrough: dead time trimmed from both ends, cuts removed,
 * an optional intro cross-faded in at the start, a short fade at the end.
 */
export function renderWalkthrough(o: {
  input: string
  output: string
  timeline: Timeline
  width: number
  height: number
  intro?: Intro
}): void {
  const body = bodyFilter(o.timeline, o.width, o.height)
  const inputs = ['-i', o.input]
  let filter = body.filter
  let total = body.length
  let last = 'body'

  if (o.intro) {
    const length = o.intro.frames / FPS
    inputs.push('-framerate', String(FPS), '-i', o.intro.pattern)
    filter += `;[1:v]scale=${o.width}:${o.height}:flags=lanczos,setsar=1,format=yuv420p,fps=${FPS},settb=AVTB[intro]`
    filter += `;[intro][body]xfade=transition=fade:duration=${INTRO_FADE}:offset=${sec(length - INTRO_FADE)}[titled]`
    total += length - INTRO_FADE
    last = 'titled'
  }
  filter += `;[${last}]fade=t=out:st=${sec(total - END_FADE)}:d=${END_FADE}[out]`

  run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[out]', ...encode(18), o.output])
}

/** The short, silent grid loop. No card and no fades: the last frame matches the first. */
export function renderLoop(o: { input: string; output: string; timeline: Timeline; width: number; height: number }): void {
  const body = bodyFilter(o.timeline, o.width, o.height)
  run('ffmpeg', ['-y', '-v', 'error', '-i', o.input, '-filter_complex', body.filter, '-map', '[body]', ...encode(20), o.output])
}

/** One still every `every` seconds, for checking the result by eye. */
export function extractFrames(input: string, dir: string, every: number, width: number): number {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  run('ffmpeg', ['-y', '-v', 'error', '-i', input, '-vf', `fps=1/${every},scale=${width}:-2`, '-q:v', '3', join(dir, 'frame-%03d.jpg')])
  return readdirSync(dir).length
}

export const megabytes = (file: string) => (statSync(file).size / 1024 / 1024).toFixed(1)
