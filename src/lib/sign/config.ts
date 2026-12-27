// Semnul de apartenență de pe poze (docs/semn-poze.md). TOT ce ține de aspect stă aici.
// Textul e o constantă, nu domeniul activ. După schimbarea textului: `npm run sign:glyphs` (reface traseele SVG);
// un test verifică potrivirea dintre text și trasee.

export const SIGN_TEXT = 'PARINTELEMARIN.COM'

/** Fontul ales (OFL, în branding/semn/). Folosit doar la generarea traseelor, nu pe server. */
export const SIGN_FONT = { file: 'branding/semn/EBGaramond[wght].ttf', name: 'EB Garamond', weight: 500 }

/** Spațiu suplimentar între litere, ca fracție din înălțimea majusculelor. Intră direct în traseu. */
export const SIGN_TRACKING = 0.1

export const SIGN = {
  /** Lățimea textului față de lățimea pozei (țintă 38–42% la pozele orizontale). */
  widthRatio: 0.4,
  /** Înălțimea majusculelor, în pixeli. */
  minCap: 14,
  maxCap: 48,
  /** Pe panorame joase, literele nu trec de atât din înălțimea pozei. */
  maxCapOfHeight: 0.08,
  /** Distanța de la marginea de jos la linia literelor, în înălțimi de majusculă. */
  bottomMargin: 0.9,
  /** Textul nu ocupă niciodată mai mult din lățime (altfel se omite). */
  maxWidthRatio: 0.92,
  opacity: 0.88,
  /** Sub aceste lățimi nu se pune semn. */
  minMainWidth: 500,
  minThumbWidth: 300,
  /** Luminozitatea (0–1) peste care apare gradientul fin de sub text. */
  gradientFrom: 0.68,
  gradientMax: 0.24,
} as const

/** Se schimbă la orice modificare vizuală: pozele refăcute primesc astfel altă cheie și altă adresă. */
export const SIGN_VERSION = 1
