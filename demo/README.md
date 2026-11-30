# Portfolio walkthrough recorder

Records three videos of the site, in its dark theme, in headless Chromium and finishes them with ffmpeg. Nothing in this folder is part of the website: it has its own `package.json`, and the site's build never reads it.

## Run it

From the repo root:

```bash
npm run demo:record
npm run demo:record -- --only=loop     # desktop, loop or mobile, comma separated
```

Needs Node 22.18 or newer and `ffmpeg` on your PATH. The first run installs Playwright into `demo/node_modules` and downloads Chromium. A full run takes about four minutes.

## What comes out

In `demo/output/` (not committed):

| File | What it is |
|---|---|
| `bac-walkthrough-desktop.mp4` | 1920x1080, about 80s, opening with the logo intro |
| `bac-walkthrough-mobile.mp4` | 390x844 phone layout captured at 2x (780x1688), about 28s, opening with the logo intro |
| `bac-loop.mp4` | 1280x720, about 14s, silent, ends on the frame it starts on |
| `frames/<take>/` | a still every few seconds, for checking a run by eye |

## How it works

- `record.ts` starts a private copy of the dev server on its own port, records the three takes, then calls ffmpeg. The flows are the three functions `desktopFlow`, `loopFlow` and `phoneFlow`; edit those to change what the videos show.
- `overlay.js` is injected into the page to draw the cursor (a touch dot on the phone take) and the click ripple. It also hides the scrollbar.
- `intro.html` is the 5 second intro: the four brand logos and a headline on the dark theme, then each logo is tapped and floods the screen with its colour, ending on clinic blue, which cross-fades into the site. It is rendered frame by frame (its animations are paused and stepped), so the motion is smooth whatever the machine is doing. Open it in a browser for a rough live preview.
- `postprocess.ts` trims the start and end, cuts out time spent waiting for the booking diary, cross-fades the intro in and encodes H.264.
- The intro wording, and the made-up patient who fills in the request form, are in `fixtures/demo-data.json`.

## Things to know

- **Dark mode is a saved choice.** Each take starts with `bac-theme=dark` in local storage, as if the visitor had picked it. Emulating a dark device setting alone is not enough: while video is recording, Chromium can drop the emulated colour scheme back to light on a navigation, and the site follows it. The desktop take still shows the switch: it floods to light on the Academy page and back to dark.
- **Every take warms its own cache first.** Before filming, each take visits every page and scrolls it, so no photo is still loading when a page floods in (on the dark theme a loading photo shows as a black box). That footage is trimmed off.
- **No seed step.** The site has no login or database; its content is in `src/content/`.
- **The form does not send anything.** The recording sets `VITE_FORM_ENDPOINT` to an address Playwright answers itself, so the form ends on "Message sent". Without that the site falls back to opening the visitor's email app, which can't be filmed.
- **The booking diary is live.** It is the clinic's real Acuity diary, so it shows today's real appointment types and prices, and the take depends on Acuity being reachable. If it doesn't load in 25 seconds the run finishes with a warning. The recording never clicks inside it.
- **Pauses are for the viewer.** `beat()` is the only timer in the flows. Everything that waits for the app waits on a selector, a URL or the page's own state (`settle()`).
