import { api } from '@/lib/api'

export interface MeResponse {
  uid: string
  email: string | null
}

export const getMe = () => api<MeResponse>('/me')
