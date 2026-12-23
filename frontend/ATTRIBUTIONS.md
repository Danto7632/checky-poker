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

The npm dependencies that end up in the build (React, Radix UI, Lucide, Trystero and others) keep their own licences. The
release build collects the full licence text of every shipped package and font into `THIRD-PARTY-LICENSES.txt` at the site
root, and fails if one is missing (`scripts/third-party-licenses.mjs`). Several npm packages come without a licence file or
carry other packages inside; those texts, with their sources, are in `scripts/licenses/`. No copied third-party UI code is in the build.

## Removed

The sound effects (`public/sound/*`) and the two large images (`public/main.png`, `public/main2.png`) inherited from the
earlier prototype had no recorded source or licence, so they were removed from the release (story 5-3, D-53-3). Sound
effects stay off until assets with a known licence are added here.

The unused shadcn/ui kit (`src/app/components/`, MIT) from the same prototype was never part of the build and was removed
as well.
