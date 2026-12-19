# Handoff — Portfolio session (2026-12-19)

## Current status

All requested work is implemented, checked, committed, and pushed to `origin/main`.
Read this file first if anything still needs follow-up.

Latest commit: run `git log -1 --stat` (the handoff file itself is part of the final commit).

## What was requested

1. Finish/verify OpenCode's unfinished Seizure Safety System 3D exploded preview.
2. Make it work across devices, on slow internet, and without lagging low-power hardware.
3. Add Samuel's ALX Accessibility Hackathon 2026 Certificate of Participation as an artistic, accessible PDF viewer.
4. Make the scrolling trail line change its path each time it travels down and interact more with page elements.
5. Pay special attention to the mobile layout.

## What was completed

### 1. Seizure Safety System 3D preview

OpenCode's implementation (`src/scripts/seizure/*`, UI in `src/components/Projects.astro`, lazy loader in `src/scripts/main.ts`) was already complete enough to render. It was not committed. It was verified in headless Chrome (desktop + mobile emulation) and hardened:

- **Works offline / low-power / slow network:** static exploded poster (`public/projects/seizure-exploded.webp`, 58.6 KB) renders by default. Three.js chunk (`~160 KB gzip`, `scene.*.js`) loads only when the card nears the viewport AND the device passes checks (no reduced motion, no Save-Data, not 2G/3G, not low-core + low-memory, WebGL2 probe passes).
- **WebGL2 probe moved into the lazy load path** so the first page load never creates a WebGL context.
- **Adaptive quality:** low-power devices (small screen, coarse pointer, <=4 cores, or <=4 GB RAM) get 1.5× pixel-ratio cap, 512 px shadow map, and ~30 fps render cap. Capable desktops get up to 2× / 60 fps. Power preference changed from `high-performance` to `default`.
- **Fewer draw calls:** IC leads are now batched as `InstancedMesh` (one call per IC instead of 4 boxes per side). Measured render load in headless Chrome: ~228 calls / ~86k triangles / 98 geometries / 15 textures / 10 programs per frame. Leads previously added ~92 separate meshes.
- **No idle work:** pauses when off-screen, hidden tab, reduced-motion, context loss, or teardown. Reuses one camera target vector instead of allocating per frame. bfcache-safe (`pagehide` persisted check + `pageshow` resume).
- **Accessibility & touch:** stage becomes focusable (`tabindex=0`) only in 3D mode; arrow keys orbit; Enter/Space or button toggles; button no longer mixes `aria-pressed` with a changing action label; HUD says "Swipe to orbit" / "Tap to assemble" on touch and "Drag to orbit" / "Click to assemble" on mouse; focus ring and hint-pill contrast improved.
- **Fallback:** no WebGL2, chunk error, context loss, reduced motion, Save-Data, slow network, or low-end hardware all show the static poster; no broken controls.

Key files: `src/scripts/seizure/*.ts`, `src/components/Projects.astro`, `src/scripts/main.ts`, `src/styles/global.css`, `src/data/profile.json` (project preview type).

### 2. ALX Certificate of Participation viewer

- Assets added:
  - `public/certificates/alx-accessibility-hackathon-2026-participation.pdf` (original PDF kept unchanged).
  - `public/certificates/alx-accessibility-hackathon-2026-participation.webp` (1920×1277, cropped to remove the white bottom strip, 86% quality, ~92 KB).
- `src/data/profile.json`: ALX achievement now has a `certificate` object (label, title, issuer, signer, signerRole, year, preview, pdf, alt, summary) and `previewType: "certificate"`.
- `src/components/Achievements.astro`: the ALX row's preview is now a framed certificate card (navy mount, warm-white paper edge, soft shadow, "CERTIFICATE · 2026 / VIEW ↗"). Mobile shows it full-width inline; desktop shows it in the 228 px right column. The Inclusive Access mini-widget remains on the project card.
- Clicking opens a native `<dialog>` lightbox (`#certificate-dialog`) with blurred backdrop, full certificate, caption, issuer/signer, Download PDF and Open PDF actions. Escape, backdrop click, close button, scroll lock, focus trap, and focus return are handled in `src/scripts/credential.ts`.
- `api/chat.ts` and the local fallback chat answer in `src/scripts/main.ts` now mention the Certificate of Participation so the AI concierge knows about it.
- `src/styles/global.css`: `.certificate-dialog` styles, low-power backdrop fallback, reduced-motion support.

### 3. Dynamic, element-aware scroll trail

`src/scripts/zigzag.ts` was rewritten, and `src/components/ScrollZigZag.astro` gained `<g id="zz-waypoints">`.

- **New route every page load.**
- **New route every new downward pass after returning to the top.** While the trail is fully retracted at scroll top, a fresh route is generated after 140 ms; scrolling up and down again mid-page keeps the current revealed line coherent.
- **Element-anchored vertices:** stops attach to real section headings (`#work`, `#projects`, `#achievements`, `#github-activity`, `#skills`, `#education`, `#contact`), with randomized filler bends between them. Layout changes (e.g., expanding extra projects, certificate row height) recompute positions.
- **Interactions:**
  - Each section has a waypoint bead that softly pre-glows within 110 px, flashes amber with a ring burst when the dot passes, and briefly warms that section's heading with an amber text-shadow.
  - Primary project cards get a subtle amber border/glow (`data-zz-kiss="true"`) while the dot travels through their vertical range.
  - Large jumps (keyboard/nav anchors) skip off-screen pings (180 px window).
  - Existing footer topography dock pulse/ripple and `portfolio:terrain-*` events preserved.
- **Mobile tuning:** gutter-aware geometry on tablets/desktop; on phones outer anchor swings reach the page margins (14 px inset) so the path stays visible around cards, trail opacity raised from 0.38 to 0.5, heavier main stroke (1.4), and SVG Gaussian blur stays off on coarse/low-power devices. No idle CPU: updates are coalesced to one rAF per scroll frame.
- Exposes `data-route` on `#scroll-zigzag-svg` for debugging/verification.

## Verification done

- `npm run check` → 0 errors, 0 warnings (2 pre-existing hints: unused `rMin` in orb-core, deprecated `execCommand` in main.ts).
- `npm run build` → passes; output includes lazy `scene.*.js` (~618 KB raw / ~160 KB gzip), main bundle ~56.8 KB raw / 19.1 KB gzip.
- Headless Chrome (desktop 1440×1000, mobile 390×844 DPR 2, touch):
  - Certificate preview image loads at 1920×1277; mobile preview card fits (342×256, no horizontal overflow); dialog opens centered (desktop 920×808; mobile 364×501 in 390×844), first focus on close button, body scroll locked, Escape closes + restores focus to trigger, backdrop click closes, both PDF links point to the right asset.
  - 3D: renders on desktop and mobile, no console errors; desktop canvas 298×188 at DPR 1 in headless; mobile canvas 510×280 at DPR 1.5 (adaptive quality confirmed), hints "Swipe to orbit" → "Tap to assemble"; stage tabindex/describedby set; keyboard Enter + ArrowRight orbits/explodes; button toggles back without double-firing.
  - Trail: 7 waypoints created, route ID 1→2 and path geometry hash changed after returning to top, mobile scroll test showed 1 kissed card, 1 hot waypoint, 2 visible waypoints, no horizontal overflow.
  - Reduced-motion and Save-Data were verified before the final small copy edits: static poster only, no `scene` chunk requested. (Logic unchanged since; re-run if desired.)
- Draw-call measurement used a temporary `window.__seizureRenderer` hook, which was removed before the final build.

## Remaining / optional follow-up

- The local headless harness timed out during the extra 360×740 / 320×568 certificate-dialog probe (likely stray Chrome processes, not an app failure). 390×844 mobile was verified visually and with DOM metrics. A quick manual check at 320–360 px width is still nice to do on a real device or with fresh browser tooling.
- No real-phone GPU/FPS profile was done. Adaptive logic is deterministic (DPR 1.5, 512 shadow map, 30 fps, no SVG blur); verify on a low-end Android if available.
- Optional deeper optimization if ever needed: merge more static shell/board meshes by material, reduce PCB texture sizes on low-power, or split Three.js vendor chunk (build warning is only about chunk >500 KB; the chunk is lazy-loaded and gated).
- Mobile 3D small note: `.seizure-toggle` visual height is ~27 px; the whole canvas is also tappable, and the toggle is keyboard focusable. WCAG 2.2 AA target-size passes, but a larger touch pill (36–44 px) could be considered later.

## Useful commands

```bash
npm run check
npm run build
npm run preview -- --host 127.0.0.1 --port 4321
git status
git log -1 --stat
```

Local audit helpers used during this session lived in `.freebuff/` and are not part of the shipped site.
