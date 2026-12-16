import { createContext } from 'react'
import type { User } from 'firebase/auth'

export interface AuthState {
  user: User | null
  /** true, dopóki Firebase nie odtworzy sesji po załadowaniu strony */
  loading: boolean
}

export const AuthContext = createContext<AuthState | null>(null)
