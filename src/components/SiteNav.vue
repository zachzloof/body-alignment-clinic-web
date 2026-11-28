<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { brandOrder, brands } from '@/brands'
import ActionLink from '@/components/ActionLink.vue'
import BacImage from '@/components/BacImage.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { useBrand } from '@/composables/useBrand'
import { contact, mainNav, social } from '@/content/site'
import type { ImageName } from '@/lib/images'

/**
 * The site header, "clear to solid".
 *
 * - A thin dark strip on top (tablet and up) with the address, phone,
 *   Instagram and the light/dark switch. It scrolls away with the page.
 * - The bar itself is sticky. At the top of the page it is see-through, so
 *   the page's brand-colour hero runs up behind it (PageHero pads itself by
 *   --nav-h to make room). Once the page scrolls it turns solid, and a line
 *   in the brand colour along its bottom edge tracks how far down you are.
 * - Below 1280px the links move into a sheet that slides up from the bottom,
 *   opened by a Menu button floating at the bottom of the screen.
 *
 * The change of colour between sub-brands is not done here: that is the
 * page-wide view transition in lib/viewTransition.ts.
 */

const route = useRoute()
const brand = useBrand()

const address = contact.addressLines.join(', ')

// ----- clear or solid -----
const scrolled = ref(false)
const bar = ref<HTMLElement>()

function onScroll() {
  const y = window.scrollY
  scrolled.value = y > 16
  const max = document.documentElement.scrollHeight - window.innerHeight
  // written straight to the element: it changes every frame while scrolling
  bar.value?.style.setProperty('--progress', max > 0 ? Math.min(1, y / max).toFixed(4) : '0')
}

// ----- the phone menu -----
const open = ref(false)
const menuButton = ref<HTMLButtonElement>()

function close(returnFocus = false) {
  if (!open.value) return
  open.value = false
  if (returnFocus) menuButton.value?.focus()
}
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close(true)
}

watch(
  () => route.fullPath,
  () => {
    open.value = false
    // the router scrolls to the top on a new page; catch up before the
    // incoming page is snapshotted for the colour flood
    void nextTick(onScroll)
  },
)

onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="strip">
    <div class="wrap strip-row">
      <a class="addr" :href="contact.mapsUrl" target="_blank" rel="noopener">
        {{ address }}<span class="sr-only"> (opens Google Maps in a new tab)</span>
      </a>
      <a class="push" :href="contact.phoneHref">{{ contact.phone }}</a>
      <a :href="social.instagram" target="_blank" rel="noopener">
        {{ social.instagramHandle }}<span class="sr-only"> on Instagram (opens in a new tab)</span>
      </a>
      <ThemeToggle class="strip-theme" />
    </div>
  </div>

  <header ref="bar" class="nav" :class="scrolled ? 'solid' : 'on-brand'">
    <div class="wrap bar">
      <RouterLink to="/" class="home" :aria-label="`${brand.logoAlt}: home`">
        <!-- All four logos are in the DOM so the swap is instant when the
             colour floods; only the current brand's is visible. -->
        <BacImage
          v-for="key in brandOrder"
          :key="key"
          class="logo"
          :class="{ current: key === brand.key }"
          :name="brands[key].logo as ImageName"
          alt=""
          sizes="140px"
          :priority="key === brand.key"
        />
      </RouterLink>

      <nav class="links" aria-label="Main">
        <ul>
          <li v-for="item in mainNav" :key="item.to">
            <RouterLink :to="item.to" exact-active-class="on">
              <span class="roll">
                <span>{{ item.label }}</span>
                <span aria-hidden="true">{{ item.label }}</span>
              </span>
            </RouterLink>
          </li>
        </ul>
      </nav>

      <ActionLink class="cta" :to="brand.cta.to" :href="brand.cta.href">{{ brand.cta.label }}</ActionLink>
    </div>
    <span class="progress" aria-hidden="true" />
  </header>

  <!-- phones and tablets -->
  <div class="scrim" :class="{ open }" aria-hidden="true" @click="close()" />
  <button
    ref="menuButton"
    class="menu-button"
    :class="{ open }"
    type="button"
    :aria-expanded="open"
    aria-controls="nav-sheet"
    @click="open = !open"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path class="l1" d="M4 8h16" />
      <path class="l2" d="M4 16h16" />
    </svg>
    {{ open ? 'Close' : 'Menu' }}
  </button>
  <div id="nav-sheet" class="sheet" :class="{ open }" :inert="!open">
    <span class="grab" aria-hidden="true" />
    <nav aria-label="Menu">
      <ul>
        <li><RouterLink to="/" exact-active-class="on">Home</RouterLink></li>
        <li v-for="item in mainNav" :key="item.to">
          <RouterLink :to="item.to" exact-active-class="on">{{ item.label }}</RouterLink>
        </li>
      </ul>
    </nav>
    <div class="sheet-actions">
      <RouterLink class="btn primary" to="/book-appointment">Book an appointment</RouterLink>
      <a class="btn" :href="contact.phoneHref">Call {{ contact.phone }}</a>
    </div>
    <div class="sheet-theme">
      <span aria-hidden="true">Dark mode</span>
      <ThemeToggle />
    </div>
  </div>
</template>

<style scoped>
/* ---------- the strip ---------- */
.strip {
  background: #0d0f12;
  color: #c4ccd4;
  font-size: 0.8rem;
  font-weight: 600;
  --focus: #fff;
}
.strip-row {
  display: flex;
  align-items: center;
  gap: 1.5rem;
  height: 2.5rem;
}
.strip a {
  text-decoration: none;
  white-space: nowrap;
  transition: color 0.15s;
}
.strip a:hover {
  color: #fff;
}
.addr {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.push {
  margin-left: auto;
}
.strip-theme {
  min-height: 32px;
  --tt-w: 46px;
  --tt-h: 26px;
  --tt-on: #0d0f12;
}

/* ---------- the bar ---------- */
.nav {
  position: sticky;
  top: 0;
  z-index: 20;
  /* sit over the top of the page's hero, which pads itself to match */
  margin-bottom: calc(-1 * (var(--nav-h) + env(safe-area-inset-top, 0px)));
  padding-top: env(safe-area-inset-top, 0px);
  color: var(--on-brand);
  transition:
    background-color 0.3s var(--ease-out),
    color 0.3s var(--ease-out),
    box-shadow 0.3s var(--ease-out);
  /* The desktop bar scales with the window: --grow runs from 0 at 1280px wide
     to 1px at 1440px and up, and the logo, links and gaps each add a multiple
     of it. Everything fits on one line at every width in between. */
  --grow: clamp(0px, (100vw - 1280px) / 160, 1px);
}
.nav.solid {
  background: color-mix(in srgb, var(--bg) 86%, transparent);
  -webkit-backdrop-filter: blur(16px) saturate(1.4);
  backdrop-filter: blur(16px) saturate(1.4);
  color: var(--ink);
  box-shadow: 0 1px 0 var(--line);
}
.bar {
  display: flex;
  align-items: center;
  gap: calc(1.25rem + var(--grow) * 3.2);
  height: var(--nav-h);
}

/* logo: four stacked, one visible */
.home {
  position: relative;
  display: block;
  flex: none;
  border-radius: 6px;
}
.logo {
  height: calc(2.75rem + var(--grow) * 4);
  width: auto;
  border-radius: 6px;
  background: none !important;
  opacity: 0;
  visibility: hidden;
  position: absolute;
  inset: 0 auto 0 0;
  transition: opacity 0.25s var(--ease-out), visibility 0s 0.25s;
}
.logo.current {
  position: static;
  opacity: 1;
  visibility: visible;
  transition: opacity 0.25s var(--ease-out);
}
.logo :deep(img) {
  height: 100%;
  width: auto;
  object-fit: contain;
  border-radius: 6px;
}

/* links: the letters roll up on hover, the current page draws an underline */
.links {
  margin: 0 auto;
}
.links ul {
  display: flex;
  gap: calc(1.15rem + var(--grow) * 2.4);
  list-style: none;
  margin: 0;
  padding: 0;
}
.links a {
  position: relative;
  display: block;
  padding: 0.4em 0;
  font-size: calc(0.9rem + var(--grow) * 1.6);
  font-weight: 700;
  white-space: nowrap;
  text-decoration: none;
  color: inherit;
}
.roll {
  display: block;
  height: 1.4em;
  line-height: 1.4em;
  overflow: hidden;
}
.roll > span {
  display: block;
  transition: transform 0.4s cubic-bezier(0.3, 0.9, 0.25, 1);
}
.links a:hover .roll > span {
  transform: translateY(-100%);
}
.links a::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: currentColor;
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 0.4s cubic-bezier(0.3, 0.9, 0.25, 1);
}
.solid .links a::after {
  background: var(--brand-deep);
}
.links a.on::after {
  transform: scaleX(1);
}

/* call to action: black on the brand colour, brand colour once solid */
.cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
  min-height: 44px;
  padding: 0.8em 1.3em;
  border-radius: 12px;
  font-family: var(--display);
  font-weight: 700;
  font-size: calc(0.9rem + var(--grow) * 1.6);
  line-height: 1.1;
  white-space: nowrap;
  text-decoration: none;
  background: var(--on-brand);
  color: #fff;
  transition:
    background-color 0.2s var(--ease-out),
    color 0.2s var(--ease-out),
    transform 0.12s var(--ease-press);
}
.cta:hover {
  background: #fff;
  color: var(--on-brand);
}
.cta:active {
  transform: scale(0.97);
}
.cta:focus-visible {
  border-radius: 12px;
}
.solid .cta {
  background: var(--brand);
  color: var(--on-brand);
}
.solid .cta:hover {
  background: var(--ink);
  color: var(--bg);
}

.progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: var(--brand);
  transform: scaleX(var(--progress, 0));
  transform-origin: left;
  opacity: 0;
  transition: opacity 0.3s;
}
.solid .progress {
  opacity: 1;
}

/* ---------- phone and tablet menu ---------- */
.scrim,
.menu-button,
.sheet {
  display: none;
}

@media (max-width: 1279px) {
  .links {
    display: none;
  }
  .bar {
    gap: 0.75rem;
  }
  .logo {
    height: 40px;
  }
  .cta {
    margin-left: auto;
    padding: 0.6em 1em;
    font-size: 0.9rem;
  }

  .menu-button {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    position: fixed;
    z-index: 42;
    left: 50%;
    bottom: calc(16px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    min-height: 52px;
    padding: 0 1.4rem;
    border: 0;
    border-radius: 999px;
    background: #0d0f12;
    color: #fff;
    font-family: var(--display);
    font-weight: 700;
    font-size: 0.95rem;
    cursor: pointer;
    box-shadow:
      0 0 0 3px var(--brand),
      0 14px 30px rgba(0, 0, 0, 0.4);
    -webkit-tap-highlight-color: transparent;
    transition: transform 0.12s var(--ease-press);
    --focus: #fff;
  }
  .menu-button:active {
    transform: translateX(-50%) scale(0.96);
  }
  .menu-button:focus-visible {
    border-radius: 999px;
  }
  .menu-button svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
  }
  .menu-button path {
    transform-origin: 12px 12px;
    transition: transform 0.3s var(--ease-out);
  }
  /* the two lines cross into an X */
  .menu-button.open .l1 {
    transform: translateY(4px) rotate(45deg);
  }
  .menu-button.open .l2 {
    transform: translateY(-4px) rotate(-45deg);
  }

  .scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 40;
    background: rgba(0, 0, 0, 0.5);
    opacity: 0;
    visibility: hidden;
    transition: opacity 0.3s var(--ease-out), visibility 0s 0.3s;
  }
  .scrim.open {
    opacity: 1;
    visibility: visible;
    transition: opacity 0.3s var(--ease-out);
  }

  .sheet {
    display: block;
    position: fixed;
    z-index: 41;
    left: 0;
    right: 0;
    bottom: 0;
    max-height: min(86dvh, 720px);
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--bg);
    color: var(--ink);
    border-radius: 28px 28px 0 0;
    box-shadow: 0 -20px 50px rgba(0, 0, 0, 0.35);
    /* room underneath for the floating button */
    padding: 10px max(20px, env(safe-area-inset-right, 0px)) calc(92px + env(safe-area-inset-bottom, 0px))
      max(20px, env(safe-area-inset-left, 0px));
    --focus: var(--brand-deep);
    visibility: hidden;
    transform: translateY(102%);
    transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s 0.45s;
  }
  .sheet.open {
    visibility: visible;
    transform: none;
    transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .sheet > * {
    max-width: 640px;
    margin-inline: auto;
  }
  .grab {
    display: block;
    width: 44px;
    height: 5px;
    border-radius: 9px;
    background: var(--line-strong);
    margin-bottom: 0.6rem;
  }
  .sheet ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .sheet li a {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 54px;
    padding: 0.7rem 0.1rem;
    border-bottom: 1px solid var(--line);
    font-family: var(--display);
    font-weight: 700;
    font-size: 1.25rem;
    letter-spacing: -0.02em;
    text-decoration: none;
  }
  .sheet li a.on {
    color: var(--brand-deep);
  }
  .sheet li a.on::after {
    content: 'You’re here';
    font-family: var(--body);
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink2);
  }
  .sheet-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
    padding-top: 1rem;
  }
  .sheet-theme {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 60px;
    margin-top: 0.6rem;
    font-weight: 700;
    --tt-on: var(--bg);
  }
}
@media (max-width: 1023px) {
  .addr {
    display: none;
  }
}
@media (max-width: 767px), (max-height: 500px) {
  /* phones, upright or on their side: the strip goes; the switch lives in the menu */
  .strip {
    display: none;
  }
}
/* tablets, and phones on their side: the Menu button moves to the
   bottom-right corner, where it sits beside the content instead of over the
   middle of it */
@media (min-width: 768px) and (max-width: 1279px), (orientation: landscape) and (max-height: 500px) {
  .menu-button {
    left: auto;
    right: var(--gr);
    transform: none;
  }
  .menu-button:active {
    transform: scale(0.96);
  }
}
@media (max-width: 520px) {
  .sheet-actions {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 1279px) and (max-height: 500px) {
  .logo {
    height: 34px;
  }
  .cta {
    min-height: 40px;
    padding-block: 0.5em;
  }
}
@media (max-width: 400px) {
  .logo {
    height: 35px;
  }
  .cta {
    font-size: 0.84rem;
    padding-inline: 0.75em;
  }
}
/* very narrow phones: the call to action lives in the menu instead */
@media (max-width: 359px) {
  .cta {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .nav,
  .logo,
  .logo.current,
  .roll > span,
  .links a::after,
  .progress,
  .scrim,
  .scrim.open,
  .sheet,
  .sheet.open,
  .menu-button path {
    transition: none;
  }
  .links a:hover .roll > span {
    transform: none;
  }
}
</style>
