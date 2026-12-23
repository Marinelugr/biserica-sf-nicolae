'use client'

import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

/** Cod QR generat în browser (fără servicii externe). */
export default function QrCode({ text, size = 200 }: { text: string; size?: number }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true })
  }, [text])
  return (
    <div
      className="mp-qr"
      aria-label="Cod QR pentru telefon"
      role="img"
      style={{ width: size, height: size, background: '#fff', borderRadius: 8, padding: 4, boxSizing: 'border-box', flexShrink: 0 }}
      dangerouslySetInnerHTML={{ __html: svg + '<style>.mp-qr svg{width:100%;height:100%;display:block}</style>' }}
    />
  )
}
