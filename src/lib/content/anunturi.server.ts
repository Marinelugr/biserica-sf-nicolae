import { prisma } from '@/lib/prisma'
import { isValidHttpUrl } from '@/lib/anunturi'
import { ContentError } from './errors'

// Anunțurile, comune pentru /api/admin/anunturi și aplicația de pe telefon.

/** Normalizează un input de dată (YYYY-MM-DD sau ISO) la o zi calendaristică, la miezul nopții UTC. */
export function parseDateOnly(input: unknown): Date | null {
  if (typeof input !== 'string' || !input.trim()) return null
  const m = input.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return isNaN(d.getTime()) ? null : d
}

export interface AnuntInput { titlu?: unknown; mesaj?: unknown; zileAfisare?: unknown; dataStart?: unknown; linkArticol?: unknown; activ?: unknown }

export async function createAnunt(body: AnuntInput, opts: { id?: string } = {}) {
  const titlu = typeof body.titlu === 'string' ? body.titlu.trim() : ''
  const mesaj = typeof body.mesaj === 'string' ? body.mesaj.trim() : ''
  const zileAfisare = Number(body.zileAfisare)
  const dataStart = parseDateOnly(body.dataStart) ?? parseDateOnly(new Date().toISOString())!
  const linkRaw = typeof body.linkArticol === 'string' ? body.linkArticol.trim() : ''

  if (!titlu || !mesaj) throw new ContentError(400, 'Titlul și mesajul sunt obligatorii')
  if (!Number.isFinite(zileAfisare) || zileAfisare < 1) throw new ContentError(400, 'Numărul de zile de afișare trebuie să fie cel puțin 1')
  if (linkRaw && !isValidHttpUrl(linkRaw)) throw new ContentError(400, 'Linkul articolului trebuie să fie un URL valid (http:// sau https://)')

  return prisma.anunt.create({
    data: { ...(opts.id ? { id: opts.id } : {}), titlu, mesaj, linkArticol: linkRaw || null, dataStart, zileAfisare: Math.round(zileAfisare), activ: body.activ === undefined ? true : !!body.activ },
  })
}

/** Actualizare parțială: doar câmpurile prezente în body. */
export async function updateAnunt(id: string, body: AnuntInput) {
  const data: Record<string, unknown> = {}
  if (body.titlu !== undefined) {
    const titlu = typeof body.titlu === 'string' ? body.titlu.trim() : ''
    if (!titlu) throw new ContentError(400, 'Titlul nu poate fi gol')
    data.titlu = titlu
  }
  if (body.mesaj !== undefined) {
    const mesaj = typeof body.mesaj === 'string' ? body.mesaj.trim() : ''
    if (!mesaj) throw new ContentError(400, 'Mesajul nu poate fi gol')
    data.mesaj = mesaj
  }
  if (body.zileAfisare !== undefined) {
    const z = Number(body.zileAfisare)
    if (!Number.isFinite(z) || z < 1) throw new ContentError(400, 'Numărul de zile de afișare trebuie să fie cel puțin 1')
    data.zileAfisare = Math.round(z)
  }
  if (body.dataStart !== undefined) {
    const d = parseDateOnly(body.dataStart)
    if (!d) throw new ContentError(400, 'Dată de început invalidă')
    data.dataStart = d
  }
  if (body.linkArticol !== undefined) {
    const link = typeof body.linkArticol === 'string' ? body.linkArticol.trim() : ''
    if (link && !isValidHttpUrl(link)) throw new ContentError(400, 'Linkul articolului trebuie să fie un URL valid (http:// sau https://)')
    data.linkArticol = link || null
  }
  if (body.activ !== undefined) data.activ = !!body.activ
  return prisma.anunt.update({ where: { id }, data })
}
