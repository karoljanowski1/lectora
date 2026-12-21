import { createBrowserRouter } from 'react-router'

import { AppLayout } from '@/components/app/AppLayout'
import { NotFoundPage } from '@/components/pages/NotFoundPage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'
import { GuestOnly } from '@/features/auth/GuestOnly'
import { LoginPage } from '@/features/auth/pages/LoginPage'
import { RegisterPage } from '@/features/auth/pages/RegisterPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { HomePage } from '@/features/landing/pages/HomePage'
import { LecturePage } from '@/features/lectures/pages/LecturePage'
import { LecturesPage } from '@/features/lectures/pages/LecturesPage'
import { RecordPage } from '@/features/recording/pages/RecordPage'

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
          { path: '/record', element: <RecordPage /> },
          { path: '/lectures', element: <LecturesPage /> },
          { path: '/lectures/:id', element: <LecturePage /> },
          // Ścieżki, których jeszcze nie ma.
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
