// Formatowanie danych wykładu dla listy i strony nagrania.

export function formatDate(iso: string) {
  return new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}

export function formatMegabytes(bytes: number) {
  const mb = bytes / (1024 * 1024)
  return `${mb.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
}

export function formatName(contentType: string) {
  return contentType === 'audio/mp4' ? 'M4A' : (contentType.split('/')[1] ?? contentType).toUpperCase()
}

/** Czas w nagraniu: `m:ss`, a od godziny `h:mm:ss`. */
export function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
