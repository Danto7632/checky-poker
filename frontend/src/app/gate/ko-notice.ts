// D31 P4 "C-lite": the one Korean sentence a release build may carry (spec id gate.koNotice, w5-r4-design-pre §1.4).
// It is byte for byte the sentence of the root README.md / README.ja.md (inside the quote block, without "> "), it is
// not in the en/ja dictionaries (it is never translated, and two copies would double what the ko-0 scan has to
// allow), and frontend/scripts/scan-allow.json `hangul_allowed` holds the same bytes — scan-dist S4 allows Hangul only
// inside it. gate/__tests__/ko-notice.test.ts compares all three.
// When it shows: some entry of navigator.languages (or navigator.language) has the primary subtag `ko`, in any case
// (ko, ko-KR, ko-kp). Nothing else is consulted — no IP or location lookup, no request — and the UI language stays en.

export const KO_NOTICE = '대한민국: 이 서비스는 대한민국을 배포·제공 대상으로 하지 않으며 공식 지원하지 않습니다.';

/** Whether the browser lists Korean among its languages. */
export function browserListsKorean(nav: Pick<Navigator, 'language' | 'languages'> | undefined = globalThis.navigator): boolean {
  if (nav === undefined) return false;
  const list = nav.languages !== undefined && nav.languages.length > 0 ? nav.languages : [nav.language];
  return list.some((tag) => typeof tag === 'string' && tag.split('-')[0]!.toLowerCase() === 'ko');
}
