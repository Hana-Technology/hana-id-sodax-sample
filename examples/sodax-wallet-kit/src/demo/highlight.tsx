// A small TypeScript/TSX highlighter for the code panel: comments, strings, keywords, numbers and JSX tag names.
// Enough to read the add-on comfortably; no library.
import type { ReactNode } from 'react';

const KEYWORDS = new Set(
  'import export from const let type async await return if else for of new function typeof as await void null undefined true false try catch throw while in'.split(
    ' ',
  ),
);

const TOKEN =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|(<\/?[A-Za-z][\w.]*)|\b(\d[\d_]*n?)\b|([A-Za-z_$][\w$]*)/g;

/** Splits code into lines of highlighted spans. A comment or string spanning lines is split at the line ends. */
export function highlightLines(code: string): ReactNode[][] {
  const lines: ReactNode[][] = [[]];
  let key = 0;
  const push = (text: string, cls?: string) => {
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push(cls ? <span key={key++} className={cls}>{part}</span> : part);
    });
  };
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) push(code.slice(last, at));
    const [text, comment, str, tag, num, word] = m;
    if (comment) push(text, 'tk-comment');
    else if (str) push(text, 'tk-string');
    else if (tag) push(text, 'tk-tag');
    else if (num) push(text, 'tk-number');
    else if (word && KEYWORDS.has(word)) push(text, 'tk-keyword');
    else if (word && /^[A-Z]/.test(word)) push(text, 'tk-type');
    else push(text);
    last = at + text.length;
  }
  if (last < code.length) push(code.slice(last));
  return lines;
}

/** The lines between two marker comments (`journear-usage:start` / `:end`), without the markers, dedented. */
export function excerpt(source: string, marker: string): { code: string; firstLine: number } {
  const all = source.split('\n');
  const start = all.findIndex(l => l.includes(`${marker}:start`));
  const end = all.findIndex(l => l.includes(`${marker}:end`));
  if (start < 0 || end <= start) return { code: `(marker ${marker} not found)`, firstLine: 1 };
  const body = all.slice(start + 1, end);
  const indent = Math.min(...body.filter(l => l.trim()).map(l => /^ */.exec(l)?.[0].length ?? 0));
  return { code: body.map(l => l.slice(indent)).join('\n'), firstLine: start + 2 };
}
