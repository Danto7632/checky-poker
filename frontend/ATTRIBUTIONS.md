# Attributions

Third-party material that ships in the Checky Poker frontend build. Everything else (code, the logo, the icons and
Open Graph images in `public/`, the demo hand and its poster) is this project's own work under the repository's MIT
licence; the name "Checky Poker" and the logo are not covered by that licence.

## Fonts

Bundled from npm and served from the site's own origin (no font CDN):

- [Pretendard JP](https://github.com/orioncactus/pretendard) (`pretendard-jp` 1.3.9) — SIL Open Font License 1.1.
- [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (`@fontsource-variable/bricolage-grotesque` 5.3.0) — SIL Open Font License 1.1, Copyright 2022 The Bricolage Grotesque Project Authors.
- [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) (`@fontsource-variable/jetbrains-mono` 5.3.0) — SIL Open Font License 1.1.

The same fonts are used to render `public/og/*.png` (`scripts/brand-assets.mjs`).

## Code

npm dependencies (React, Radix UI, Lucide, Trystero and the others in `package.json`) are bundled under their own
licences, which ship with each package. No copied third-party UI code is in the build: the unused shadcn/ui kit under
`src/app/components/` (MIT, from the earlier prototype) is not imported by any screen and is excluded from the CSS scan.

## Removed

The sound effects (`public/sound/*`) and the two large images (`public/main.png`, `public/main2.png`) inherited from the
earlier prototype had no recorded source or licence, so they were removed from the release (story 5-3, D-53-3). Sound
effects stay off until assets with a known licence are added here.
