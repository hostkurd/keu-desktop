import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; title: string; text: string; reload: string; compact?: boolean };
type State = { error: Error | null };

/**
 * Catches a crash in one screen so the rest of the app keeps working, and
 * shows what went wrong instead of an empty window.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen crashed', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash" role="alert" style={this.props.compact ? undefined : { height: 'calc(100vh / var(--zoom, 1))' }}>
        <div className="crash-box">
          <b>{this.props.title}</b>
          <span className="muted">{this.props.text}</span>
          <code className="ltr">{error.message}</code>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn" onClick={() => this.setState({ error: null })}>{this.props.reload}</button>
            <button type="button" className="btn primary" onClick={() => window.location.reload()}>⟳ {this.props.reload} (F5)</button>
          </div>
        </div>
      </div>
    );
  }
}
