import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/** 兜底错误页：任何渲染异常都不该让用户面对空白屏。 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[study-desk] render error', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="content" style={{ maxWidth: 560, margin: '0 auto', paddingTop: 80 }}>
        <div className="card card-pad">
          <p className="eyebrow">出错了</p>
          <h1 className="page-title" style={{ marginTop: 8 }}>
            页面没能正常显示
          </h1>
          <p className="soft" style={{ marginTop: 10 }}>
            本地数据没有丢失。可以先刷新页面；如果反复出现，请到“我的”导出数据备份。
          </p>
          <pre
            className="mono"
            style={{
              marginTop: 14,
              padding: 12,
              borderRadius: 10,
              background: 'var(--surface-soft)',
              fontSize: 12,
              overflowX: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {this.state.error.message}
          </pre>
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: 16 }}
            onClick={() => window.location.reload()}
          >
            刷新页面
          </button>
        </div>
      </div>
    )
  }
}
