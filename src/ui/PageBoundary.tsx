import { Component, type ReactNode } from 'react';
import { Notice } from './Notice';

/** Keeps one page's crash (a failed chunk load, a library error) from taking the whole sample down. */
export class PageBoundary extends Component<{ children: ReactNode; resetKey: string }, { message: string | null; key: string }> {
  state = { message: null as string | null, key: this.props.resetKey };
  static getDerivedStateFromError(e: unknown) {
    return { message: e instanceof Error ? e.message : String(e) };
  }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { key: string }) {
    return props.resetKey !== state.key ? { message: null, key: props.resetKey } : null;
  }
  render() {
    if (!this.state.message) return this.props.children;
    return (
      <Notice tone="error">
        <p>
          <strong>This page failed to load.</strong> {this.state.message}
        </p>
        <p>Reload to try again. The other steps still work.</p>
      </Notice>
    );
  }
}
