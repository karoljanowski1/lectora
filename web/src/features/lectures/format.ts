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
