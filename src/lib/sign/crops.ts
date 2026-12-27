// Decupajele făcute de server din original (/foto/<id>/<fișier>). Un `object-fit: cover` pe poza semnată ar tăia semnul;
// aici semnul se pune DUPĂ decupare. Nu ocupă loc în Supabase: se țin pe discul TopHost, lângă originale.
export const CROPS = {
  /** Cardurile 4:3 (Știri, Acasă, Magazin). */
  card: { file: 'card.jpg', width: 1000, height: 750, sign: true, focus: 'centre' },
  /** Miniaturile de ~150 px de pe prima pagină: sub 300 px, deci fără semn. */
  mini: { file: 'mini.jpg', width: 360, height: 240, sign: false, focus: 'centre' },
  /** Open Graph / Facebook. */
  og: { file: 'og.jpg', width: 1200, height: 630, sign: true, focus: 'attention' },
} as const
export type CropName = keyof typeof CROPS

export function cropPath(assetId: string, crop: CropName): string {
  return `/foto/${assetId}/${CROPS[crop].file}`
}
