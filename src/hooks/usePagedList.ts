import { useCallback, useState } from 'react'

/**
 * 简单分页：默认只渲染前 pageSize 条，点击“加载更多”再追加。
 * 用 resetKey（例如日期）在切换上下文时自动回到第一页，避免 effect 重置 state。
 */
export function usePagedList<T>(
  items: readonly T[],
  pageSize = 100,
  resetKey: string | number = '',
) {
  const [state, setState] = useState({ key: resetKey, count: pageSize })
  const count = state.key === resetKey ? state.count : pageSize
  const visible = items.slice(0, count)
  const hasMore = items.length > visible.length

  const showMore = useCallback(() => {
    setState((current) => ({
      key: resetKey,
      count: (current.key === resetKey ? current.count : pageSize) + pageSize,
    }))
  }, [pageSize, resetKey])

  return { visible, hasMore, showMore, total: items.length }
}