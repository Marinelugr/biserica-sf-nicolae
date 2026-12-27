// Încărcător minimal pentru scripturile Node care folosesc codul din src/ (importuri fără extensie și „@/…”).
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const src = new URL('../src/', import.meta.url)
export async function resolve(specifier, context, next) {
  const base = specifier.startsWith('@/') ? new URL(specifier.slice(2), src) : /^\.\.?\//.test(specifier) && context.parentURL ? new URL(specifier, context.parentURL) : null
  if (base && !/\.(m?js|ts|json|cjs)$/.test(base.pathname)) {
    const file = fileURLToPath(base) + '.ts'
    if (fs.existsSync(file)) return next(pathToFileURL(file).href, context)
  }
  return next(base && specifier.startsWith('@/') ? base.href : specifier, context)
}
