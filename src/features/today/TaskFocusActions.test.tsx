import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskFocusActions } from '@/features/today/TaskFocusActions'
import type { KnowledgeNode, Task } from '@/types/domain'

const task: Task = {
  id: 'task_1',
  title: '复习二叉树遍历',
  description: '',
  subjectId: 'sub_1',
  date: '2026-11-27',
  startTime: null,
  estimatedMinutes: 25,
  priority: 'medium',
  status: 'todo',
  source: 'manual',
  knowledgeIds: ['kn_1'],
  completedAt: null,
  completionNote: '',
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
}

const node: KnowledgeNode = {
  id: 'kn_1',
  subjectId: 'sub_1',
  parentId: null,
  title: '中序遍历',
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
}

const baseProps = {
  task,
  knowledgeNodes: [node],
  todaySeconds: 300,
  busy: false,
  onStart: vi.fn(),
  onPause: vi.fn(),
  onResume: vi.fn(),
  onFinish: vi.fn(),
  onUpdateKnowledge: vi.fn(),
  onAddQuestion: vi.fn(),
}

function renderActions(state: 'idle' | 'blocked' | 'running' | 'paused') {
  return render(
    <MemoryRouter>
      <TaskFocusActions {...baseProps} state={state} />
    </MemoryRouter>,
  )
}

afterEach(cleanup)

describe('TaskFocusActions', () => {
  it('shows today minutes and knowledge status, and starts timing from the entry', async () => {
    const user = userEvent.setup()
    renderActions('idle')

    expect(screen.getByText('今日 5 分钟')).toBeInTheDocument()
    expect(screen.getByText('中序遍历')).toBeInTheDocument()
    expect(screen.getByText('学习中')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /开始/ }))
    expect(baseProps.onStart).toHaveBeenCalledWith(task)
  })

  it('blocks a second concurrent session instead of starting', () => {
    renderActions('blocked')

    expect(screen.getByRole('button', { name: /开始/ })).toBeDisabled()
    expect(screen.getByText(/已有进行中的专注会话/)).toBeInTheDocument()
  })

  it('pauses and finishes the running session', async () => {
    const user = userEvent.setup()
    renderActions('running')

    expect(screen.getByText('进行中')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /暂停/ }))
    expect(baseProps.onPause).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: /结束并记录/ }))
    expect(baseProps.onFinish).toHaveBeenCalledTimes(1)
  })

  it('resumes a paused session', async () => {
    const user = userEvent.setup()
    renderActions('paused')

    expect(screen.getByText('已暂停')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /继续/ }))
    expect(baseProps.onResume).toHaveBeenCalledTimes(1)
  })

  it('opens knowledge update and mistake capture from the entry', async () => {
    const user = userEvent.setup()
    renderActions('idle')

    await user.click(screen.getByRole('button', { name: /更新知识/ }))
    expect(baseProps.onUpdateKnowledge).toHaveBeenCalledWith(task)
    await user.click(screen.getByRole('button', { name: /录错题/ }))
    expect(baseProps.onAddQuestion).toHaveBeenCalledWith(task)
  })
})