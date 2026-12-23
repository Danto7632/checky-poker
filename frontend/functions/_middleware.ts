// Dormant Korea block (D31 P10, ADR-0013 SC5 exception ①; story 5-1 AC-9). The site does not target the Republic of
// Korea and does not block it either (D31 U-L1). This switch exists so that the lead can comply at once if a Korean
// authority asks (GRAC correction notice or another agency, D31 O4): turn it on, widen _routes.json, deploy.
//
// Off (every release so far): onRequest hands the request straight on without reading it, so it can misjudge nobody
// and costs nothing extra. With _routes.json include ["/api/*"] (frontend/public, ADR-0013 ②) the only requests that
// reach Functions at all are /api/turn calls; this middleware runs inside those same invocations (no extra call).
// Static pages never run Functions while off.
//
// On: a request whose Cloudflare-derived country is exactly 'KR' gets 451 Unavailable For Legal Reasons (RFC 7725)
// with a static page (no script, style, link or outside request): the README's one Korean sentence and one English
// line (07-design w5-r4-design-pre §2); any other request goes on unchanged. The country comes from request.cf, which Cloudflare
// fills at its edge and a client cannot set (unlike a header). A missing country (local runs) or Cloudflare's 'XX' /
// 'T1' (unknown, Tor) is not 'KR' and passes. A VPN user is judged by the VPN's country: this is the standard geo
// measure an authority asks for, not an identity check. Turning it on also needs the build's _routes.json to cover
// every path (include ["/*"]), or only /api/turn would be blocked; that costs one Functions invocation per request
// (Workers Free: 100,000 a day), which is the price of the switch. Procedure, including the header check on a preview
// deploy before it ships: backend.md §25.8.
//
// Keeps no state, writes no log, cookie or storage, reads no IP or header, and changes no app, P2P or LLM path.

/** The part of the Pages Functions EventContext this middleware uses. `cf` is Cloudflare's request metadata. */
interface MiddlewareContext {
  request: Request & { cf?: { country?: unknown } };
  next(): Promise<Response>;
}

/**
 * The switch. Shipped false; the turn-on procedure (backend.md §25.8) changes this line and _routes.json together —
 * _middleware.test.ts reads its expectations from this constant and fails while the two disagree.
 */
export const KR_BLOCK: boolean = false;

// Wording and shape: Jonnathan, w5-r4-design-pre §2 (kickoff L4). The Korean line is the README's D31 P4 sentence
// byte for byte (README.md "Availability", without the '> ' quote mark — the test compares them); the English line is
// true only while the block is on, so it lives here and not in the app's i18n tables.
export const KR_NOTICE = '대한민국: 이 서비스는 대한민국을 배포·제공 대상으로 하지 않으며 공식 지원하지 않습니다.';
const KR_NOTICE_EN = 'Checky Poker is not available in the Republic of Korea.';
const KR_PAGE = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Checky Poker</title></head>
<body><main>
<p>${KR_NOTICE}</p>
<p lang="en">${KR_NOTICE_EN}</p>
</main></body>
</html>
`;

/** Pages entry point (root middleware: runs before every Function, including /api/turn). */
export function onRequest(context: MiddlewareContext): Promise<Response> {
  return handleRegion(context, KR_BLOCK);
}

/**
 * The middleware with the switch as a parameter (test seam, like handleTurn). `on` false: next() without touching the
 * request. `on` true: the 451 page for country 'KR', next() otherwise.
 * Example: on, cf.country 'KR' -> 451 text/html; on, 'JP' or no cf -> next(); off, 'KR' -> next().
 */
export function handleRegion(context: MiddlewareContext, on: boolean): Promise<Response> {
  if (!on) return context.next();
  if (context.request.cf?.country !== 'KR') return context.next();
  return Promise.resolve(
    new Response(KR_PAGE, {
      status: 451,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        // Never stored by a cache between Cloudflare and the visitor: the same URL is fine for everyone else.
        'Cache-Control': 'no-store',
        // _headers does not apply to Function responses (Cloudflare Pages Headers doc), so the page carries its own.
        // The page loads nothing, so the CSP allows nothing; frame-ancestors keeps it out of frames like the site's
        // pages (lead R4-L6 ④, Michael I-R4-3: the same floor as the static pages, defence in depth).
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
        'X-Robots-Tag': 'noindex',
        'X-Content-Type-Options': 'nosniff',
        'Content-Language': 'ko',
      },
    }),
  );
}
