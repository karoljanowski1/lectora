import { FirebaseError } from 'firebase/app'

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Nieprawidłowy e-mail lub hasło',
  'auth/invalid-email': 'Nieprawidłowy adres e-mail',
  'auth/user-disabled': 'To konto zostało zablokowane',
  'auth/email-already-in-use': 'Konto z tym adresem już istnieje',
  'auth/weak-password': 'Hasło jest za słabe (minimum 6 znaków)',
  'auth/too-many-requests': 'Za dużo prób. Spróbuj ponownie za chwilę',
  'auth/network-request-failed': 'Brak połączenia z internetem',
}

export function authErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    return MESSAGES[error.code] ?? 'Coś poszło nie tak. Spróbuj ponownie'
  }
  return 'Coś poszło nie tak. Spróbuj ponownie'
}
