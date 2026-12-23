import Link from 'next/link'
import InstallButton from '@/components/admin/mobil/InstallButton'

export const metadata = { title: 'Instalează aplicația – Părintele Marin' }

export default function InstaleazaPage() {
  return (
    <main>
      <div className="m-top">
        <Link href="/admin/mobil" className="m-btn small" aria-label="Înapoi">←</Link>
        <h1 style={{ flex: 1, textAlign: 'center' }}>Instalează aplicația</h1>
        <span style={{ width: 44 }} />
      </div>
      <p>Aplicația „PM Admin” se pune pe ecranul telefonului ca o aplicație obișnuită și se deschide direct la „Postează”. Nu trebuie descărcată din magazin.</p>
      <InstallButton />

      <h2>iPhone (Safari)</h2>
      <ol style={{ paddingLeft: 22, display: 'grid', gap: 8 }}>
        <li>Deschide <b>parintelemarin.com/admin/mobil</b> în <b>Safari</b> (nu în Chrome sau în Facebook).</li>
        <li>Intră cu Face ID (sau cu parola).</li>
        <li>Apasă butonul <b>Partajează</b> (pătratul cu săgeată în sus, jos pe ecran).</li>
        <li>Derulează și alege <b>„Adaugă pe ecranul principal”</b>, apoi <b>Adaugă</b>.</li>
        <li>Deschide aplicația <b>PM Admin</b> de pe ecran. Dacă cere din nou login, folosește Face ID.</li>
      </ol>

      <h2>Android (Chrome)</h2>
      <ol style={{ paddingLeft: 22, display: 'grid', gap: 8 }}>
        <li>Deschide <b>parintelemarin.com/admin/mobil</b> în <b>Chrome</b> și intră cu amprenta (sau parola).</li>
        <li>Apasă <b>„Instalează acum”</b> de mai sus, sau meniul <b>⋮</b> → <b>„Instalează aplicația”</b> / <b>„Adaugă pe ecranul de pornire”</b>.</li>
        <li>Confirmă. Aplicația <b>PM Admin</b> apare printre aplicații.</li>
      </ol>

      <h2>Bine de știut</h2>
      <ul style={{ paddingLeft: 22, display: 'grid', gap: 8 }}>
        <li>Fără internet poți scrie și alege poze: totul rămâne în telefon și se trimite singur când revine conexiunea.</li>
        <li>Nu șterge datele site-ului din setările browserului cât timp ai ciorne netrimise.</li>
        <li>Cel mult 100 de poze într-o postare.</li>
      </ul>
    </main>
  )
}
