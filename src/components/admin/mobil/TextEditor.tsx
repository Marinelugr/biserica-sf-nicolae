'use client'
import { useEffect, useRef, useState } from 'react'
import { wordCount } from '@/lib/mobile/text'

type SR = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null }

function speechCtor(): (new () => SR) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/**
 * Editor simplu: <textarea> (merge dictarea de pe tastatură și textele de mii de cuvinte), cu butoane pentru
 * formatarea minimă. Valoarea inițială se citește o singură dată (părintele pune key={clientId}). Textul se trimite mai departe cu întârziere (debounce), ca tastarea să nu re-randeze pagina.
 */
export default function TextEditor({ value, onChange, placeholder }: { value: string; onChange: (v: string, urgent?: boolean) => void; placeholder: string }) {
  const [text, setText] = useState(value)
  const [listening, setListening] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(text)
  const rec = useRef<SR | null>(null)
  const [hasSpeech] = useState(() => !!speechCtor())

  const pendingSince = useRef<number | null>(null)
  const flush = useRef<(urgent?: boolean) => void>(() => {})
  useEffect(() => {
    flush.current = (urgent = false) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      if (pendingSince.current === null) return
      pendingSince.current = null
      onChange(latest.current, urgent)
    }
  }, [onChange])

  // la închiderea aplicației / trecerea în fundal nu se pierde nici ultima tastă
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush.current(true) }
    const leave = () => flush.current(true)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
      flush.current(true)
      rec.current?.stop()
    }
  }, [])

  /** Debounce 300 ms, dar cel puțin o dată pe secundă când se scrie (sau dictează) fără pauză. */
  function set(v: string) {
    latest.current = v
    setText(v)
    const now = Date.now()
    pendingSince.current ??= now
    if (timer.current) clearTimeout(timer.current)
    if (now - pendingSince.current >= 1000) { flush.current(); return }
    timer.current = setTimeout(() => flush.current(), 300)
  }

  function wrap(before: string, after = before, linePrefix = false) {
    const el = ref.current
    if (!el) return
    const { selectionStart: s, selectionEnd: e } = el
    const v = latest.current
    let next: string, caret: number
    if (linePrefix) {
      const lineStart = v.lastIndexOf('\n', s - 1) + 1
      next = v.slice(0, lineStart) + before + v.slice(lineStart)
      caret = e + before.length
    } else {
      next = v.slice(0, s) + before + v.slice(s, e) + after + v.slice(e)
      caret = e + before.length + (s === e ? 0 : after.length)
    }
    set(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(caret, caret) })
  }

  function dictate() {
    const Ctor = speechCtor()
    if (!Ctor) return
    if (listening) { rec.current?.stop(); return }
    const r = new Ctor()
    r.lang = 'ro-RO'; r.continuous = true; r.interimResults = false
    r.onresult = ev => {
      let said = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) said += ev.results[i][0].transcript
      if (!said.trim()) return
      const el = ref.current
      const v = latest.current
      const at = el ? el.selectionStart : v.length
      const sep = at > 0 && !/\s$/.test(v.slice(0, at)) ? ' ' : ''
      set(v.slice(0, at) + sep + said.trim() + v.slice(at))
    }
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    rec.current = r
    r.start()
    setListening(true)
  }

  const words = wordCount(text)
  return (
    <div>
      <div className="m-tools" role="toolbar" aria-label="Formatare">
        <button type="button" onClick={() => wrap('**')} aria-label="Îngroșat"><b>B</b></button>
        <button type="button" onClick={() => wrap('*')} aria-label="Cursiv"><i>I</i></button>
        <button type="button" onClick={() => wrap('## ', '', true)} aria-label="Subtitlu">H</button>
        <button type="button" onClick={() => wrap('- ', '', true)} aria-label="Listă">•</button>
        {hasSpeech && <button type="button" onClick={dictate} aria-pressed={listening} aria-label="Dictează" style={listening ? { borderColor: '#C9A84C', color: '#C9A84C' } : undefined}>🎤 {listening ? 'Oprește' : 'Dictează'}</button>}
      </div>
      <textarea
        ref={ref}
        className="m-textarea"
        value={text}
        onChange={e => set(e.target.value)}
        onBlur={() => flush.current()}
        placeholder={placeholder}
        spellCheck
        lang="ro"
        autoCapitalize="sentences"
        data-testid="text"
        aria-label="Textul"
      />
      <div className="m-hint">{words.toLocaleString('ro-RO')} cuvinte · rând liber = paragraf nou · {hasSpeech ? 'sau dictează cu 🎤' : 'poți dicta cu microfonul de pe tastatură'}</div>
    </div>
  )
}
