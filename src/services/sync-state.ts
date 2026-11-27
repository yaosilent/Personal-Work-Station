/**
 * 增量同步的本机状态：公共基线、对端导出游标、已合并序列。
 *
 * 约定：
 * - `sync.baseChecksum` 是两台设备都认可的公共基线校验和；
 * - `sync.peers[deviceId].exportedSeq` 是本机对某个对端已经导出到的本机 seq；
 * - `sync.lastMergedSeq[deviceId]` 是从某个对端已经应用到的对方 seq；
 * - `sync.baselineDirty` 表示本机发生了「不经过 changeLog」的写入
 *   （恢复、示例重置、清空、合并后清理悬空引用等），下次导出必须强制 snapshot。
 *
 * 基线校验和只覆盖可同步数据：排除 changeLog、syncMeta 与设备本地 settings，
 * 并对表名、记录主键、对象键做规范化排序，避免键顺序造成假不一致。
 */
import type { Transaction } from 'dexie'
import { getMeta } from '@/db/repositories/meta'
import { sha256Hex } from '@/utils/sha256'
import type { MetaRecord } from '@/types/domain'

/**
 * settings 表里参与跨设备同步的键。
 * - 默认专注时长：两端保持一致；
 * - AI 记忆：用户写作的长期偏好，属于可迁移数据。
 * 其余 ai.*（provider/Base URL/模型）与 backup.* 都是设备本地状态。
 */
export const SYNCED_SETTING_KEYS = new Set<string>([
  'preferences.defaultFocusMinutes',
  'ai.memory',
])

/** 这些表只属于单台设备，永远不参与跨设备比对或导出。 */
export const SYNC_EXCLUDED_TABLES = new Set(['changeLog', 'syncMeta'])

export const SYNC_META_KEYS = {
  baseChecksum: 'sync.baseChecksum',
  baselineDirty: 'sync.baselineDirty',
  peers: 'sync.peers',
  lastMergedSeq: 'sync.lastMergedSeq',
  target: 'sync.lastMergedDevice',
} as const

export interface PeerSyncState {
  /** 本机对这台设备已经导出到的本机 seq。 */
  exportedSeq: number
}

export type PeerSyncStates = Record<string, PeerSyncState>
export type SeqMap = Record<string, number>

export interface SyncState {
  baseChecksum: string | null
  dirty: boolean
  peers: PeerSyncStates
  lastMergedSeq: SeqMap
  targetDeviceId: string
}

/** 稳定序列化：对象键排序，数组保持顺序，供校验和比较。 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * 快照校验和：实体名排序、记录按主键排序、对象键排序后做 SHA-256。
 * `records` 必须是已经排除 changeLog / syncMeta / 设备本地 settings 的数据。
 */
export function checksumRecords(records: Record<string, Record<string, unknown>>): string {
  const payload = Object.keys(records)
    .sort()
    .map((entity) => [
      entity,
      Object.keys(records[entity])
        .sort()
        .map((id) => records[entity][id]),
    ])
  return sha256Hex(canonicalJson(payload))
}

export async function readSyncState(): Promise<SyncState> {
  const [baseChecksum, dirty, peers, lastMergedSeq, targetDeviceId] = await Promise.all([
    getMeta<string | null>(SYNC_META_KEYS.baseChecksum, null),
    getMeta<boolean>(SYNC_META_KEYS.baselineDirty, false),
    getMeta<PeerSyncStates>(SYNC_META_KEYS.peers, {}),
    getMeta<SeqMap>(SYNC_META_KEYS.lastMergedSeq, {}),
    getMeta<string>(SYNC_META_KEYS.target, ''),
  ])
  return {
    baseChecksum: typeof baseChecksum === 'string' ? baseChecksum : null,
    dirty: dirty === true,
    peers: peers ?? {},
    lastMergedSeq: lastMergedSeq ?? {},
    targetDeviceId: typeof targetDeviceId === 'string' ? targetDeviceId : '',
  }
}

/**
 * 标记本机基线失效并清空导出窗口。
 * 下次导出会强制 snapshot；对端游标清空后，恢复后的第一次导出不会再假装是增量。
 */
export async function invalidateSyncBaselineInTx(tx: Transaction): Promise<void> {
  const meta = tx.table<MetaRecord, string>('syncMeta')
  const now = Date.now()
  await meta.put({ key: SYNC_META_KEYS.baselineDirty, value: true, updatedAt: now })
  await meta.put({ key: SYNC_META_KEYS.peers, value: {}, updatedAt: now })
  await meta.put({ key: SYNC_META_KEYS.baseChecksum, value: null, updatedAt: now })
}