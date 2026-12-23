import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { createAnunt } from '@/lib/content/anunturi.server'
import { ContentError } from '@/lib/content/errors'

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })
  const anunturi = await prisma.anunt.findMany({
    orderBy: [{ dataStart: 'desc' }, { createdAt: 'desc' }],
  })
  return NextResponse.json(anunturi)
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  try {
    return NextResponse.json(await createAnunt(await req.json()), { status: 201 })
  } catch (err) {
    if (err instanceof ContentError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}
