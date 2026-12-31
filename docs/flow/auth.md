# Flow: logowanie

Konta i hasła obsługuje **Firebase Authentication**. Frontend loguje użytkownika przez Firebase SDK i dostaje token, a backend przy każdym żądaniu sprawdza ten token. Własnej tabeli użytkowników ani własnych haseł nie mamy.

Decyzje: [010](../decisions/010-logowanie-email-haslo.md), [014](../decisions/014-dane-tylko-przez-backend.md)

## Przebieg

```
Przeglądarka (React)               Firebase Authentication          NestJS (Cloud Run)
signInWithEmailAndPassword ──────> sprawdza hasło
                          <─────── ID token (1 h) + refresh token
GET /lectures
Authorization: Bearer <ID token> ─────────────────────────────────> FirebaseAuthGuard
                                                                    verifyIdToken(token)
                                                                    request.user = { uid, email }
                          <──────────────────────────────────────── 200 albo 401
```

## Usługi Google

| Usługa | Co robi |
|---|---|
| Firebase Authentication | przechowuje konta, sprawdza hasła, wydaje tokeny |
| Identity Toolkit API (`identitytoolkit.googleapis.com`) | rejestracja i logowanie; woła je Firebase SDK |
| Secure Token API (`securetoken.googleapis.com`) | wymiana refresh tokenu na nowy ID token |

Konfiguracja w projekcie `lectora-517017`:
- jedyna metoda logowania to **e-mail + hasło**; MFA wyłączone, adresu e-mail nie potwierdzamy;
- dozwolone domeny (authorized domains): `localhost`, `lectora-517017.web.app`, `lectora-517017.firebaseapp.com`;
- ochrona adresów e-mail (email enumeration protection) włączona: przy złym logowaniu Firebase nie zdradza, czy konto istnieje.

**ID token** to JWT podpisany przez Google, ważny godzinę. Zawiera `uid` użytkownika, jego e-mail i `aud = lectora-517017`, czyli projekt, dla którego został wydany.

## Frontend

Pliki: `web/src/lib/firebase.ts`, `web/src/lib/api.ts`, `web/src/features/auth/`

1. **Rejestracja** (`/register`): zod sprawdza e-mail, hasło (min. 6 znaków) i jego powtórzenie, potem `createUserWithEmailAndPassword`. Firebase od razu loguje nowe konto.
2. **Logowanie** (`/login`): `signInWithEmailAndPassword`, potem powrót na stronę, z której użytkownik został odesłany, albo na `/dashboard`.
3. **Stan sesji**: `AuthProvider` słucha `onAuthStateChanged` i udostępnia `{ user, loading }`. SDK trzyma sesję w IndexedDB, więc odświeżenie strony nie wylogowuje.
4. **Ochrona tras**: `RequireAuth` odsyła niezalogowanych na `/login`, a `GuestOnly` odsyła zalogowanych z `/login` i `/register`. Oba czekają na `loading`, dzięki czemu po odświeżeniu nie miga ekran logowania.
5. **Wywołania API**: funkcja `api()` dokleja nagłówek `Authorization: Bearer <ID token>`. Token bierze z `getIdToken()`, który sam go odświeża przed wygaśnięciem. Przy odpowiedzi `401` ponawia żądanie raz z nowym tokenem, a gdy to nie pomoże, wylogowuje.
6. **Wylogowanie**: `signOut(auth)` z menu użytkownika.

Kody błędów Firebase (np. `auth/invalid-credential`, `auth/too-many-requests`) zamienia na polskie komunikaty `errors.ts`.

## Backend

Plik: `api/src/common/guards/firebase-auth.guard.ts`

`FirebaseAuthGuard` jest globalny, więc chroni każdy endpoint. Wyjątkiem jest `GET /health` z dekoratorem `@Public()`.

1. Brak nagłówka `Authorization: Bearer …` → `401`.
2. `verifyIdToken(token)` z `firebase-admin` sprawdza podpis kluczami publicznymi Google, termin ważności i projekt (`aud`).
3. Zły token → `401`, a szczegóły trafiają tylko do logów.
4. Dobry token → `request.user = { uid, email }`, dostępne w kontrolerach przez `@CurrentUser()`.

Weryfikacja nie wymaga żadnej roli IAM ani klucza, bo klucze publiczne Google są jawne.

Guard sprawdza, **kim** jest użytkownik. To, czy wykład należy do niego, sprawdza `LecturesService`: porównuje `ownerUid` dokumentu z `uid`. Cudzy wykład daje `404`, a nie `403`, żeby nie zdradzać, że istnieje.

`GET /me` zwraca `{ uid, email }`. Służy do sprawdzenia, że cały łańcuch działa; frontend z niego nie korzysta.
