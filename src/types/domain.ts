/** 本地日期键：YYYY-MM-DD（按用户本地时区，不做 UTC 转换） */
export type ISODate = string
export type ID = string

export interface BaseRecord {
  id: ID
  createdAt: number
  updatedAt: number
  /** 软删除时间；非空表示已归档，不物理删除 */
  deletedAt: number | null
}

/* ------------------------------------------------------------------ */
/* 科目 / 知识点                                                        */
/* ------------------------------------------------------------------ */

export interface Subject extends BaseRecord {
  name: string
  /** 十六进制色值，仅用于视觉区分，不参与业务判断 */
  color: string
  description: string
  order: number
}

export type KnowledgeStatus = 'not_started' | 'learning' | 'consolidating' | 'mastered'

/**
 * 大纲只保留三层：科目 → 大章节 → 小章节。
 * 小章节即学习单元；`legacy` 仅用于 v4 之前的深层节点，不参与新建父级候选。
 */
export type KnowledgeLevel = 'chapter' | 'section' | 'legacy'

/** 来源只用于展示与审计，不参与业务判断。 */
export type KnowledgeSource = 'manual' | 'outline' | 'ai'

export interface KnowledgeNode extends BaseRecord {
  subjectId: ID
  parentId: ID | null
  title: string
  summary: string
  goal: string
  tags: string[]
  status: KnowledgeStatus
  notes: string
  order: number
  /** 新数据只有 chapter / section；legacy 表示旧深层节点（只读层级）。 */
  level: KnowledgeLevel
  source: KnowledgeSource
}

/* ------------------------------------------------------------------ */
/* 掌握度评估（只追加，不软删、不更新）                                  */
/* ------------------------------------------------------------------ */

export type MasterySource = 'manual' | 'ai-confirmed' | 'evidence'
export type MasteryConfidence = 'low' | 'medium' | 'high'

/** 评估当时的证据快照，避免以后回看时数字漂移。 */
export interface MasteryEvidenceSnapshot {
  attempts: number
  correct: number
  correctRate: number | null
  wrongQuestionCount: number
  lastReviewedAt: number | null
}

export interface MasteryAssessment {
  id: ID
  knowledgeId: ID
  fromStatus: KnowledgeStatus
  toStatus: KnowledgeStatus
  source: MasterySource
  /** 用户确认的理由或 AI 给的一句话依据；manual 可为空。 */
  rationale: string
  evidence: MasteryEvidenceSnapshot | null
  /** AI 参与时记录模型与是否 Mock，便于区分。 */
  ai: { isMock: boolean; model: string; confidence: MasteryConfidence } | null
  createdAt: number
}

/* ------------------------------------------------------------------ */
/* 计划 / 任务                                                          */
/* ------------------------------------------------------------------ */

export type TaskStatus = 'todo' | 'doing' | 'done' | 'cancelled'
export type TaskPriority = 'low' | 'medium' | 'high'
export type TaskSource = 'manual' | 'markdown' | 'ai'

export interface Task extends BaseRecord {
  title: string
  description: string
  subjectId: ID | null
  /** 计划日期；null 表示未安排 */
  date: ISODate | null
  startTime: string | null
  estimatedMinutes: number | null
  priority: TaskPriority
  status: TaskStatus
  source: TaskSource
  /** 多对多关联：通过 Dexie multiEntry 索引实现，等价于关系表 */
  knowledgeIds: ID[]
  completedAt: number | null
  completionNote: string
}

/** 一次 Markdown 导入的原始快照，便于回溯与重新导入。 */
export interface Plan extends BaseRecord {
  title: string
  sourceName: string
  rawText: string
  importedAt: number
  taskIds: ID[]
}

/* ------------------------------------------------------------------ */
/* 专注会话                                                             */
/* ------------------------------------------------------------------ */

export type FocusSessionStatus = 'running' | 'paused' | 'completed' | 'abandoned'

/** 一段连续专注区间；用于把跨午夜会话精确拆到不同日期。 */
export interface FocusSegment {
  start: number
  end: number
}

export interface StudySession extends BaseRecord {
  taskId: ID | null
  subjectId: ID | null
  knowledgeIds: ID[]
  status: FocusSessionStatus
  targetSeconds: number
  /** 已累计的秒数（暂停时结算，运行中不含当前区间） */
  accumulatedSeconds: number
  startedAt: number
  lastResumedAt: number | null
  pausedAt: number | null
  endedAt: number | null
  /** 结束时的实际总秒数 */
  elapsedSeconds: number
  /** 已完成的连续区间；旧记录可能缺失，缺失时退回时间戳近似 */
  segments?: FocusSegment[]
  note: string
}

/* ------------------------------------------------------------------ */
/* 题目 / 答题 / 复习（数据表已就位，UI 在里程碑 4 接入）                 */
/* ------------------------------------------------------------------ */

export type ErrorType =
  'concept' | 'principle' | 'implementation' | 'reading' | 'calculation' | 'other'

export interface Question extends BaseRecord {
  subjectId: ID | null
  knowledgeIds: ID[]
  content: string
  userAnswer: string
  correctAnswer: string
  explanation: string
  errorType: ErrorType
  source: string
  imageIds: string[]
}

export interface Attempt {
  id: ID
  questionId: ID
  answer: string
  isCorrect: boolean | null
  durationSeconds: number | null
  createdAt: number
}

export type ReviewTargetType = 'knowledge' | 'question'
export type ReviewStatus = 'pending' | 'done' | 'suspended'

export interface ReviewItem extends BaseRecord {
  targetType: ReviewTargetType
  targetId: ID
  dueDate: ISODate
  intervalDays: number
  lastReviewedAt: number | null
  status: ReviewStatus
}

export interface ReviewLog {
  id: ID
  reviewItemId: ID
  result: 'hard' | 'ok' | 'easy'
  reviewedAt: number
  note: string
}

/* ------------------------------------------------------------------ */
/* 资料 / 收集箱 / 系统元数据                                           */
/* ------------------------------------------------------------------ */

export interface Material extends BaseRecord {
  subjectId: ID | null
  title: string
  kind: 'note' | 'image' | 'pdf' | 'link'
  text: string
  url: string
}

export type InboxCategory = 'task' | 'question' | 'material' | 'idea'

export interface InboxItem {
  id: ID
  text: string
  category: InboxCategory
  subjectId: ID | null
  knowledgeId: ID | null
  createdAt: number
  processedAt: number | null
}

export interface SettingRecord {
  key: string
  value: unknown
  updatedAt: number
}

export interface MetaRecord {
  key: string
  value: unknown
  updatedAt: number
}

export type ChangeAction = 'create' | 'update' | 'delete'

/**
 * 变更指针：只记录「哪台设备第几次改了哪个实体」，不存整条 payload。
 * 同步时再按 entity + entityId 读取对应 id 的当前版本。
 */
export interface ChangeLogEntry {
  id: ID
  deviceId: string
  /** 同设备内单调递增，由 syncMeta.deviceSeq 在事务内分配 */
  seq: number
  entity: string
  entityId: ID
  op: ChangeAction
  changedAt: number
  schemaVersion: number
}
