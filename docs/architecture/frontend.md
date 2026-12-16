# Architektura: frontend (React + Vite na Firebase Hosting)

Decyzje: [009](../decisions/009-react-nest.md), [010](../decisions/010-logowanie-email-haslo.md), [014](../decisions/014-dane-tylko-przez-backend.md), [015](../decisions/015-firebase-hosting-cors.md), [016](../decisions/016-nagranie-jednym-plikiem.md)

## Stos
- React 19 + TypeScript, Vite
- React Router: trasy i ochrona tras
- TanStack Query (faza 2): pobieranie danych, cache i polling (`refetchInterval`)
- Firebase JS SDK, wyłącznie moduł `firebase/auth`
- Tailwind CSS v4 + shadcn/ui (styl `radix-nova`, zielony motyw w `src/index.css`, ikony lucide)
- react-hook-form + zod: formularze logowania i rejestracji
- `react-markdown` (faza 4) do pola `summary`

## Trasy

Wszystkie ścieżki są w `src/router.tsx`.

| Ścieżka | Strona | Dostęp |
|---|---|---|
| `/` | `HomePage`: strona główna | publiczna |
| `/login` | `LoginPage` | tylko niezalogowani (`GuestOnly`) |
| `/register` | `RegisterPage` | tylko niezalogowani (`GuestOnly`) |
| `/dashboard` | `DashboardPage`: test połączenia z API (`GET /me`) | zalogowany |
| każda inna | `NotFoundPage` w układzie aplikacji (np. `/lectures` z menu, dopóki nie powstanie) | zalogowany |

Trasy dla zalogowanych mają wspólny `AppLayout` (sidebar z bloku shadcn `sidebar-07`).

Planowane: `/lectures` (lista, faza 2), `/record` (nagrywanie, faza 2), `/l/:id` (wykład: transkrypcja i podsumowanie, fazy 3–4).

## Przepływ danych
- `AuthProvider` subskrybuje `onAuthStateChanged` i udostępnia `{ user, loading }` przez `useAuth()`.
- `RequireAuth` czeka, aż Firebase odtworzy sesję (`loading`), i dopiero wtedy przekierowuje niezalogowanych na `/login`, zapamiętując ścieżkę razem z `?query`. Bez tego po odświeżeniu strony następuje mignięcie ekranu logowania.
- `GuestOnly` odsyła zalogowanego z `/login` i `/register` tam, skąd przyszedł (domyślnie `/dashboard`).
- `lib/api.ts` to jedna funkcja `api<T>(path, init)`. Dokleja `Authorization: Bearer <ID token>`, wysyła z `cache: 'no-store'`, przy `401` raz ponawia z `getIdToken(true)`, a błąd zamienia na `ApiError(status, message z NestJS)`.
- Każdy feature ma własny `api.ts` z funkcjami do swoich endpointów (dziś tylko `features/dashboard/api.ts`: `getMe()`).
- Planowane (faza 2+): hooki w `features/lectures/` opakowujące endpointy w TanStack Query; `useLecturePolling(id)` woła `POST /lectures/:id/refresh` co 10 s, dopóki status to `transcribing` lub `summarizing`.

## Nagrywanie (faza 2)
Szczegóły w [flow/record.md](../flow/record.md). Ograniczenia, które trzeba pokazać w UI:
- `MediaRecorder` z `audio/webm;codecs=opus` działa w Chrome, Edge i Firefoksie. W Safari `MediaRecorder.isTypeSupported` zwraca `false` dla WebM, więc nagrywamy `audio/mp4` (decyzja 016). Brak wsparcia oznacza ukrycie przycisku nagrywania i zostawienie samego uploadu pliku.
- Mikrofon wymaga HTTPS (Hosting) lub `localhost`.
- Ostrzeżenie „Nie zamykaj karty” w trakcie nagrywania i uploadu.

## Struktura plików (stan obecny)

```
web/
├── index.html
├── vite.config.ts             # React, Tailwind, alias @ → src
├── components.json            # konfiguracja shadcn
├── .env.example               # VITE_API_URL, VITE_FIREBASE_API_KEY, _AUTH_DOMAIN, _PROJECT_ID, _APP_ID
├── .env.local                 # prawdziwe wartości (poza repo)
└── src/
    ├── main.tsx               # punkt wejścia, AuthProvider + RouterProvider
    ├── env.d.ts               # typy zmiennych VITE_*
    ├── index.css              # Tailwind, motyw shadcn, zielony kolor marki
    ├── router.tsx             # wszystkie ścieżki w jednym miejscu
    ├── lib/
    │   ├── utils.ts           # cn() dla klas Tailwind (shadcn)
    │   ├── firebase.ts        # inicjalizacja Firebase (tylko Auth)
    │   └── api.ts             # api<T>(path, init): fetch do API z ID tokenem, ApiError
    ├── components/
    │   ├── ui/                # komponenty shadcn/ui (npx shadcn@latest add …), nie edytujemy ręcznie bez potrzeby
    │   ├── app/
    │   │   ├── AppLayout.tsx  # układ po zalogowaniu: boczne menu + nagłówek + <Outlet />
    │   │   ├── AppSidebar.tsx # menu: Dashboard, Nagrania
    │   │   ├── NavUser.tsx    # konto na dole menu: inicjał + e-mail, menu z „Wyloguj się”
    │   │   └── Logo.tsx       # ikona + „Lectora”
    │   └── pages/
    │       └── NotFoundPage.tsx   # ścieżki, których jeszcze nie ma
    ├── hooks/
    │   └── use-mobile.ts      # z shadcn (sidebar na telefonie)
    └── features/
        ├── landing/
        │   ├── pages/HomePage.tsx     # /
        │   └── components/            # SiteHeader, Hero, FlowPanels (nagrywanie → Lectora → wynik)
        ├── dashboard/
        │   ├── pages/DashboardPage.tsx# /dashboard: karta „Połączenie z API” + miejsca na przyszłe sekcje
        │   └── api.ts                 # getMe() → GET /me
        └── auth/
            ├── AuthProvider.tsx       # stan zalogowania (onAuthStateChanged)
            ├── auth-context.ts        # typ i kontekst stanu
            ├── useAuth.ts             # hook: { user, loading }
            ├── RequireAuth.tsx        # brak sesji → /login (z zapamiętaną ścieżką i ?query)
            ├── GuestOnly.tsx          # /login, /register: zalogowanego odsyła tam, skąd przyszedł
            ├── schemas.ts             # zod: loginSchema, registerSchema
            ├── errors.ts              # kody błędów Firebase → komunikaty po polsku
            ├── components/
            │   ├── AuthCard.tsx       # wspólny układ stron logowania
            │   └── FullPageLoader.tsx # spinner, gdy sesja się odtwarza
            └── pages/
                ├── LoginPage.tsx      # /login
                └── RegisterPage.tsx   # /register (od razu zalogowany, bez maila weryfikacyjnego)
```

Kolejne fazy dokładają foldery w tym samym układzie: `features/recording/` (nagrywanie i upload, faza 2), `features/lectures/` (lista i widok wykładu, fazy 2–3) i `features/summary/` (podsumowanie, faza 4).

## Konfiguracja i wdrożenie

```bash
make deploy-web
```

Co robi:
1. Pobiera URL usługi `lectora-api` z Cloud Run (`gcloud run services describe`) i przerywa, jeśli go nie ma. Potem `VITE_API_URL=<url> npm --prefix web run build`. Zmienna ze środowiska ma pierwszeństwo przed `web/.env.local`, więc build nie trafi na `localhost`. `VITE_FIREBASE_*` idą z `web/.env.local`.
2. `firebase deploy --only hosting --project lectora-517017`: wysyła `web/dist` na `https://lectora-517017.web.app`.

`firebase.json` w katalogu głównym:
- `public: web/dist`, rewrite `**` → `/index.html` dla tras React Router. API **nie** idzie przez Hosting (decyzja 015).
- Nagłówki cache: `/assets/**` na rok (`immutable`, nazwy z hashem), `/index.html` z `no-cache`, żeby nowa wersja była widoczna od razu.
- Sekcja `firestore` (reguły i indeksy) dojdzie w fazie 2 razem z `make deploy-rules`.

`.firebaserc` ustawia domyślny projekt `lectora-517017`. Wymagany jest `firebase` CLI zalogowany na konto z dostępem do projektu.

## Uruchomienie lokalne
```bash
cd web && cp .env.example .env.local && npm run dev   # http://localhost:5173
```
`VITE_API_URL` może wskazywać na lokalny Nest (`http://localhost:3000`) albo na Cloud Run.
