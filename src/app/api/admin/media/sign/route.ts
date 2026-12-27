import { errorResponse, MediaError, NO_STORE } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'
import { prisma } from '@/lib/prisma'
import { findAsset, renderVariant } from '@/lib/sign/assets.server'
import { shouldSign, type SignCollection } from '@/lib/sign/collections'
import { readSignSettings } from '@/lib/sign/settings.server'

export const dynamic = 'force-dynamic'

/**
 * { states: [url…] } → { states: { url: { signed } } }: doar pozele la care semnul se poate schimba.
 * { url, sign, mediaItemId? } → versiunea nouă a pozei („Fără semn” / „Cu semn”). Cu mediaItemId, galeria salvată se actualizează.
 */
export async function POST(req: Request) {
  try {
    await requireAdminId(req)
    const body = (await req.json().catch(() => null)) as { states?: unknown; url?: unknown; sign?: unknown; mediaItemId?: unknown } | null
    if (Array.isArray(body?.states)) {
      const urls = body.states.filter((u): u is string => typeof u === 'string').slice(0, 200)
      const rows = await prisma.mediaAsset.findMany({
        where: { publicUrl: { in: urls }, originalPath: { not: null }, collection: { not: 'portrait' } },
        select: { publicUrl: true, signed: true, skipReason: true },
      })
      // pozele prea mici nu primesc semn oricum: fără buton
      const states = Object.fromEntries(rows.filter(r => r.signed || r.skipReason === 'off').map(r => [r.publicUrl, { signed: r.signed }]))
      return Response.json({ states }, { headers: NO_STORE })
    }
    if (typeof body?.url !== 'string' || typeof body.sign !== 'boolean') throw new MediaError(400, 'Cerere invalidă.', 'bad')
    const asset = await findAsset(body.url)
    if (!asset) throw new MediaError(404, 'Poza a fost încărcată înainte de introducerea semnului. Încarc-o din nou ca să poți schimba semnul.', 'missing')
    const override = body.sign ? 'on' : 'off'
    if (body.sign && !shouldSign(asset.collection as SignCollection, await readSignSettings(), override)) {
      throw new MediaError(409, 'Semnul e oprit pentru toate pozele (Admin → Semn pe poze).', 'off')
    }
    const v = await renderVariant(asset, { override })
    if (typeof body.mediaItemId === 'string') {
      await prisma.mediaItem.updateMany({
        where: { id: body.mediaItemId, url: body.url },
        data: { url: v.publicUrl, thumbnailUrl: v.thumbUrl, width: v.width, height: v.height },
      })
    }
    return Response.json({ url: v.publicUrl, thumbnailUrl: v.thumbUrl, width: v.width, height: v.height, signed: v.signed }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-sign')
  }
}
