<script setup lang="ts">
import { useHead } from '@unhead/vue'
import BacImage from '@/components/BacImage.vue'
import { srcset, type ImageName } from '@/lib/images'

/**
 * The flooded band at the top of every page: brand colour edge to edge,
 * black type, calls to action, and (on the main pages) a photo. The nav bar
 * is see-through at the top of the page and sits over this band, so the band
 * is padded by the bar's height.
 * Buttons go in the default slot.
 *
 * One component, three layouts:
 * - Phones held upright (up to 700px): the band is exactly one screen tall. Words and
 *   buttons sit at the top and the photo fills whatever is left, edge to edge,
 *   so the first thing anyone sees is a complete picture with nothing cut off
 *   mid-sentence. The nav's floating Menu button lands on the photo, never on
 *   the buttons.
 * - Tablets (701-1023px) and desktops: words and photo side by side. The
 *   headline is sized by the screen's height as well as its width, so the
 *   buttons are on screen on a short laptop, and the photo never runs taller
 *   than the window.
 * - Pages without a photo: a shorter band.
 */
const props = withDefaults(
  defineProps<{
    eyebrow: string
    title: string
    lead?: string
    image?: ImageName
    imageAlt?: string
    /** landscape photo with all four corners rounded, instead of the tall one that sits on the fold */
    wide?: boolean
    /**
     * object-position for the photo: the point to keep in view when it is
     * cropped (on phones it can become a short, wide strip). Aim at faces.
     */
    focus?: string
  }>(),
  { lead: undefined, image: undefined, imageAlt: undefined, focus: '50% 25%' },
)

const sizes = '(max-width: 700px) 100vw, (max-width: 1600px) 42vw, 680px'

// Start fetching the hero photo before the stylesheet and script are parsed.
if (props.image) {
  useHead({
    link: [
      {
        rel: 'preload',
        as: 'image',
        type: 'image/avif',
        imagesrcset: srcset(props.image, 'avif'),
        imagesizes: sizes,
        fetchpriority: 'high',
      },
    ],
  })
}
</script>

<template>
  <header class="hero on-brand" :class="image ? { 'has-photo': true, wide } : { plain: true }">
    <div class="wrap">
      <div class="txt">
        <!-- eyebrow hidden while trying the hero without it; restore this line to bring it back -->
        <!-- <p class="eyebrow">{{ eyebrow }}</p> -->
        <h1>{{ title }}</h1>
        <p v-if="lead" class="lead">{{ lead }}</p>
        <div v-if="$slots.default" class="ctas"><slot /></div>
      </div>
      <figure v-if="image">
        <BacImage :name="image" :alt="imageAlt ?? ''" :sizes="sizes" priority :position="focus" />
      </figure>
    </div>
  </header>
</template>

<style scoped>
.hero {
  background: var(--brand);
  color: var(--on-brand);
  overflow: hidden;
  padding-top: calc(var(--nav-h) + env(safe-area-inset-top, 0px));
  /* breathing room above and below the words; shrinks on short screens */
  --pad: clamp(1.75rem, 6svh, 4.5rem);
}
.wrap {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: clamp(2rem, 4vw, 4.5rem);
  align-items: center;
  padding-block: var(--pad) 0;
}
.txt {
  padding-bottom: var(--pad);
}
.eyebrow {
  margin: 0;
  color: var(--on-brand-muted);
}
h1 {
  /* the smaller of width and height wins, so a short laptop screen still
     shows the buttons */
  font-size: clamp(2.6rem, min(5.6vw, 8.2svh), 4.4rem);
  margin-top: 1rem;
}
/* no eyebrow above the headline: drop the gap it used to leave */
.txt > h1:first-child {
  margin-top: 0;
}
.lead {
  font-size: clamp(1.05rem, 0.9rem + 0.3vw, 1.25rem);
  max-width: 34em;
  margin: 1.3rem 0 0;
}
.ctas {
  display: flex;
  flex-wrap: wrap;
  gap: 0.7rem;
  margin-top: 1.7rem;
}
.ctas :deep(.btn) {
  border-color: var(--on-brand);
  color: var(--on-brand);
}
.ctas :deep(.btn.ink) {
  background: var(--on-brand);
  color: #fff;
}
.ctas :deep(.btn.ink:hover) {
  background: #fff;
  color: var(--on-brand);
  border-color: #fff;
}
.ctas :deep(.btn:not(.ink):hover) {
  background: var(--on-brand);
  color: #fff;
}

/* ---------- the photo ---------- */
figure {
  margin: 0;
  align-self: end;
  /* the photo's height is worked out from the column's width (cqi) */
  container-type: inline-size;
}
figure :deep(.pic) {
  position: relative;
  /* 4:5, but never taller than the window under the bar */
  height: min(125cqi, calc(100svh - var(--nav-h) - 3rem));
  min-height: 18rem;
  border-radius: 22px 22px 0 0;
  box-shadow: 0 -20px 60px rgba(0, 0, 0, 0.15);
}
figure :deep(.pic img) {
  position: absolute;
  inset: 0;
}
/* browsers without container units (Safari before 16): plain 4:5 */
@supports not (width: 1cqi) {
  .has-photo:not(.wide) figure :deep(.pic) {
    height: auto;
    aspect-ratio: 4 / 5;
  }
}
/* landscape photo, all four corners rounded, floating in the band */
.wide figure {
  align-self: center;
  padding-bottom: var(--pad);
}
.wide figure :deep(.pic) {
  height: auto;
  min-height: 0;
  aspect-ratio: 4 / 3;
  border-radius: 22px;
}

/* ---------- pages without a photo: a shorter band ---------- */
.plain .wrap {
  grid-template-columns: 1fr;
  padding-block: clamp(1.75rem, 5svh, 3.5rem) 0;
}
.plain .txt {
  padding-bottom: clamp(2.25rem, 6svh, 3.5rem);
  max-width: 56rem;
}
.plain h1 {
  font-size: clamp(2.5rem, min(5.4vw, 9svh), 4.4rem);
}

/* ---------- tablets: still side by side ---------- */
@media (max-width: 1023px) {
  .wrap {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: 1.75rem;
  }
  h1 {
    font-size: clamp(2.2rem, min(6.4vw, 11svh), 4rem);
  }
  .lead {
    font-size: 1.02rem;
  }
  figure :deep(.pic) {
    min-height: 12rem;
  }
}

/* ---------- phones: one full screen ---------- */
@media (max-width: 700px) and (orientation: portrait) {
  .hero {
    --pad: 1.4rem;
  }
  .wrap {
    grid-template-columns: 1fr;
    gap: 1.6rem;
  }
  .eyebrow {
    font-size: 0.7rem;
    letter-spacing: 0.12em;
  }
  h1 {
    font-size: clamp(2rem, 10.2vw, 3.2rem);
    margin-top: 0.75rem;
  }
  .lead {
    font-size: 1rem;
    line-height: 1.55;
    margin-top: 1rem;
  }
  .ctas {
    gap: 0.55rem;
    margin-top: 1.4rem;
  }
  /* buttons share the row and stretch to fill it; a long label takes a row of its own */
  .ctas :deep(.btn) {
    flex: 1 1 auto;
    min-height: 50px;
    padding-inline: 1.1em;
  }

  .has-photo {
    min-height: 100vh;
    min-height: 100svh;
    display: flex;
    flex-direction: column;
  }
  .has-photo .wrap {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0;
    width: 100%;
  }
  .has-photo .txt {
    padding-bottom: 1.6rem;
  }
  /* the photo takes the rest of the screen, edge to edge */
  .has-photo figure,
  .wide figure {
    flex: 1 1 auto;
    display: flex;
    align-self: stretch;
    min-height: 11rem;
    padding-bottom: 0;
    margin-inline: calc(-1 * var(--gl)) calc(-1 * var(--gr));
    container-type: normal;
  }
  .has-photo figure :deep(.pic),
  .wide figure :deep(.pic) {
    flex: 1;
    height: auto;
    min-height: 0;
    aspect-ratio: auto;
    border-radius: 26px 26px 0 0;
  }

  .plain .txt {
    padding-bottom: 2.25rem;
  }
  .plain h1 {
    font-size: clamp(2.3rem, 11vw, 3.4rem);
  }
}
/* short phones (an SE, or toolbars showing): tighten so the buttons stay clear of the Menu button */
@media (max-width: 700px) and (orientation: portrait) and (max-height: 700px) {
  h1 {
    font-size: clamp(1.9rem, 9.4vw, 2.6rem);
  }
  .lead {
    font-size: 0.95rem;
    line-height: 1.5;
  }
  .has-photo .txt {
    padding-bottom: 1.25rem;
  }
}
@media (max-width: 700px) and (orientation: portrait) and (max-height: 600px) {
  .eyebrow {
    font-size: 0.64rem;
    letter-spacing: 0.08em;
  }
  h1 {
    font-size: clamp(1.75rem, 8.8vw, 2.4rem);
  }
  .lead {
    font-size: 0.9rem;
  }
}

/* phones on their side: short and wide, so everything is sized by height */
@media (orientation: landscape) and (max-height: 500px) {
  .hero {
    --pad: 1rem;
  }
  .wrap {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  }
  .eyebrow {
    font-size: 0.66rem;
  }
  h1 {
    font-size: clamp(1.6rem, 8.6svh, 2.6rem);
    margin-top: 0.5rem;
  }
  .lead {
    font-size: 0.9rem;
    line-height: 1.45;
    margin-top: 0.7rem;
  }
  .ctas {
    margin-top: 1rem;
  }
  .ctas :deep(.btn) {
    min-height: 44px;
    padding-block: 0.7em;
  }
  figure :deep(.pic) {
    min-height: 0;
    height: calc(100svh - var(--nav-h) - 1.5rem);
  }
}

/* The page-load moment: headline first, then supporting copy and buttons a
   beat behind, while the photo rises into place. Pure CSS, so it plays with
   or without JavaScript, and the photo never fades (it is the LCP element). */
@media (prefers-reduced-motion: no-preference) {
  .txt > * {
    animation: rise 0.5s var(--ease-out) both;
  }
  .txt > :nth-child(2) {
    animation-delay: 0.05s;
  }
  .txt > :nth-child(3) {
    animation-delay: 0.11s;
  }
  .txt > :nth-child(4) {
    animation-delay: 0.17s;
  }
  figure {
    animation: lift 0.7s var(--ease-out) both;
  }
  @keyframes lift {
    from {
      transform: translateY(36px);
    }
    to {
      transform: none;
    }
  }
}
</style>
