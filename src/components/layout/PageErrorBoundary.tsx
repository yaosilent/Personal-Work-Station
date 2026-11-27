import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { RotateCcw } from 'lucide-react'
import { isAppError } from '@/utils/errors'

interface Props {
  children: ReactNode
  title?: string
}

interface State {
  error: Error | null
  attempt: number
}

/**
 * 路由级错误边界：Dexie 的 useLiveQuery 在查询失败时会在渲染期抛错。
 * 这里提供「重试」（重新挂载并重新查询）与「回到今日」，避免整页白屏。
 */
export class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[study-desk] page query error', error, info.componentStack)
  }

  private retry = () => {
    this.setState((state) => ({ error: null, attempt: state.attempt + 1 }))
  }

  render() {
    const { error, attempt } = this.state
    if (!error) return <Fragment key={attempt}>{this.props.children}</Fragment>

    return (
      <section className="card card-pad" role="alert" style={{ marginTop: 24 }}>
        <p className="eyebrow">读取失败</p>
        <h1 className="page-title" style={{ marginTop: 8 }}>
          {this.props.title ?? '这一页没能读到本地数据'}
        </h1>
        <p className="soft" style={{ marginTop: 10 }}>
          数据仍保存在本机，不会因为这次失败被清空。可以重试；如果反复失败，先回到今日并导出备份。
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
          {isAppError(error) ? error.message : '本地数据库暂时不可用'}
        </pre>
        <div className="row" style={{ gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={this.retry}>
            <RotateCcw aria-hidden="true" />
            重试
          </button>
          <Link to="/" className="btn btn-ghost" onClick={this.retry}>
            回到今日
          </Link>
        </div>
      </section>
    )
  }
}