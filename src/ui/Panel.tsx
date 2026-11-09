import type { ReactNode } from 'react';
import { Code } from './Code';

/** One step of a page: what it does and the controls on the left, the exact SDK code that runs on the right. */
export function Panel(props: { title: string; intro?: ReactNode; code?: string; codeTitle?: string; children?: ReactNode; id?: string; locked?: boolean }) {
  const headingId = props.id ? `${props.id}-title` : undefined;
  return (
    <section className={props.code ? 'panel' : 'panel single'} aria-labelledby={headingId} id={props.id} data-locked={props.locked ? '' : undefined}>
      <div className="panel-body">
        <h2 id={headingId}>{props.title}</h2>
        {props.intro ? <p>{props.intro}</p> : null}
        {props.children}
      </div>
      {props.code ? <Code code={props.code} title={props.codeTitle ?? 'The code'} /> : null}
    </section>
  );
}

export function PageHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      <p>{children}</p>
    </header>
  );
}
