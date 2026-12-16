# Flow: logowanie (auth)

Decyzje: [010](../decisions/010-logowanie-email-haslo.md), [014](../decisions/014-dane-tylko-przez-backend.md), [015](../decisions/015-firebase-hosting-cors.md)

Jedyny dostawca to **e-mail + hasło** w Firebase Auth. Frontend obsługuje konto przez Firebase SDK, a backend tylko sprawdza ID token.

## Przegląd

```
Przeglądarka (React)                Firebase Auth                 Nest (Cloud Run)
───────────────────                 ─────────────                 ────────────────
signInWithEmailAndPassword ───────> sprawdza hasło
                         <───────── ID token (1 h) + refresh token
fetch /api/...  Authorization: Bearer <ID token> ───────────────> FirebaseAuthGuard
                                                                  verifyIdToken()
                                                                  req.user = { uid, email }
                         <─────────────────────────────────────── 200 / 401
```

## Rejestracja
1. `/register`: formularz e-mail, hasło, powtórzone hasło, walidowany schematem zod (`web/src/features/auth/schemas.ts`): poprawny e-mail, hasło min. 6 znaków (polityka Firebase), zgodne powtórzenie.
2. `createUserWithEmailAndPassword(auth, email, password)`. Bez potwierdzania adresu e-mail.
3. Firebase od razu loguje nowego użytkownika. `onAuthStateChanged` ustawia stan w `AuthProvider` i następuje przekierowanie na `/dashboard`.
4. Backend nie robi nic przy rejestracji, bo nie ma tabeli użytkowników. Pierwsze żądanie do API z tym tokenem po prostu działa.

Błędy do pokazania po polsku: `auth/email-already-in-use`, `auth/invalid-email`, `auth/weak-password`.

## Logowanie
1. `/login`: formularz walidowany zod (poprawny e-mail, niepuste hasło), potem `signInWithEmailAndPassword(auth, email, password)` i przejście na `/dashboard` (albo stronę, z której przekierował `RequireAuth`).
2. Błędy: `auth/invalid-credential` („Nieprawidłowy e-mail lub hasło”) i `auth/too-many-requests` (blokada przez Firebase po wielu próbach).
3. Sesja jest zapamiętana w IndexedDB przeglądarki (`browserLocalPersistence`, domyślne), więc po odświeżeniu strony użytkownik zostaje zalogowany.

Funkcji „zapomniałem hasła” nie ma (świadomie poza zakresem).

## Wylogowanie
„Wyloguj” w menu użytkownika w sidebarze woła `signOut(auth)`. `RequireAuth` widzi brak użytkownika i przekierowuje na `/login`.

## Wywołania API
- `api()` z `web/src/lib/api.ts` przed każdym żądaniem bierze `await auth.currentUser.getIdToken()`. SDK zwraca token z pamięci albo odświeża go, gdy wygasa za mniej niż 5 minut.
- Przy odpowiedzi `401` klient raz ponawia żądanie z `getIdToken(true)` (wymuszone odświeżenie). Jeśli dalej jest `401`, wylogowuje użytkownika.

## Backend: `FirebaseAuthGuard`
Guard jest globalny (`APP_GUARD`). Wyjątki oznaczamy dekoratorem `@Public()` (tylko `GET /health`).

1. Brak nagłówka `Authorization: Bearer …` → `401`.
2. `firebaseAuth.verifyIdToken(token)` sprawdza podpis (publiczne klucze Google, cache w SDK), `aud = lectora-517017`, `iss`, `exp`.
3. Błąd weryfikacji → `401` bez szczegółów w odpowiedzi. Szczegóły trafiają do logów (`severity: WARNING`).
4. Sukces → `request.user = { uid, email }`. W kontrolerach dostępny przez `@CurrentUser()`.

Uwagi:
- `verifyIdToken` nie potrzebuje żadnej roli IAM, więc w fazie 1 konto `lectora-api` jest bez ról.
- `firebase-admin` inicjalizujemy przez `initializeApp({ projectId: 'lectora-517017' })` bez kluczy. Na Cloud Run poświadczenia pochodzą z metadanych (ADC).
- Autoryzacja (czy wykład należy do użytkownika) **nie** jest w guardzie, tylko w `LecturesService` (patrz [record.md](record.md)).

## Endpoint kontrolny
`GET /me` → `{ uid, email }`. Służy do sprawdzenia całego łańcucha w fazie 1 i do demo.

## Konfiguracja Firebase (jednorazowo)
- Authentication → Sign-in method: włączony tylko „Email/Password”, „Email link” wyłączony.
- Authentication → Settings → Authorized domains: `localhost`, `lectora-517017.web.app`, `lectora-517017.firebaseapp.com`.
- Konfiguracja aplikacji web `lectora-web` (`apiKey`, `authDomain`, `projectId`, `appId`) trafia do `web/.env.local` jako `VITE_FIREBASE_*` (`firebase apps:sdkconfig WEB`). Te wartości nie są tajne, ale plik jest w `.gitignore`.

## Sprawdzenie ręczne
`curl -H "Authorization: Bearer $(token)" $API/me`. Token można wyciągnąć w konsoli przeglądarki przez `await auth.currentUser.getIdToken()`.
