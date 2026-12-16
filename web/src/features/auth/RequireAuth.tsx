import { Navigate, Outlet, useLocation } from 'react-router'

import { FullPageLoader } from '@/features/auth/components/FullPageLoader'
import { useAuth } from '@/features/auth/useAuth'

/** Trasy tylko dla zalogowanych. Brak sesji → /login z zapamiętaną ścieżką (razem z ?query). */
export function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageLoader />
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  return <Outlet />
}
