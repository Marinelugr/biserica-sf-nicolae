// Slug-ul din titlu, folosit de admin (articole, cărți) și de aplicația de pe telefon.
// Aceeași regulă ca înainte (NFD, fără diacritice), mutată aici ca să nu mai existe 3 copii.
export function slugifyTitle(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim()
}
