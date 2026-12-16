import { Navigate, Outlet, useLocation } from 'react-router'

import { FullPageLoader } from '@/features/auth/components/FullPageLoader'
import { useAuth } from '@/features/auth/useAuth'

/** /login i /register: zalogowanego odsyła tam, skąd przyszedł (domyślnie /dashboard). */
export function GuestOnly() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard'

  if (loading) return <FullPageLoader />
  if (user) return <Navigate to={from} replace />
  return <Outlet />
}
