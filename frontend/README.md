# Checky Poker — frontend

The browser app and the static pages of Checky Poker: Texas Hold'em with friends, peer to peer, with optional AI bots
that use your own key. There is no game server and no account. The app is a Vite + React build served as static files
by Cloudflare Pages; the only server code is the TURN credential function in `functions/` (and a dormant region
middleware that is off in release builds).

Checky Poker is officially offered in Japan, the United States and Canada. It is not distributed to or supported in
the Republic of Korea or the other countries listed in the terms of use (`/legal/terms`).

> 대한민국: 이 서비스는 대한민국을 배포·제공 대상으로 하지 않으며 공식 지원하지 않습니다.

## Run, test, build

Everything runs from the repository root (npm workspaces; Node from `.nvmrc`):

```bash
npm ci                                   # install the locked dependencies
npm run dev -w frontend                  # dev server on http://localhost:5173 (landing at /, app at /app)
npm run dev:ko -w frontend               # the same with Korean in the language switch (local testing only)
npm run typecheck && npm run lint && npm test
npm run build                            # release build into frontend/dist
node frontend/scripts/scan-dist.mjs --self-test && node frontend/scripts/scan-dist.mjs   # release artifact scan
cd frontend && npx vite preview --port 4173 --strictPort --host 127.0.0.1               # serve the release build
```

`vite` and `vite preview` serve the same paths Pages does: the app routes (`/practice`, `/join`, …) get `app.html`,
`/legal/terms` gets `legal/terms.html`, and an unknown path is a 404. `vite preview` does not apply `public/_headers`,
so the pre-launch `X-Robots-Tag: noindex` is absent there, and it has no Pages Functions (set
`VITE_FEATURE_TURN=false` for a console-clean local preview).

### Release build rules

- **No Korean in a release build** except the one sentence above on the welcome notice (shown only when the browser
  lists Korean). `scan-dist` fails the build on any other Hangul, on a `/ko/` page, a `ko` hreflang or a sitemap entry
  for Korean. `VITE_FEATURE_KO=true` builds are for local development only and are never deployed.
- `scan-dist` also checks: no dormant routes or markers, no third-party hotlinks, external URLs only from the allow-list
  and `_headers`' `connect-src`, no currency signs next to numbers or banned words in user-facing text, no E2E hooks,
  no `data:` fonts, the hosting files, the generated static pages and sitemap, and that the landing's scripts reach no
  storage, key or peer-to-peer code. `--e2e` scans a `VITE_E2E=true` build and requires its test hooks instead.
- The pair check (both sides of the E2E switch, from the repository root; the second build leaves the release files
  in `frontend/dist`):

  ```bash
  VITE_E2E=true npm run build && node frontend/scripts/scan-dist.mjs --e2e && npm run build && node frontend/scripts/scan-dist.mjs
  ```

- `public/_routes.json` follows the dormant Korea block in `functions/_middleware.ts`: `/api/*` while `KR_BLOCK` is
  `false`, `/*` when it is `true` (the middleware must then see every request). Change both in the same commit;
  `scan-dist` S10 and `src/app/__tests__/csp.contract.test.ts` read `KR_BLOCK` and expect the matching line.

## Feature flags

Build-time flags, read only in `src/config/flags.ts`; `.env.example` lists the same set with their release values.

| Variable | Release | Meaning |
|---|---|---|
| `VITE_FEATURE_SERVER` | `false` | Dormant server features (Phase 2). Keep off. |
| `VITE_FEATURE_KO` | `false` | Korean UI strings. Local development only — never in a deployed build. |
| `VITE_FEATURE_LOCAL_LLM` | `false` | Local model (Ollama). `vite build` defaults it to off; turning it on also needs the loopback `connect-src` sources back in `public/_headers`. |
| `VITE_FEATURE_ARENA` | `true` | `/arena` and the "Watch bots play" entries. |
| `VITE_FEATURE_LANDING_DEMO` | `true` | The landing's demo replay. Off: the static poster only, no script on the landing. |
| `VITE_FEATURE_TURN` | `true` | TURN credentials from `/api/turn`. Off: STUN only. |
| `VITE_ADULT_CHECK` | empty | UI languages that get the extra adult-confirmation step. |
| `VITE_E2E` | `false` | Test hooks. Release builds must keep it off (`scan-dist` S7). |

## Static pages

The landing (`/`, `/ja/`), the terms of use (`/legal/terms`, `/ja/legal/terms`), the privacy notice
(`/legal/privacy`, `/ja/legal/privacy`) and `404.html` are generated at build time by `src/app/landing/pages.ts` from
the same copy tables the app uses (`src/app/i18n/*.ts`, `src/app/landing/legal-copy.ts`). The HTML files in this folder
are only Vite entries. The pages read without JavaScript; the landing's only script is the late demo.

- The operator contact on the legal pages, the landing footer and the help screen comes from
  `src/config/operator.ts` (`OPERATOR_CONTACT`). While it is `null` the contact lines are left out.
- The legal pages' "Last updated" date is `LEGAL_PUBLISHED` in the same file, set by the lead when the pages are
  published (`YYYY-MM-DD`; `null` = no line).
- `sitemap.xml` (the two landing URLs) is generated by the build. `public/robots.txt` keeps crawling open for everyone
  except Naver (`Yeti`) and Daum (`Daumoa`): there is no Korean search presence. The pre-launch block is the noindex
  header, not robots.txt.

### Landing images and brand assets

Made with the system Chrome over the DevTools protocol — no extra npm package:

```bash
node frontend/scripts/brand-assets.mjs icons
#   public/favicon.ico (16 + 32), public/apple-touch-icon.png (180), public/og/og-en.png, og-ja.png (1200 x 630)
#   sources: public/favicon.svg, scripts/brand/*.svg, fonts from node_modules
npm run build && (cd frontend && npx vite preview --port 4173 --strictPort --host 127.0.0.1) &
node frontend/scripts/brand-assets.mjs captures --base http://127.0.0.1:4173
#   public/demo/poster-<lang>.webp (1280 x 800): the demo hand's first scene after the blinds, as the landing plays it
#   public/landing/u3-<lang>.webp (960 x 600): the hand review's numbers on a real recorded hand
npm run build                            # again, so the landing references the new images
```

Set `CHROME=/path/to/chrome` outside macOS. The demo hand itself is `public/demo/<lang>.txt`: one share link payload
made by the app from a real bot hand (replace the file to change the demo; no code change). If the U3 numbers change,
`land.u3.alt` in both dictionaries must change with them.

### SEO checks before launch

Lighthouse is run by the lead before launch, against `vite preview` (so the noindex header is not there):
`npx lighthouse@13.6.0 http://127.0.0.1:4173/ --only-categories=seo` and the same for `/ja/`. Until then the same items
are checked locally: `src/app/landing/__tests__/seo-tags.test.ts` (title, description, canonical, hreflang, Open
Graph, image alt, crawlable links) and `scan-dist` S11 on the built files.

### Removing the pre-launch noindex

Only with the lead's approval, and only in the release that publishes the terms and the privacy notice with a real
operator contact: delete the `X-Robots-Tag: noindex` line from `public/_headers` and the assertion marked "pre-launch"
in `src/app/__tests__/csp.contract.test.ts`, in the same commit. The app shell (`app.html`) and `404.html` keep their
own `noindex` meta for good.

## Honest limits

These are the same facts the in-app help says:

1. **AI bots' cards can show up in the host's developer tools.** The host's browser sends each AI bot's cards to the AI
   provider, so a host watching the network tab can see them.
2. **A determined host could find other players' cards.** Messages for other players pass through the host's browser
   as bytes it does not interpret, and the people you play against never receive your cards, but a host using developer-tools
   breakpoints or the worker debugger could still look. Play with people you trust.
3. **If the host leaves without handing the room over, the room ends.** When the host closes the tab or is disconnected for more than 30 seconds, the
   hand in progress is cancelled for everyone. On phones, closing the tab may not ask for confirmation first.
4. **Some networks block direct connections.** On those, Checky Poker relays the encrypted game data through
   Cloudflare when it can; if that relay isn't available either, it can't connect there. The failure screen explains
   the likely cause and can copy a diagnostics report.

## Licence

The code is MIT (see `LICENSE` at the repository root). Third-party fonts and code are listed in `ATTRIBUTIONS.md`.
