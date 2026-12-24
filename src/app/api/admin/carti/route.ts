import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { createBook } from '@/lib/content/books.server'
import { ContentError } from '@/lib/content/errors'

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })
  const books = await prisma.libraryBook.findMany({
    orderBy: { createdAt: 'desc' },
    include: { category: { select: { id: true, name: true, emoji: true, color: true } } },
  })
  return NextResponse.json(books)
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })
  try {
    const book = await createBook(await req.json())
    return NextResponse.json(book, { status: 201 })
  } catch (err) {
    if (err instanceof ContentError) return NextResponse.json({ error: err.message }, { status: err.status })
    return NextResponse.json({ error: 'Eroare server' }, { status: 500 })
  }
}
