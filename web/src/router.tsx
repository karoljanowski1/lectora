import { createBrowserRouter } from 'react-router'

import { AppLayout } from '@/components/app/AppLayout'
import { NotFoundPage } from '@/components/pages/NotFoundPage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'
import { GuestOnly } from '@/features/auth/GuestOnly'
import { LoginPage } from '@/features/auth/pages/LoginPage'
import { RegisterPage } from '@/features/auth/pages/RegisterPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { HomePage } from '@/features/landing/pages/HomePage'

export const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  {
    element: <GuestOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: '/dashboard', element: <DashboardPage /> },
          // Ścieżki, których jeszcze nie ma (np. /lectures z menu).
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
