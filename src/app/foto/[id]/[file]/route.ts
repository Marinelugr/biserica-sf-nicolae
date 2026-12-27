import { cropFile } from '@/lib/sign/crops.server'

export const dynamic = 'force-dynamic'

/** Decupaje publice (card, miniatură, Open Graph), făcute din originalul privat. Fiecare versiune de poză are alt id, deci cache lung. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params
  try {
    const body = await cropFile(id, file)
    if (!body) return new Response('Not found', { status: 404 })
    return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } })
  } catch (err) {
    console.error('[foto]', err instanceof Error ? err.name : typeof err)
    return new Response('Eroare', { status: 500 })
  }
}
