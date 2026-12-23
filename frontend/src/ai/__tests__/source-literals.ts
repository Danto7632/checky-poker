// Test-only helper for the source scans of ai tests (key-exposure, sc12-key-harness, destinations): the text of every
// string and template literal of a file, read by the TypeScript parser. Comments are not tokens, so nothing in a
// comment counts and nothing after one is skipped — a regex comment-stripper took "ai/keys/**" inside a line comment
// for the start of a block comment and silently dropped the code that followed (story 5-2 R4).
import ts from 'typescript';

export function parseSource(path: string, text: string): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** The literal text of a string or template-part node, else null. */
export function literalText(n: ts.Node): string | null {
  return ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? n.text : null;
}

/** Every string and template literal text in the file, in source order. */
export function literalsOf(path: string, text: string): string[] {
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    const t = literalText(n);
    if (t !== null) out.push(t);
    ts.forEachChild(n, visit);
  };
  visit(parseSource(path, text));
  return out;
}
