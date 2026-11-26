import { db } from '@/db/db'
import { createId } from '@/db/id'
import type { MetaRecord } from '@/types/domain'

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const record = await db.syncMeta.get(key)
  return record ? (record.value as T) : fallback
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const record: MetaRecord = { key, value, updatedAt: Date.now() }
  await db.syncMeta.put(record)
}

/** 设备 ID 是后续增量同步与冲突检测的基础，首次访问时生成。 */
export async function getDeviceId(): Promise<string> {
  const existing = await getMeta<string | null>('deviceId', null)
  if (existing) return existing
  const deviceId = createId('dev')
  await setMeta('deviceId', deviceId)
  return deviceId
}
