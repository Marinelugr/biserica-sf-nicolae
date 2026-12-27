import { prisma } from '@/lib/prisma'
import { DEFAULT_SIGN_SETTINGS, sanitizeSignSettings, type SignSettings } from './collections'

const KEY = 'semn-poze'

export async function readSignSettings(): Promise<SignSettings> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } })
  if (!row) return DEFAULT_SIGN_SETTINGS
  try { return sanitizeSignSettings(JSON.parse(row.value)) } catch { return DEFAULT_SIGN_SETTINGS }
}

export async function writeSignSettings(input: unknown): Promise<SignSettings> {
  const value = sanitizeSignSettings(input)
  await prisma.setting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(value) }, create: { key: KEY, value: JSON.stringify(value) } })
  return value
}
