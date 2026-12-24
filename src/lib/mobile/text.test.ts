import { describe, expect, it } from 'vitest'
import { htmlToText, isSimpleHtml, textToHtml, wordCount } from './text'

describe('text ↔ HTML', () => {
  it('paragrafe, rânduri, titlu, listă, îngroșat, cursiv; HTML scăpat', () => {
    const html = textToHtml('## Slujba de azi\n\nRând 1\nRând 2\n\n- unu\n- doi\n\n**Hristos** s-a *născut* <script>x</script>')
    expect(html).toBe('<h2>Slujba de azi</h2><p>Rând 1<br>Rând 2</p><ul><li>unu</li><li>doi</li></ul><p><strong>Hristos</strong> s-a <em>născut</em> &lt;script&gt;x&lt;/script&gt;</p>')
    expect(isSimpleHtml(html)).toBe(true)
    expect(textToHtml(htmlToText(html))).toBe(html)
  })
  it('HTML de pe calculator cu imagini/linkuri/stiluri → nu e simplu', () => {
    expect(isSimpleHtml('<p>a<img src="x"></p>')).toBe(false)
    expect(isSimpleHtml('<p><a href="https://x">x</a></p>')).toBe(false)
    expect(isSimpleHtml('<p style="color:red">x</p>')).toBe(false)
    expect(isSimpleHtml('<p>simplu <strong>da</strong></p>')).toBe(true)
  })
  it('text lung (5.000 de cuvinte) se convertește repede', () => {
    const text = Array.from({ length: 500 }, (_, i) => `Paragraful ${i} are zece cuvinte de probă pentru testul vitezei.`).join('\n\n')
    const t0 = performance.now()
    const html = textToHtml(text)
    expect(performance.now() - t0).toBeLessThan(200)
    expect(wordCount(text)).toBe(5000)
    expect(html.match(/<p>/g)).toHaveLength(500)
  })
})
