// Doar pentru E2E: PGlite (prin pglite-socket) execută mesajele pe o singură sesiune Postgres, așa că două
// conexiuni simultane își pot amesteca interogările (Parse/Bind/Execute intercalate). Cu încărcări în paralel
// apar răspunsuri încurcate. Aici limităm toate pool-urile `pg` ale aplicației la o singură conexiune (cererile așteaptă la rând).
// Se încarcă cu NODE_OPTIONS=--require numai în procesul `next start` din test; codul aplicației nu se schimbă.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- preîncărcare CommonJS pentru `node --require`
const Module = require('module')
const load = Module._load
Module._load = function (request, ...rest) {
  const mod = load.call(this, request, ...rest)
  if (request === 'pg-pool' && typeof mod === 'function' && !mod.__singleConnection) {
    class SingleConnectionPool extends mod {
      constructor(options = {}, Client) {
        super({ ...options, max: 1 }, Client)
        // Next împarte codul în două pachete (pagini și API), fiecare cu pool-ul lui: le dăm aceeași conexiune
        return (globalThis.__pgSharedPool ??= this)
      }
    }
    SingleConnectionPool.__singleConnection = true
    return SingleConnectionPool
  }
  return mod
}
