import { Component } from 'react';

/**
 * Keeps an unexpected render error in one part of the console from blanking
 * the whole app. Passing `resetKey` clears the boundary when its subject changes.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    // Surface the failure for debugging without tearing down the page.
    console.error('Obscura view error:', error);
  }

  componentDidUpdate(previousProps) {
    if (this.state.error && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      if (this.props.fallback !== undefined) return this.props.fallback;
      return (
        <div className="app-error" role="alert" data-testid="app-error">
          <span className="eyebrow">Something went wrong</span>
          <h2>This view could not be displayed.</h2>
          <p>
            The rest of Obscura is still available. Reload the page, or start a new assessment if
            the problem continues.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => window.location.reload()}
          >
            Reload Obscura
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
