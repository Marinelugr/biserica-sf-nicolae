// Editorul de pe telefon e un <textarea> (merge dictarea tastaturii și textele lungi, fără bibliotecă grea).
// Formatare minimă, ca în mesaje: paragrafe (rând liber), „## ” titlu, „- ” listă, **îngroșat**, *cursiv*.
// textToHtml produce HTML-ul salvat în contentRo (același ca din editorul de pe calculator).

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(s: string): string {
  return esc(s)
    .replace(/\*\*(?=\S)([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?=\S)([^*]+?)\*(?!\*)/g, '$1<em>$2</em>')
}

export function textToHtml(text: string): string {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(b => b.trim()).filter(Boolean)
  return blocks.map(block => {
    const lines = block.split('\n').map(l => l.trim())
    if (lines.length === 1 && /^##\s+/.test(lines[0])) return `<h2>${inline(lines[0].replace(/^##\s+/, ''))}</h2>`
    if (lines.length === 1 && /^###\s+/.test(lines[0])) return `<h3>${inline(lines[0].replace(/^###\s+/, ''))}</h3>`
    if (lines.every(l => /^[-•]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^[-•]\s+/, ''))}</li>`).join('')}</ul>`
    return `<p>${lines.map(inline).join('<br>')}</p>`
  }).join('')
}

const ALLOWED = /^(p|br|h2|h3|strong|b|em|i|ul|li)$/i

/** true dacă HTML-ul conține doar ce știe editorul de pe telefon (altfel textul se editează de pe calculator). */
export function isSimpleHtml(html: string): boolean {
  const tags = html.match(/<\/?\s*([a-z0-9]+)[^>]*>/gi) ?? []
  return tags.every(t => {
    const name = /<\/?\s*([a-z0-9]+)/i.exec(t)?.[1] ?? ''
    // fără atribute (stiluri, linkuri, imagini inline)
    return ALLOWED.test(name) && !/<\s*[a-z0-9]+\s+[^>]*=/i.test(t)
  })
}

const unesc = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** Inversul lui textToHtml, pentru HTML simplu (isSimpleHtml). */
export function htmlToText(html: string): string {
  const s = html
    .replace(/<\s*(strong|b)\s*>(.*?)<\/\s*\1\s*>/gi, '**$2**')
    .replace(/<\s*(em|i)\s*>(.*?)<\/\s*\1\s*>/gi, '*$2*')
    .replace(/<\s*h2\s*>(.*?)<\/\s*h2\s*>/gi, '\n\n## $1\n\n')
    .replace(/<\s*h3\s*>(.*?)<\/\s*h3\s*>/gi, '\n\n### $1\n\n')
    .replace(/<\s*li\s*>(.*?)<\/\s*li\s*>/gi, '- $1\n')
    .replace(/<\/?\s*ul\s*>/gi, '\n\n')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*p\s*>/gi, '\n\n').replace(/<\/\s*p\s*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
  return unesc(s).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0
}

// Videoclipurile adăugate de pe telefon stau la sfârșitul textului, ca <video> identic cu cel din editorul de pe calculator.
const VIDEO = '<video\\b[^>]*?\\ssrc="([^"]*)"[^>]*>\\s*</video>'
const TRAILING_VIDEOS = new RegExp(`(?:\\s*(?:${VIDEO.replace('(', '(?:')}|<p>\\s*</p>))+\\s*$`, 'i')

export function videosHtml(urls: string[]): string {
  return urls.map(u => `<video controls="true" preload="metadata" playsinline="true" src="${esc(u)}"></video>`).join('')
}

/** Desparte videoclipurile de la sfârșit de restul textului (cele din mijloc rămân în text). */
export function splitVideos(html: string): { html: string; videos: string[] } {
  const tail = TRAILING_VIDEOS.exec(html)
  const videos = tail ? [...tail[0].matchAll(new RegExp(VIDEO, 'gi'))].map(m => unesc(m[1])) : []
  return videos.length ? { html: html.slice(0, tail!.index), videos } : { html, videos: [] }
}
