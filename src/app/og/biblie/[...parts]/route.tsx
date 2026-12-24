import { ImageResponse } from 'next/og'
import { bibleOgText, OG_SIZE, ogSubtitleSize, parseBibleOgParts } from '@/lib/bible/seo'
import { SITE_HOST } from '@/lib/site'
import { BACKGROUND, FONT_STACK, FOOTER_SPACING, GOLD, INK, Line, MARK, ogAssets } from '@/lib/og/assets.server'

export async function GET(_request: Request, { params }: { params: Promise<{ parts: string[] }> }) {
  const target = parseBibleOgParts((await params).parts)
  if (!target) return new Response('Not found', { status: 404 })

  const { mark, fonts } = await ogAssets()
  const { scripture, bible, subtitle } = bibleOgText(target.locale, target.book, target.chapter)

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', backgroundImage: BACKGROUND, fontFamily: FONT_STACK, color: INK }}>
        <div style={{ position: 'absolute', top: 26, left: 26, width: OG_SIZE.width - 52, height: OG_SIZE.height - 52, border: `2px solid ${GOLD}`, borderRadius: 6 }} />
        <div style={{ position: 'absolute', top: 38, left: 38, width: OG_SIZE.width - 76, height: OG_SIZE.height - 76, border: '1px solid rgba(224,184,74,.4)' }} />
        <Line top={62} style={{}}>
          {/* eslint-disable-next-line @next/next/no-img-element -- randat de ImageResponse, nu de browser */}
          <img src={mark} alt="" width={MARK.width} height={MARK.height} />
        </Line>
        <Line top={228} style={{ fontSize: 104, fontWeight: 600, lineHeight: 1 }}>{scripture}</Line>
        <Line top={340} style={{ fontSize: 58, fontWeight: 500, fontStyle: 'italic', lineHeight: 1, color: GOLD }}>{bible}</Line>
        <Line top={428} style={{}}>
          <div style={{ width: 440, height: 1, background: GOLD, opacity: 0.6 }} />
        </Line>
        <Line top={446} style={{ fontSize: ogSubtitleSize(subtitle), fontWeight: 500, lineHeight: 1.1 }}>{subtitle}</Line>
        <Line top={546} style={{ fontSize: 28, fontWeight: 500, lineHeight: 1, letterSpacing: FOOTER_SPACING, paddingLeft: FOOTER_SPACING, color: GOLD }}>
          {SITE_HOST.toUpperCase()}
        </Line>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts,
      headers: { 'Cache-Control': 'public, max-age=86400' },
    },
  )
}
