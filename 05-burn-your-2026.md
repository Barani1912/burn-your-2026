# Burn Your 2026
## Product, design and technical requirements / AI implementation brief
**Version:** 1.0 | **Prepared:** December 7, 2026 | **Launch target:** December 18–21

## 1. Vision and boundaries

A private, symbolic digital ritual for leaving something behind in 2026. Visitors write a word or short note on a virtual sheet of paper, tap “Let it go”, watch it dissolve into glowing embers, and see a quiet 2027 screen. No physical burning, real fire guidance, mental-health treatment claims, public wall, accounts, backend, analytics of text, database or AI. The experience should be emotionally inviting rather than judgmental or sensational. Make it possible to skip writing and use a blank paper. The result to share is a generic image (“I left something behind in 2026”), never the original text by default. Do not require people to disclose painful memories. English initially, Tamil optional through i18n dictionaries; text input supports Unicode.

This is the simplest fully static project. Choose React + Vite + TypeScript, native Canvas2D, CSS transitions. Netlify, Vercel or Cloudflare static assets; no API keys or ENV. No localStorage of notes, IndexedDB, URL, query params, cookies, sessionStorage, crash logs or server requests containing note text. Audio optional self-contained sound asset; no third-party tracking scripts on composer. The privacy statement must say text is not sent by app, but browser/OS extensions, keyboard or clipboard may have their own behavior; don't claim secure erasure from device memory or screenshots.

## 2. User flow and screen design

1. Landing: black/charcoal scene, warm single light, headline “What are you leaving in 2026?” subtitle “A small moment for yourself.” `Begin`, motion setting, sound muted. A quiet decorative preview optional, not auto-playing flashes.
2. Compose: centered paper with native textarea over styled sheet. Placeholder examples (“A habit”, “A worry”, “Something I no longer need”) as prompts only, no judgment. Character limit 280 graphemes and 1024 UTF-8 bytes; counters accessible. Optional type nothing and choose `Burn a blank page`. `Clear` and `Back` with discard confirmation if text exists. Keyboard focus visible, mobile keyboard does not push action off-screen. Do not auto-focus on mobile. Privacy microcopy directly below textarea. Set autocomplete off and spellcheck off if appropriate, noting browser cannot guarantee; no persistent drafts.
3. Review: optional preview of paper, `Let it go` and `Edit`; no extra modal if user already explicitly presses clear burn CTA. Require explicit tap, not enter/newline. A single use per animation; double taps ignored. Text should never appear in share output. Provide “Skip animation” immediately, particularly for reduced-motion and distressed users.
4. Burn animation: paper curls/dissolves visually from bottom edge over ~3 seconds, glowing outline and drifting particles. Text disappears with paper or earlier; no actual fire instructions. User can cancel before animation start, cannot restore destroyed input after completion (explain UI, not a security guarantee). On skip, wipe note from app state immediately and show result. Gentle audio optional, no loud blast.
5. Transition: ember field fades into deep blue / morning sky over 0.8–1.5s. Result title “A new page. 2027.” optional chosen preset affirmation (“A fresh start”, “One day at a time”), no promise of healing. Buttons `Save a card`, `Share the experience`, `Start again`. Always allow exit without sharing. Share generic 1200x1200 image, not text, and root URL. Offer optional local “Write a wish for 2027” only if time permits, same privacy/no upload, distinct from burned note; do not persist by default.

## 3. Scene implementation details

Recommended paper art: CSS/SVG rounded rectangle with subtle procedural texture, native DOM textarea remains accessible. During animation render paper geometry in canvas and optionally rasterize **decorative lines**, not actual private text. For visual continuity, use DOM paper text layer clipped by a CSS mask or hide text at animation start; never serialize actual note into export canvas. Use clipped paper silhouette, glow only at moving edge, sparks independent of input. No html-to-canvas screenshot dependency needed. Keep paper layout in logical coordinates: 400x520 within responsive scene. Use deterministic seeded noise over edge points (e.g. 60 samples) so erosion looks organic.

Algorithm options:
- P0: CSS transition `clip-path: polygon(...)` updated by engine with irregular boundary, paper texture + SVG ember line; Canvas overlay for particles. Easy to build; avoid animated complex SVG filters on low phones.
- P1: Canvas2D paper mask, draw polygon of remaining paper, edge with gradient, dark char band, emit embers along moving boundary. Use static paper texture and precomputed glow sprites. Native textarea disappears before animation; no text rasterization. The animation does not depend on note contents.

Pseudo:

```ts
// logical paper coordinates; t = clamp(elapsed / 3, 0, 1)
const edge = samples.map((x,i) => ({
  x, y: paperH * (1-t) + Math.sin(i*.6 + t*4)*12 + seededNoise[i]*8
}));
// clamp y, remove edge/paper once t=1; draw remaining paper above the edge
// emit capped particles near visible edge, integrate velocity and alpha
```

Use `beginPath` and clip paper bounds; avoid clipping particles to paper. Edge travels from bottom to top with progress ease. Particle state {x,y,vx,vy,age,life,radius,color}; upward acceleration visually, drag, small drift. Spawn based on elapsed seconds, cap 150–300 midrange / 60 low-end; pool particles, don't allocate thousands. `requestAnimationFrame` + delta; stop after result. Trail/glow low-alpha, no full-screen red flashes; low-motion mode simply fades paper and shows result in <=500ms. Use CSS transitions only where necessary and no infinite animation after result except subtle static glow. If Canvas unsupported, CSS fade and result still work. Native text layout handles emoji/Tamil/RTL; no custom font requirement, `dir=auto`, `overflow-wrap:anywhere`. Screen-reader status “Paper released. A new page.” only once.

## 4. Data flow, state and component architecture

```
Landing -> Compose -> (review) -> Burning -> Released -> Share / New blank page
                        | cancel       | skip/hidden -> Released
No network for note; input memory -> cleared state -> decorative animation -> generic card
```

`type Stage='landing'|'compose'|'burning'|'released'`; `state={stage,note,theme,sound,reducedMotion,runId}`; note only in component memory (avoid Redux devtools snapshots). Burn handler sets `stage`, increments `runId`, clears note immediately, then starts animation with only seed/theme (visual may show blank paper at start). On compose back, wipe after explicit confirmation. On app unmount clear state/refs and stop animation; JS cannot guarantee cryptographic memory zeroization. Clear input DOM, no history or form submission. If browser uses bfcache and returns to burning state, finish/clear; handle `pageshow` with persisted event; if user returns to unburned compose, decide clear on pagehide (recommended for privacy, document). Set `autocomplete="off"`, `name` unnecessary, prevent submit. Avoid debug logs, session recording, error telemetry stack values containing note, analytics on keystrokes. Do not access clipboard except explicit copy generic share.

```
src/features/landing/Landing.tsx
src/features/composer/{PaperForm.tsx,validation.ts}
src/features/burn/{BurnScene.tsx,engine.ts,particles.ts,edge.ts}
src/features/result/{Released.tsx,cardRenderer.ts,share.ts}
src/shared/{motion.ts,audio.ts,settings.ts,analytics.ts}
public/assets/{paper-texture.webp,ember-sprite.png,ambience.ogg}
```

Settings localStorage only motion/sound, optional; no note. No URL payload. Generic share image uses canvas, result year text, original illustration, optional preset phrase (not typed input); ensure image generation does not use DOM screenshot or private form. On export failure show copy generic link. `navigator.share({title,text,url})` on click, file support separately capability check; fallback PNG download; iOS show image open/save instruction if needed.

## 5. Privacy, sensitive content and abuse prevention

Because input never leaves browser, no public moderation backend is required. Do not inspect, score, classify or send text to AI. No public wall, no searchable user content. If people type harmful or distressing content, app does not interpret it; keep copy neutral, easy exit and optional unobtrusive support note (“If you need support, reach out to someone you trust or a local support service”). Avoid encouraging literal destruction, self-harm or harassment. Symbolic ritual is not counseling. No ads/session replay or third-party font CDN that can learn visit context. Avoid notification permissions. If analytics used, only coarse page/finish/share events without text and no dynamic URL. `Referrer-Policy:no-referrer`, strict CSP. Test browser devtools Network after typing and burning; no request body or query contains note, no persistent store. Never say browser memory is unrecoverable.

## 6. Detailed edge cases and resolution

| Edge case | Handling |
|---|---|
| Empty or whitespace-only input | Explicit blank page option, not validation trap |
| Very long paste, Tamil combining marks, emoji | Use Intl.Segmenter if available, fallback code points; cap byte size; don't split surrogate pairs |
| HTML/script pasted | Render via textarea/React text only; no dangerouslySetInnerHTML |
| IME composition | Don't truncate while composition active; validate at composition end |
| Keyboard Enter | New line, no accidental burn; button explicit |
| Double click or back during burn | Single runId guard; skip/finish cleanly; no duplicate events |
| Page hidden during burn | Finish on resume or directly result; no time jump particle storm |
| Refresh during compose | Note intentionally lost; microcopy explains |
| Browser bfcache restores input | Clear note on pagehide/pageshow as policy; verify actual behavior |
| Reduced motion preference changes | Stop engine and show result; accessible status |
| Canvas or audio unavailable | CSS dissolve/static result, silent; no blocking |
| Font/assets fail | System font + CSS paper fallback |
| Export includes private text | Separate renderer with no note parameter; automated network/image test |
| Clipboard denied/share canceled | Selectable generic link, cancellation silent |
| Repeated runs | Dispose old scene, memory stable, input blank |
| Mobile keyboard/rotation | Resize logical canvas; controls remain reachable |

## 7. Test plan and acceptance criteria

Unit tests: state transition only valid path, grapheme/byte limits, seed reproducibility, edge at t=0/1, particle caps, private input not accepted by export renderer. E2E: type unique sentinel, ensure network/console/localStorage/sessionStorage/URL do not contain it; burn then back/refresh, sentinel absent in UI; confirm blank path and skip path; keyboard and screen reader status; iOS Safari mute and download fallback; repeated 20 runs memory no sustained growth. Test CSP with no third-party fetch, corrupted settings JSON, offline after assets loaded. Visual tests: initial paper, mid dissolve, released card, reduced motion. Performance goal: animation 30fps on midrange phone, no input jank, complete in under 5s. Acceptance: can finish with no personal disclosure, no backend calls, generic artifact shareable, no private content exported.

## 8. Build order, launch and lifecycle

Estimate 1–3 focused days (~8–20h) depending visual polish. First build functional state and paper controls, then prototype dissolve, tune 2D particles, add export and privacy tests, deploy. P1 optional theme variants (rain/ember/stars), Tamil interface and optional original ambient track; no public note database. Deploy static on any host with common configs below; no ENV. If 10k visitors x 500KB initial assets ~5GB initial transferred before caching/overheads, provider bandwidth/credits still matter. Keep assets small and cache. No cost for AI or DB. Suggested copy “A tiny website to let go of one thing before 2027. Nothing you write is uploaded.” The share card creates curiosity without revealing note. Archive after Jan 1 with replay option; no data cleanup server-side because none stored. If generalized for future years, change year copy intentionally rather than rolling date silently.

## Shared engineering baseline (applies to this project)

### Development setup and repository conventions

Use React + TypeScript + Vite, CSS modules or plain CSS, and native browser APIs first. Use a current Node LTS supported by the chosen host, pin it in `.nvmrc` / `engines`, and commit the lockfile. Start with `npm create vite@latest . -- --template react-ts`, then `npm install`. Add only libraries with an actual requirement; avoid a heavy UI kit, global store, animation framework, or AI API by default. Use `npm run dev`, `npm run build`, `npm run preview`; configure `npm run lint`, `npm run typecheck` (`tsc -b`), unit tests (Vitest) and browser tests (Playwright). Pin dependencies at implementation time; do not blindly use untested package versions. Use an HTTPS preview deployment for actual mobile capabilities.

Keep React responsible for controls, accessibility and screen transitions. Keep mutable animation state in refs or an engine module; do not put frame-by-frame particle positions in React state. A single `requestAnimationFrame` loop per scene, elapsed time in seconds, clamped simulation step, pause on hidden tabs and clean up on unmount. Resize from logical coordinates, cap device pixel ratio at 1.5–2, and degrade effects on low-powered phones. Use `ResizeObserver`, release event listeners, media tracks, AudioContext and object URLs. Do not request camera, microphone, location or contacts. Audio starts only after explicit interaction; default mute with a visible toggle. Honor `prefers-reduced-motion` and offer a manual low-motion mode; avoid rapid flashes and full-screen strobe. Accessible names, visible focus, keyboard alternatives, live region only for meaningful state changes, minimum 44px touch targets, and text alternatives for key canvas results. Design portrait-first for 360px screens; respect safe-area insets.

Performance targets (engineering budgets, not guarantees): initial compressed JS ideally below 180 KB excluding optional engines; initial assets around 500 KB or less; lazy load optional scenes/encoders; LCP under 2.5s on representative mobile/4G; 30fps minimum on a midrange phone, 60fps where feasible. Use original or properly licensed assets and sound, optimize PNG/WebP/AVIF and fonts; include attribution where required. Provide an immediate first screen before loading optional assets; no giant splash-screen or login wall. Ship no copyrighted film, song, stock image or font without rights.

### Portable static deployment (Vite)

All hosts use build command `npm run build`, output directory `dist`. Keep routing on `/` plus URL fragments where feasible, to avoid deep-link configuration. If adding client-side path routing, configure host fallbacks; API paths must never fall through to the SPA HTML. Example configs (choose only the host you use):

```toml
# netlify.toml (static-only project)
[build]
  command = "npm run build"
  publish = "dist"
# If history routes are used:
[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

```json
// vercel.json (static-only, if history routing is used; remove comment in actual JSON)
{"rewrites":[{"source":"/(.*)","destination":"/index.html"}]}
```

```jsonc
// wrangler.jsonc (static-only; no Worker script, secret or binding needed)
{
  "name": "replace-with-project-slug",
  "compatibility_date": "2026-12-07",
  "assets": {"directory": "./dist", "not_found_handling": "single-page-application"}
}
```

Netlify/Vercel: connect Git repository, use Vite preset, confirm build and HTTPS custom domain; test direct link, refresh and sharing preview. Cloudflare: install Wrangler as dev dependency, `npx wrangler login`, `npm run build`, `npx wrangler deploy`; no manual VM, container or database server. Static projects do not need `.env`, but deployment credentials used by CLI/CI are separate from app configuration. If enabling analytics, error logging or external hosting services, that may introduce public identifiers or server secrets; never put secrets into `VITE_*` variables (bundled in public JS). For separate FE/BE deployments, prefer a same-origin reverse proxy when available, otherwise use an exact origin allowlist and explicit API origin config. HTTPS, no wildcard credentialed CORS, no secrets committed.

Set `Content-Type`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` for personal-content pages, restrictive `Permissions-Policy`, and a tested CSP with same-origin assets and only required `blob:`/`data:` image or media sources. Use `frame-ancestors 'none'` and restrict script sources; if third-party widgets are added, update CSP narrowly. Static headers can be configured in `public/_headers` (Netlify/Cloudflare static assets) or `vercel.json`; Worker-generated responses need headers in code. Cache fingerprinted assets long-term; HTML revalidate; never cache private API responses. Test host behavior rather than assuming sample config alone is sufficient.

### Share, SEO and analytics contract

Use a static HTML title, description, canonical URL, Open Graph / X card tags, an original 1200x630 social image, accessible landing copy, robots.txt and sitemap.xml. Canonicalize to the public homepage; do not index personal links, private pages or API responses. URL fragments are not sent in HTTP requests and are usually invisible to preview crawlers, so a static link card is generic; personalized previews require explicit user consent and an optional server-side implementation. Fragments are **not encryption**: they can be copied, captured in screenshots, browser history or read by scripts. Keep content small, versioned, validated and omit personal data by default. Avoid third-party scripts on private screens. For shareable personal data, show a preview/consent warning. Prefer Web Share API only after a gesture and capability check, handle cancellation without an error toast; fallback to copy link or save image. If clipboard fails, present selectable text. Use `toBlob` for downloadable canvas images; no remote untrusted images that taint canvas.

Measure completed experiences rather than raw requests: landing_view, experience_started, experience_completed, share_clicked, referral_landing, export_success, errors by coarse code. Do not send text, uploaded images, full URLs/fragments, exact IP, message IDs or other private content to analytics. Avoid user fingerprinting. Count consent-compliant analytics separately from server requests; do not claim unique humans from IPs or event totals. Cloudflare Web Analytics or host analytics are optional, and coverage, billing and privacy should be reviewed. UTM parameters only for campaign-level attribution; remove them from generated share links. Verify accessibility and mobile performance with real users.

Distribution: launch a usable preview before the holiday; post one short screen recording (10–20s) showing the result rather than announcing frameworks. Follow current community rules, disclose that you made it, don't spam or purchase traffic. Reddit and X are primary; SEO is supplemental because a new site may not rank by the holiday. Add a small unobtrusive “Make your own” call to action on share outputs. Test with 5–10 non-developers: can they understand it in five seconds, complete it unaided, and explain why they would send it? 10,000 genuine visits is a target, not a forecast. Never fake live users or counters.

### Release checklist

- [ ] Core path works on current Chrome/Edge/Firefox and Safari/iOS, including real Android and iPhone; keyboard and reduced motion paths work.
- [ ] No horizontal overflow, layout jumps or unavailable audio traps; 320–430px widths and desktop tested.
- [ ] Slow network, reload, background/resume, resize, denial of permissions, corrupted link, export failure, offline and quota failure handled.
- [ ] `npm ci`, typecheck, lint, test, build and fresh production preview succeed; no dev mocks, secrets or private content in bundle/logs.
- [ ] Check link share from Reddit/X in-app browser, canonical/OG image, HTTPS, caching, privacy notice and attribution.
- [ ] Load test controlled staging (not production abuse); set provider alerts and kill switches where dynamic services are used; confirm current free quotas and plan eligibility.
- [ ] Tag a known-good release; document rollback, disable expensive features when necessary, and keep core experience available.

### Platform references (verified December 7, 2026)

- Vite static deployment: https://vite.dev/guide/static-deploy.html
- Netlify Vite setup: https://docs.netlify.com/build/frameworks/framework-setup-guides/vite/
- Vercel Vite setup: https://vercel.com/docs/frameworks/frontend/vite
- Cloudflare Workers static assets: https://developers.cloudflare.com/workers/static-assets/
- Cloudflare SPA routing: https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/
- Cloudflare pricing and limits: https://developers.cloudflare.com/workers/platform/pricing/ and https://developers.cloudflare.com/workers/platform/limits/
- MDN Pointer Events: https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events
- MDN Canvas pixel access: https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData
- MDN recording: https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder
- MDN canvas capture: https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream

All schedules, limits, scores, UX thresholds and resource estimates in this specification are proposed engineering targets. Confirm provider quotas and package APIs before deploying. This is a design/build specification, not a completed application or validated load benchmark.
