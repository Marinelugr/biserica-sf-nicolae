import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { withSizes } from '@/lib/sign/assets.server'
import { prisma } from '@/lib/prisma'
import { attachGallery } from '@/lib/content/gallery.server'
import { ContentError } from '@/lib/content/errors'

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const entityType = searchParams.get('entityType')
  const entityId = searchParams.get('entityId')

  if (!entityType || !entityId) {
    return NextResponse.json({ error: 'entityType și entityId sunt obligatorii' }, { status: 400 })
  }

  const items = await prisma.mediaItem.findMany({
    where: { entityType, entityId },
    orderBy: { order: 'asc' },
  })
  return NextResponse.json(items)
}

// Legare în bloc a pozelor „în așteptare” (formular nou, salvat abia acum). Validarea e în
// src/lib/content/gallery.server.ts (comună cu aplicația de pe telefon).
async function attachMany(body: { items: unknown; entityType?: unknown; entityId?: unknown }) {
  try {
    const count = await attachGallery(body.items, body.entityType, body.entityId)
    return NextResponse.json({ count }, { status: 201 })
  } catch (err) {
    if (err instanceof ContentError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  const body = await req.json()
  if (body && 'items' in body) return attachMany(body)

  const { url, thumbnailUrl, caption, order, entityType, entityId } = body
  if (!url || !entityType || !entityId) {
    return NextResponse.json({ error: 'url, entityType și entityId sunt obligatorii' }, { status: 400 })
  }

  const [{ width, height }] = await withSizes<{ url: string; width?: number | null; height?: number | null }>([{ url }])
  const item = await prisma.mediaItem.create({
    data: { url, ...(width && height ? { width, height } : {}), thumbnailUrl: thumbnailUrl || null, caption: caption || null, order: order ?? 0, entityType, entityId },
  })
  return NextResponse.json(item, { status: 201 })
}

export async function PUT(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  const { items } = await req.json()
  if (!Array.isArray(items)) {
    return NextResponse.json({ error: 'items trebuie să fie un array' }, { status: 400 })
  }

  await Promise.all(
    items.map((item: { id: string; caption?: string; order: number }) =>
      prisma.mediaItem.update({
        where: { id: item.id },
        data: { caption: item.caption ?? null, order: item.order },
      })
    )
  )
  return NextResponse.json({ ok: true })
}
