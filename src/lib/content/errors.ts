/** Eroare de validare/conflict din serviciile de conținut; rutele o transformă în răspuns JSON. */
export class ContentError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
