# 010. Logowanie e-mail + hasło w Firebase Auth, weryfikacja tokenu w Nest

Status: przyjęta, 2026-12-16

## Kontekst
Potrzebujemy kont użytkowników, żeby każdy widział tylko swoje wykłady. W Firebase Auth włączony jest wyłącznie dostawca e-mail + hasło.

## Decyzja
- Rejestracja, logowanie i wylogowanie odbywają się w przeglądarce przez Firebase Auth SDK.
- Nie używamy logowania linkiem, Google ani innych dostawców, MFA, potwierdzania adresu e-mail ani resetu hasła.
- Każde żądanie do API niesie nagłówek `Authorization: Bearer <ID token>`.
- Nest weryfikuje token globalnym guardem przez `firebase-admin` `auth().verifyIdToken()`. Identyfikatorem użytkownika jest `uid` z tokenu.
- Backend nie trzyma własnej tabeli użytkowników. Właścicielem wykładu jest `ownerUid`.

## Konsekwencje
- Weryfikacja nie wymaga ról IAM, bo `firebase-admin` pobiera publiczne klucze Google.
- Nie sprawdzamy `email_verified`. Weryfikację adresu można dodać później bez zmian w architekturze.
- Cofnięte sesje (np. wyłączone konto) wygasają najpóźniej po godzinie, wraz z ID tokenem. `checkRevoked` nie włączamy, bo każde żądanie kosztowałoby dodatkowe wywołanie API.

## Odrzucone alternatywy
- Własne JWT i hasła w Nest: więcej kodu i ryzyka bez żadnego zysku.
- Sesje w cookies: Firebase SDK i tak zarządza tokenami po stronie klienta.
