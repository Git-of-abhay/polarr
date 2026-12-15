# Polarr brand sheet

**Concept.** Polarr matches you with your total opposite. The identity is two chunky creatures who are opposites in every way: Pol (warm yellow, one big eye, antenna, wide grin, tall) and Arr (cool teal, two uneven eyes, small ears, flat or frowning mouth, short). They stand back to back, looking opposite ways. The look is plain print: thick ink lines, hard shadows, flat fills, no softness.

The characters Pol and Arr are original designs made for this project. They are not based on, and must not be made to resemble, any existing character or franchise.

## Palette
| Role | Hex |
|---|---|
| Ink | `#111111` |
| Paper | `#F7F1DE` |
| Pol yellow | `#FFD21F` |
| Arr teal-blue | `#27B7C9` |
| Hot accent (pink-red) | `#FF3B6B` |
White `#FFFFFF` only for eye whites, inputs and message fills. No gradients, no blur, no glass.
Text is ink on yellow, teal, hot and paper; paper or yellow on ink.

## Type
- Display: `"Arial Black","Franklin Gothic Heavy","Haettenschweiler",Impact,system-ui,sans-serif`, 900, uppercase, tight leading (0.94-1.0).
- Body: `system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`, 16px.
- Labels: `ui-monospace,"SF Mono",Menlo,Consolas,monospace`, 11-12px, uppercase, 0.08em tracking.
System fonts only. No web fonts, no external requests.

## Line rules
- Ink outline 3px on every control, card and input; 2px for inner rules; mascot strokes 4px in a 100-unit box (about 3px at UI size), round joins and caps.
- Hard offset shadows only (3, 4, 5, 6, 8px, down-right, ink, zero blur). Pressed state moves the element into its shadow.
- Radius 10px on cards and buttons, 8px on small chips, full round only on creatures. Spacing steps 4, 8, 12, 18. Column max 480px, centered, with a hard 10px shadow on desktop.
- Focus ring: 3px hot outline, 2px offset. Motion is stepped (bob, blink, magnifier sway) and switched off under `prefers-reduced-motion`.
- Icons: 3px stroke, round caps. No emoji anywhere. No key shapes anywhere in the brand.

## Character sheet (see `assets/mascots.svg`)
- **Pol**: capsule 68x96 body, one 40-unit eye with a small pupil and glint, antenna with a hot-pink bulb, stub arms, two stub feet. Default face is a wide open grin. Faces: neutral, hate (lid slashed down, frown), meh (half lid, flat mouth), love (heart pupil, blush, big smile), searching (eye slid to the side, round mouth).
- **Arr**: wide bean 86x70 body, two eyes of different size (14 and 9 radius), two ears of different size, stub arms and feet. Default face is a flat frown. Faces: neutral, hate (brows, zigzag mouth), meh (both lids half down), love (heart pupils, small smile), searching.
- Mirror logic: Pol smiles, Arr frowns; Pol is tall with one eye, Arr is short with two; Pol has a head antenna, Arr has side ears. When Pol hates, Arr is the calm one, and the reverse.
- All parts are `<g>` sprites (`pol-b`, `pf-*`, `arr-b`, `af-*`) in one hidden SVG in `index.html`, reused with `<use>`. Faces are swapped by changing the `href`.
- Where they appear: welcome (large pair, back to back), searching (pair peeking over a ledge, Pol with a magnifier), chat header (Arr as the peer avatar), swipe card (Pol reacts to hate, meh, love as you hover or press), empty states (no requests: Arr; no saved chats: both), screen headers (small Pol or Arr).

## Logo usage
- `assets/logo-mark.svg`: Pol and Arr back to back, facing opposite ways. Min size 24px; below that use the favicon.
- `assets/logo-wordmark.svg`: lowercase "polarr" built from 10-unit ink strokes; the first "o" is Pol's eye. Use on paper or yellow only. Keep clear space equal to the x-height.
- `assets/favicon.svg`: single Pol head on an ink rounded square, reads at 16px.
- `assets/og.svg`: 1200x630 social card (wordmark, tagline, pair, `polarr.pages.dev`).
- `assets/mascots.svg`: character sheet, 4 expressions each.
- Do not recolor, rotate, stretch, add outlines or effects, or place on photos.

## Icons (inline SVG sprite, no emoji)
guest (person), at (for username), save, link, flag, next, back, search, home, chats, trash, clock, x, send, plus, minus, eq, check.

## Credit
Inspired by "I Hate Dating" by Nihal (@Nihal_rodge). The footer `#credit` text and links are fixed and must not be edited by the design.
