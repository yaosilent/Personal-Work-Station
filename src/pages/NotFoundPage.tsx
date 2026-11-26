import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { EmptyState } from '@/components/ui/StatusBadge'

export function NotFoundPage() {
  return (
    <section className="card card-pad" style={{ marginTop: 24 }}>
      <h1 className="sr-only">页面不存在</h1>
      <EmptyState
        icon={Compass}
        title="这个页面不存在"
        text="地址可能写错了，或者功能还没接入。回到今日工作台继续。"
        action={
          <Link to="/" className="btn btn-primary btn-sm">
            回到今日
          </Link>
        }
      />
    </section>
  )
}
