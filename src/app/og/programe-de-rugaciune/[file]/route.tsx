import { ImageResponse } from 'next/og'
import { OG_SIZE } from '@/lib/bible/seo'
import { SITE_HOST } from '@/lib/site'
import { BACKGROUND, FONT_STACK, FOOTER_SPACING, GOLD, INK, Line, MARK, ogAssets } from '@/lib/og/assets.server'
import { getPublishedProgram } from '@/lib/prayer/queries.server'
import { countLabel } from '@/lib/prayer/meta'

// Imaginea de partajare a unui program: /og/programe-de-rugaciune/<slug>.png (cu `.png`, cererea ocolește src/proxy.ts).
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const m = /^([a-z0-9-]{1,120})\.png$/.exec((await params).file)
  const program = m ? await getPublishedProgram(m[1]) : null
  if (!program) return new Response('Not found', { status: 404 })

  const { mark, fonts } = await ogAssets()
  const titleSize = program.title.length > 26 ? 64 : program.title.length > 16 ? 80 : 96
  const sub = program.acatistRotation
    ? `Câte un acatist pe zi · ${program.durationDays} de zile`
    : `Program de rugăciune · ${program.durationDays} de zile`

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', backgroundImage: BACKGROUND, fontFamily: FONT_STACK, color: INK }}>
        <div style={{ position: 'absolute', top: 26, left: 26, width: OG_SIZE.width - 52, height: OG_SIZE.height - 52, border: `2px solid ${GOLD}`, borderRadius: 6 }} />
        <div style={{ position: 'absolute', top: 38, left: 38, width: OG_SIZE.width - 76, height: OG_SIZE.height - 76, border: '1px solid rgba(224,184,74,.4)' }} />
        <Line top={60} style={{}}>
          {/* eslint-disable-next-line @next/next/no-img-element -- randat de ImageResponse, nu de browser */}
          <img src={mark} alt="" width={MARK.width * 0.7} height={MARK.height * 0.7} />
        </Line>
        <Line top={190} style={{ fontSize: 34, fontWeight: 500, fontStyle: 'italic', lineHeight: 1, color: GOLD }}>Program de rugăciune</Line>
        <div style={{ position: 'absolute', top: 236, left: 90, right: 90, height: 210, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontSize: titleSize, fontWeight: 600, lineHeight: 1.05 }}>
          {program.title}
        </div>
        <Line top={456} style={{}}>
          <div style={{ width: 440, height: 1, background: GOLD, opacity: 0.6 }} />
        </Line>
        <Line top={474} style={{ fontSize: 36, fontWeight: 500, lineHeight: 1.1 }}>{`${sub} · ${countLabel(program.items.length)}`}</Line>
        <Line top={546} style={{ fontSize: 28, fontWeight: 500, lineHeight: 1, letterSpacing: FOOTER_SPACING, paddingLeft: FOOTER_SPACING, color: GOLD }}>
          {SITE_HOST.toUpperCase()}
        </Line>
      </div>
    ),
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': 'public, max-age=86400' } },
  )
}
