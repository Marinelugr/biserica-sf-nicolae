// Doar pentru E2E (NODE_OPTIONS=--require): ceasul serverului citit dintr-un fișier, ca ora 04:xx să poată fi probată oricând.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs')
const RealDate = Date
const file = process.env.E2E_CLOCK_FILE
const offset = () => { try { return Number(fs.readFileSync(file, 'utf8')) || 0 } catch { return 0 } }
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset()) }
  static now() { return RealDate.now() + offset() }
  // Proprii, nu moștenite: Next copiază doar proprietățile proprii ale lui Date.
  static parse(s) { return RealDate.parse(s) }
  static UTC(...a) { return RealDate.UTC(...a) }
}
