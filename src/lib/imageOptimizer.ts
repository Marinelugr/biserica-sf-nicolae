// Micșorarea în browser: doar pentru poze peste limita de încărcare sau în formate pe care serverul nu le citește.
// Restul pleacă NEATINSE: serverul păstrează originalul (docs/semn-poze.md) și face singur compresia.
const MAX_DIMENSION = 3000
const QUALITY = 0.9

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export async function shrinkInBrowser(file: File): Promise<File> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = url
    })
    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D not supported')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    // JPEG, nu WebP: Safari nu știe să scrie WebP din canvas (întoarce PNG, de câteva ori mai mare)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    if (!blob) throw new Error('Canvas toBlob failed')
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(url)
  }
}
