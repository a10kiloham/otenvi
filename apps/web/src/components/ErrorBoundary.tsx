import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router';

interface Props { children: ReactNode; /** change to reset after a crash (e.g. the route path) */ resetKey?: string }
interface State { error: Error | null }

/**
 * Last line of defence: a render error in one page shows a readable message with a way out
 * instead of a blank screen. Resets when `resetKey` (the current path) changes.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Page crashed', error, info.componentStack); }
  componentDidUpdate(prev: Props) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <h1>This page hit an error</h1>
        <div className="error-box" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{this.state.error.message}</div>
        <p className="muted small">The data is safe; this is a display problem. Reloading usually helps — if it keeps happening, copy the message above.</p>
        <div className="row">
          <button className="primary" onClick={() => this.setState({ error: null })}>Try again</button>
          <button onClick={() => location.reload()}>Reload</button>
          <Link to="/" className="btn">Search</Link>
          <Link to="/containers" className="btn">Containers</Link>
        </div>
      </div>
    );
  }
}
