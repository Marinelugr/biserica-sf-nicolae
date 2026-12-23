import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { createArticle } from '@/lib/content/articles.server'
import { ContentError } from '@/lib/content/errors'

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  const articles = await prisma.article.findMany({ orderBy: { createdAt: 'desc' } })
  return NextResponse.json(articles)
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  try {
    const article = await createArticle(await req.json())
    return NextResponse.json(article, { status: 201 })
  } catch (err) {
    if (err instanceof ContentError) return NextResponse.json({ error: err.message }, { status: err.status })
    return NextResponse.json({ error: 'Eroare server' }, { status: 500 })
  }
}
