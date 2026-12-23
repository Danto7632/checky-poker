// Korean strings — reserved, not shipped (D31 O8; contract routes.v1 feature_ko). Loaded with a dynamic import only
// when flags.FEATURE_KO is on, which only local development builds do; release builds have no ko chunk and no Hangul
// but the one G-01 notice sentence (scan-dist S4 allow-list). Untranslated keys fall back to English. The language
// name lives here for the same reason.
export const ko: Record<string, string> = {
  'lang.name.ko': '한국어',
};
