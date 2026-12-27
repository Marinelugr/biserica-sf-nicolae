import { SIGN } from './config'

export type SignSkip = 'small' | 'no-room'
export interface SignBox {
  /** Înălțimea majusculelor (px). */
  cap: number
  /** Dreptunghiul literelor în poză (px). */
  left: number
  top: number
  width: number
}

/**
 * Unde se așază textul într-o poză de w×h (deja rotită și redimensionată). `aspect` = lățimea textului / înălțimea lui.
 * Întoarce un motiv în loc de poziție dacă semnul nu se pune (poză mică sau fără loc: textul nu se taie niciodată).
 */
export function signLayout(w: number, h: number, aspect: number, kind: 'main' | 'thumb'): SignBox | SignSkip {
  if (w < (kind === 'main' ? SIGN.minMainWidth : SIGN.minThumbWidth)) return 'small'
  let cap = (w * SIGN.widthRatio) / aspect
  cap = Math.min(cap, SIGN.maxCap, h * SIGN.maxCapOfHeight)
  cap = Math.max(cap, SIGN.minCap)
  const width = cap * aspect
  const bottom = cap * SIGN.bottomMargin
  if (width > w * SIGN.maxWidthRatio || cap + 2 * bottom > h) return 'no-room'
  return { cap, left: (w - width) / 2, top: h - bottom - cap, width }
}
