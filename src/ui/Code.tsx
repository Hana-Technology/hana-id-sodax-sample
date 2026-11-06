import { Fragment, type ReactNode } from 'react';
import { CopyButton } from './CopyButton';

// A tiny highlighter: comments and string literals only. Enough to read a snippet at a glance.
function highlight(line: string): ReactNode {
  const out: ReactNode[] = [];
  const re = /(\/\/.*$)|('(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    out.push(
      <span key={m.index} className={m[1] ? 'c' : 's'}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

export function Code({ code, title }: { code: string; title: string }) {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n');
  return (
    <div className="panel-code">
      <div className="code-bar">
        <span>{title}</span>
        <CopyButton value={lines.join('\n')} />
      </div>
      <pre className="code" tabIndex={0} aria-label={`Code: ${title}`}>
        <code>
          {lines.map((l, i) => (
            <Fragment key={i}>
              {highlight(l)}
              {'\n'}
            </Fragment>
          ))}
        </code>
      </pre>
    </div>
  );
}
