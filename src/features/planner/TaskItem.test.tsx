import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskItem } from '@/features/planner/TaskItem'
import type { KnowledgeNode, Subject, Task } from '@/types/domain'

const task: Task = {
  id: 'task_1',
  title: '复习二叉树遍历',
  description: '前序 / 中序 / 后序',
  subjectId: 'sub_1',
  date: '2026-11-26',
  startTime: '09:00',
  estimatedMinutes: 60,
  priority: 'high',
  status: 'todo',
  source: 'markdown',
  knowledgeIds: ['kn_1', 'kn_2', 'kn_3'],
  completedAt: null,
  completionNote: '',
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
}

const subject: Subject = {
  id: 'sub_1',
  name: '数据结构',
  color: '#2f5d50',
  description: '',
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
}

const node = (id: string, title: string): KnowledgeNode => ({
  id,
  subjectId: 'sub_1',
  parentId: null,
  title,
  summary: '',
  goal: '',
  tags: [],
  status: 'learning',
  notes: '',
  order: 0,
  level: 'section',
  source: 'manual',
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
})

afterEach(cleanup)

describe('TaskItem', () => {
  it('shows task metadata and keeps at most two knowledge chips', () => {
    render(
      <TaskItem
        task={task}
        subject={subject}
        knowledgeNodes={[node('kn_1', '遍历'), node('kn_2', '递归'), node('kn_3', '非递归')]}
        onToggle={() => undefined}
      />,
    )

    expect(screen.getByText('复习二叉树遍历')).toBeInTheDocument()
    expect(screen.getByText('数据结构')).toBeInTheDocument()
    expect(screen.getByText('导入')).toBeInTheDocument()
    expect(screen.getByText('遍历')).toBeInTheDocument()
    expect(screen.getByText('递归')).toBeInTheDocument()
    expect(screen.getByText('+1 知识点')).toBeInTheDocument()
    expect(screen.queryByText('非递归')).not.toBeInTheDocument()
  })

  it('reports toggle, edit, and delete through callbacks', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    render(<TaskItem task={task} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} />)

    await user.click(screen.getByRole('checkbox'))
    expect(onToggle).toHaveBeenCalledWith(task)

    await user.click(screen.getByRole('button', { name: '编辑“复习二叉树遍历”' }))
    expect(onEdit).toHaveBeenCalledWith(task)

    await user.click(screen.getByRole('button', { name: '删除“复习二叉树遍历”' }))
    expect(onDelete).toHaveBeenCalledWith(task)
  })

  it('marks a finished task as checked and struck through', () => {
    render(<TaskItem task={{ ...task, status: 'done' }} onToggle={() => undefined} />)

    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('checkbox')).toHaveAccessibleName('将“复习二叉树遍历”标记为未完成')
    expect(screen.getByText('复习二叉树遍历').closest('li')).toHaveClass('done')
  })
})
