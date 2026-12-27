/** Data fotografierii citită în browser (se pierde la conversia HEIC sau la micșorare), trimisă odată cu fișierul. */
export function takenAtHint(form: FormData): number | null {
  const v = form.get('takenAt')
  return typeof v === 'string' && /^\d{1,13}$/.test(v) ? Number(v) : null
}
