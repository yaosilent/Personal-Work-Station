import { db } from '@/db/db'
import { createId } from '@/db/id'
import { SETTING_KEYS } from '@/db/repositories/settings'
import { invalidateSyncBaselineInTx } from '@/services/sync-state'
import { AppError } from '@/utils/errors'
import { addDaysKey, parseDateKey, todayKey } from '@/utils/date'
import type { KnowledgeNode, KnowledgeStatus, StudySession, Subject, Task } from '@/types/domain'

export interface DemoSeedResult {
  subjects: number
  knowledgeNodes: number
  tasks: number
  sessions: number
}

/** 是否已有用户数据；用于示例数据载入前的确认。 */
export async function hasAnyData(): Promise<boolean> {
  const [subjects, nodes, tasks] = await Promise.all([
    db.subjects.count(),
    db.knowledgeNodes.count(),
    db.tasks.count(),
  ])
  return subjects + nodes + tasks > 0
}

/**
 * 显式载入示例数据（不做任何自动写入）。
 * 默认只在空数据时允许；resetToDemoData 用于“重置为演示数据”。
 */
export async function seedDemoData(options: { force?: boolean } = {}): Promise<DemoSeedResult> {
  const { force = false } = options
  return db.transaction('rw', db.tables, async (tx) => {
    if (!force && (await hasAnyData())) {
      throw new AppError('本地已有数据，示例数据只能在空数据状态下载入')
    }
    if (force) {
      await Promise.all(db.tables.map((table) => table.clear()))
    }

    const now = Date.now()
    const today = todayKey()
    const yesterday = addDaysKey(today, -1)
    const tomorrow = addDaysKey(today, +1)

    const subjects: Subject[] = [
      { name: '数据结构', color: '#2f5d50', description: '408 统考核心科目' },
      { name: '计算机网络', color: '#3a5f8a', description: '408 统考核心科目' },
      { name: '操作系统', color: '#8a5a3a', description: '408 统考核心科目' },
      { name: '数学一', color: '#6b4f8a', description: '高等数学 / 线代 / 概率' },
      { name: '英语一', color: '#6f7a2f', description: '阅读与作文' },
    ].map((item, index) => ({
      id: createId('sub'),
      name: item.name,
      color: item.color,
      description: item.description,
      order: index,
      createdAt: now + index,
      updatedAt: now + index,
      deletedAt: null,
    }))

    const [ds, network, os] = subjects

    interface NodeSeed {
      key: string
      parentKey: string | null
      subjectId: string
      title: string
      summary?: string
      status?: KnowledgeStatus
    }

    // 父节点必须出现在子节点之前，便于一次性建立 id 映射。
    const nodeSeeds: NodeSeed[] = [
      { key: 'linear', parentKey: null, subjectId: ds.id, title: '线性表', status: 'learning' },
      { key: 'seq', parentKey: 'linear', subjectId: ds.id, title: '顺序表' },
      { key: 'linked', parentKey: 'linear', subjectId: ds.id, title: '链表' },
      { key: 'tree', parentKey: null, subjectId: ds.id, title: '树', status: 'learning' },
      { key: 'btree-basic', parentKey: 'tree', subjectId: ds.id, title: '二叉树基本概念' },
      {
        key: 'traverse',
        parentKey: 'tree',
        subjectId: ds.id,
        title: '二叉树遍历',
        summary: '前序、中序、后序与层序遍历，能手写递归与非递归实现。',
        status: 'consolidating',
      },
      { key: 'preorder', parentKey: 'traverse', subjectId: ds.id, title: '前序遍历' },
      { key: 'inorder', parentKey: 'traverse', subjectId: ds.id, title: '中序遍历' },
      { key: 'postorder', parentKey: 'traverse', subjectId: ds.id, title: '后序遍历' },
      { key: 'bst', parentKey: 'tree', subjectId: ds.id, title: '二叉搜索树' },
      { key: 'graph', parentKey: null, subjectId: ds.id, title: '图' },
      { key: 'sort', parentKey: null, subjectId: ds.id, title: '查找与排序' },
      {
        key: 'transport',
        parentKey: null,
        subjectId: network.id,
        title: '传输层',
        status: 'learning',
      },
      {
        key: 'tcp',
        parentKey: 'transport',
        subjectId: network.id,
        title: 'TCP 可靠传输',
        summary: '序号、确认、重传与滑动窗口。',
        status: 'learning',
      },
      { key: 'congestion', parentKey: 'transport', subjectId: network.id, title: '拥塞控制' },
      {
        key: 'process',
        parentKey: null,
        subjectId: os.id,
        title: '进程管理',
        status: 'not_started',
      },
      {
        key: 'schedule',
        parentKey: 'process',
        subjectId: os.id,
        title: '进程调度',
        summary: 'FCFS、SJF、优先级、时间片轮转。',
      },
      { key: 'calculus', parentKey: null, subjectId: subjects[3].id, title: '高等数学' },
      {
        key: 'limit',
        parentKey: 'calculus',
        subjectId: subjects[3].id,
        title: '极限',
        summary: '数列极限、函数极限、等价无穷小。',
        status: 'learning',
      },
    ]

    const nodeIdByKey = new Map<string, string>()
    const nodes: KnowledgeNode[] = nodeSeeds.map((seed, index) => {
      const id = createId('kn')
      nodeIdByKey.set(seed.key, id)
      return {
        id,
        subjectId: seed.subjectId,
        parentId: seed.parentKey ? (nodeIdByKey.get(seed.parentKey) ?? null) : null,
        title: seed.title,
        summary: seed.summary ?? '',
        goal: '',
        tags: [],
        status: seed.status ?? 'not_started',
        notes: '',
        order: index,
        level: seed.parentKey ? 'section' : 'chapter',
        source: 'manual',
        createdAt: now + 10 + index,
        updatedAt: now + 10 + index,
        deletedAt: null,
      }
    })

    const nodeId = (key: string): string => nodeIdByKey.get(key) ?? ''

    const taskSeeds: Array<Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>> = [
      {
        title: '复习二叉树遍历',
        description: '手写前序 / 中序 / 后序递归实现，再补非递归版本。',
        subjectId: ds.id,
        date: today,
        startTime: '09:00',
        estimatedMinutes: 60,
        priority: 'high',
        status: 'done',
        source: 'manual',
        knowledgeIds: [nodeId('traverse')],
        completedAt: now - 60 * 60 * 1000,
        completionNote: '',
      },
      {
        title: '完成二叉搜索树习题',
        description: '重点练习删除节点的三种情况。',
        subjectId: ds.id,
        date: today,
        startTime: '14:00',
        estimatedMinutes: 40,
        priority: 'medium',
        status: 'todo',
        source: 'manual',
        knowledgeIds: [nodeId('bst')],
        completedAt: null,
        completionNote: '',
      },
      {
        title: '复习 TCP 可靠传输',
        description: '串联停止等待、后退 N 帧与选择重传。',
        subjectId: network.id,
        date: today,
        startTime: '19:30',
        estimatedMinutes: 50,
        priority: 'high',
        status: 'todo',
        source: 'manual',
        knowledgeIds: [nodeId('tcp')],
        completedAt: null,
        completionNote: '',
      },
      {
        title: '英语阅读真题 2 篇',
        description: '限时 35 分钟，复盘错题定位。',
        subjectId: subjects[4].id,
        date: tomorrow,
        startTime: null,
        estimatedMinutes: 45,
        priority: 'low',
        status: 'todo',
        source: 'manual',
        knowledgeIds: [],
        completedAt: null,
        completionNote: '',
      },
      {
        title: '整理进程调度笔记',
        description: '对比 FCFS、SJF、RR 的优缺点与计算题模板。',
        subjectId: os.id,
        date: yesterday,
        startTime: null,
        estimatedMinutes: 45,
        priority: 'medium',
        status: 'todo',
        source: 'manual',
        knowledgeIds: [nodeId('schedule')],
        completedAt: null,
        completionNote: '',
      },
    ]

    const tasks: Task[] = taskSeeds.map((seed, index) => ({
      ...seed,
      id: createId('task'),
      createdAt: now + 100 + index,
      updatedAt: now + 100 + index,
      deletedAt: null,
    }))

    const completedTask = tasks[0]
    const todayStart = parseDateKey(today).setHours(9, 0, 0, 0)
    const yesterdayStart = parseDateKey(yesterday).setHours(20, 0, 0, 0)

    const sessions: StudySession[] = [
      {
        id: createId('focus'),
        taskId: completedTask.id,
        subjectId: ds.id,
        knowledgeIds: [nodeId('traverse')],
        status: 'completed',
        targetSeconds: 25 * 60,
        accumulatedSeconds: 25 * 60,
        startedAt: todayStart,
        lastResumedAt: null,
        pausedAt: null,
        endedAt: todayStart + 25 * 60 * 1000,
        elapsedSeconds: 25 * 60,
        note: '',
        createdAt: todayStart,
        updatedAt: todayStart + 25 * 60 * 1000,
        deletedAt: null,
      },
      {
        id: createId('focus'),
        taskId: null,
        subjectId: network.id,
        knowledgeIds: [nodeId('tcp')],
        status: 'completed',
        targetSeconds: 45 * 60,
        accumulatedSeconds: 45 * 60,
        startedAt: yesterdayStart,
        lastResumedAt: null,
        pausedAt: null,
        endedAt: yesterdayStart + 45 * 60 * 1000,
        elapsedSeconds: 45 * 60,
        note: '',
        createdAt: yesterdayStart,
        updatedAt: yesterdayStart + 45 * 60 * 1000,
        deletedAt: null,
      },
    ]

    await db.subjects.bulkAdd(subjects)
    await db.knowledgeNodes.bulkAdd(nodes)
    await db.tasks.bulkAdd(tasks)
    await db.studySessions.bulkAdd(sessions)
    await db.settings.put({
      key: SETTING_KEYS.defaultFocusMinutes,
      value: 25,
      updatedAt: now,
    })
    await db.syncMeta.put({ key: 'demo.seededAt', value: now, updatedAt: now })
    // 示例数据是整表写入，不经过 changeLog：基线失效，下次导出强制 snapshot。
    await invalidateSyncBaselineInTx(tx)

    return {
      subjects: subjects.length,
      knowledgeNodes: nodes.length,
      tasks: tasks.length,
      sessions: sessions.length,
    }
  })
}

export async function resetToDemoData(): Promise<DemoSeedResult> {
  return seedDemoData({ force: true })
}

export async function clearAllUserData(): Promise<void> {
  await db.transaction('rw', db.tables, async (tx) => {
    await Promise.all(db.tables.map((table) => table.clear()))
    await invalidateSyncBaselineInTx(tx)
  })
}
