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

## Sound

Four files from the earlier prototype, removed in story 5-3 (D-53-3) and restored at the owner's request. Where a row says
"the owner states", the file itself carries no licence and the statement (2026-12-24) is the only record.

| File | Used for | What is known | Status |
|---|---|---|---|
| `public/sound/victory.mp3` | a hand is won | "Magic Wand Noise" by Mike Koenig, [SoundBible.com](https://soundbible.com/474-Magic-Wand-Noise.html) | [Attribution 3.0 (CC BY 3.0)](https://creativecommons.org/licenses/by/3.0/): **the credit is required** |
| `public/sound/bgm.mp3` | background music | tags: title "텍사스 리버의 밤", "made with suno", created 2026-04-10, [Suno song](https://suno.com/song/e169afb3-0851-4821-8400-549d3060aed8) | the owner states it was made on Suno's free plan: **non-commercial use only** |
| `public/sound/card-place.m4a` | a card is dealt; chips (quieter) | tags: title "place", no author | the owner states it is royalty-free, commercial use allowed; source not recorded |
| `public/sound/card-slide.m4a` | a board card | tags: title "place3", no author | the owner states it is royalty-free, commercial use allowed; source not recorded |

- `victory.mp3` is unchanged: its sha256 equals that of the MP3 SoundBible served on 2026-12-24. The release build writes
  the credit into `THIRD-PARTY-LICENSES.txt` (`sounds` in `scripts/licenses/sources.json`), which the app links to.
- `bgm.mp3`: Suno's help pages (read 2026-12-24) say a song made on the free plan is for non-commercial use only and that
  subscribing later does not change that. **Replace the track before Checky Poker earns any money** (ads, payments,
  sponsorship, donations).

The two card sounds were Ogg Vorbis and are converted to AAC, which every current browser plays.

## Removed

The two large images (`public/main.png`, `public/main2.png`) inherited from the earlier prototype had no recorded source or
licence, so they were removed from the release (story 5-3, D-53-3).

The unused shadcn/ui kit (`src/app/components/`, MIT) from the same prototype was never part of the build and was removed
as well.
