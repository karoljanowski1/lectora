import { signOut } from 'firebase/auth'

import { auth } from '@/lib/firebase'

const API_URL = import.meta.env.VITE_API_URL

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * fetch do API Nest (Cloud Run, decyzja 015) z nagłówkiem `Authorization: Bearer <ID token>`.
 * Przy 401 ponawia raz z wymuszonym odświeżeniem tokenu, a jeśli dalej 401, wylogowuje.
 * Błąd → ApiError(status, message z odpowiedzi NestJS).
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const user = auth.currentUser
  if (!user) throw new ApiError(401, 'Nie zalogowano')

  const send = async (forceRefresh: boolean) => {
    const token = await user.getIdToken(forceRefresh)
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    // Tylko dla JSON-a jako stringa: przy FormData/Blob nagłówek ustawia przeglądarka.
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    return fetch(`${API_URL}${path}`, { cache: 'no-store', ...init, headers })
  }

  let res = await send(false)
  if (res.status === 401) res = await send(true)
  if (res.status === 401) {
    await signOut(auth)
    throw new ApiError(401, 'Sesja wygasła, zaloguj się ponownie')
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null
    // Błędy walidacji z Nest mają message jako listę.
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message
    throw new ApiError(res.status, message ?? res.statusText)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
