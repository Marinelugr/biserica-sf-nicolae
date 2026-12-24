import { safeAdminNext } from "@/lib/mobile/nav"
import NextAuth from "next-auth"
import Credentials from "next-auth/providers/credentials"
import bcrypt from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { isPasskeyActive, redeemLoginTicket } from "@/lib/passkey/passkey.server"

/** Durata sesiunii (JWT în cookie httpOnly): 30 de zile, prelungită la folosire (updateAge). */
const SESSION_MAX_AGE = 30 * 24 * 60 * 60

declare module "next-auth" {
  interface User { role?: string; passkeyId?: string }
  interface Session {
    user: { id: string; email: string; name?: string | null; role?: string }
    /** Cum a pornit sesiunea și când (secunde epoch); folosit pentru reconfirmarea la înregistrarea unui passkey. */
    authMethod?: "password" | "passkey"
    authAt?: number
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Parolă", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null

        const user = await prisma.user.findUnique({
          where: { email: credentials.email as string },
        })

        if (!user?.password) return null

        const valid = await bcrypt.compare(credentials.password as string, user.password)
        if (!valid) return null

        return { id: user.id, email: user.email, name: user.name, role: user.role }
      },
    }),
    // Login cu passkey (Face ID / amprentă): /api/auth/passkey/verify verifică semnătura WebAuthn și dă un
    // tichet de unică folosință (60 s); aici tichetul se schimbă în aceeași sesiune ca la login-ul cu parolă.
    Credentials({
      id: "passkey",
      name: "Passkey",
      credentials: { ticket: { type: "text" } },
      async authorize(credentials) {
        const user = await redeemLoginTicket(credentials?.ticket)
        return user ? { id: user.id, email: user.email, name: user.name, role: user.role, passkeyId: user.passkeyId } : null
      },
    }),
  ],
  pages: { signIn: "/admin/login" },
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE, updateAge: 24 * 60 * 60 },
  callbacks: {
    authorized({ auth: session, request: { nextUrl } }) {
      const isLoggedIn = !!session?.user
      const isLoginPage = nextUrl.pathname === "/admin/login"

      if (isLoginPage) {
        if (isLoggedIn) return Response.redirect(new URL(safeAdminNext(nextUrl.searchParams.get("next")) ?? "/admin", nextUrl))
        return true
      }
      if (!isLoggedIn) {
        // după login se revine la pagina cerută (validată în pagina de login: doar /admin/*)
        const login = new URL("/admin/login", nextUrl)
        if (nextUrl.pathname !== "/admin") login.searchParams.set("next", nextUrl.pathname)
        return Response.redirect(login)
      }
      return true
    },
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role
        // Sesiune pornită cu passkey: se ține minte care, ca revocarea lui să închidă și sesiunea (telefon pierdut).
        if (user.passkeyId) token.pk = user.passkeyId
        token.am = user.passkeyId ? "passkey" : "password"
        token.authAt = Math.floor(Date.now() / 1000)
        return token
      }
      if (typeof token.pk === "string" && !(await isPasskeyActive(token.pk, token.sub))) return null
      return token
    },
    session({ session, token }) {
      if (session.user) {
        (session.user as { role?: string }).role = token.role as string
        if (token.sub) session.user.id = token.sub
      }
      if (token.am === "password" || token.am === "passkey") session.authMethod = token.am
      if (typeof token.authAt === "number") session.authAt = token.authAt
      return session
    },
  },
})
