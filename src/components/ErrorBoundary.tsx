import { Component, type ErrorInfo, type ReactNode } from 'react'
import Icon from './Icon'
import { reportError } from '../lib/telemetry'

interface Props { children: ReactNode }
interface State { hasError: boolean }

/** Catches render errors so one bad row/data value cannot blank the whole app. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(error, {
      source: 'react-error-boundary',
      route: typeof location !== 'undefined' ? location.pathname : '/',
      componentStack: info.componentStack ?? undefined,
    })
  }

  render() {
    if (this.state.hasError) {
      return (
        <section role="alert" className="rb-state rb-state--error">
          <span className="rb-state__icon" aria-hidden="true"><Icon name="alert" size={26} /></span>
          <h2 className="rb-state__title">Something went wrong</h2>
          <p className="rb-state__body">
            An unexpected error occurred while showing this page.
          </p>
          <button
            type="button"
            className="rb-btn"
            onClick={() => this.setState({ hasError: false })}
          >
            Try again
          </button>
        </section>
      )
    }
    return this.props.children
  }
}
