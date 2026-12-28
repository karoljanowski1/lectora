# Architektura: frontend (React + Vite na Firebase Hosting)

Decyzje: [009](../decisions/009-react-nest.md), [010](../decisions/010-logowanie-email-haslo.md), [014](../decisions/014-dane-tylko-przez-backend.md), [015](../decisions/015-firebase-hosting-cors.md), [016](../decisions/016-nagranie-jednym-plikiem.md), [018](../decisions/018-upload-na-biezaco-resumable.md), [019](../decisions/019-dzwiek-karty-bez-indexeddb.md)

## Stos
- React 19 + TypeScript, Vite
- React Router: trasy i ochrona tras
- TanStack Query (faza 2): pobieranie danych, cache i polling (`refetchInterval`)
- Firebase JS SDK, wyłącznie moduł `firebase/auth`
- Tailwind CSS v4 + shadcn/ui (styl `radix-nova`, zielony motyw w `src/index.css`, ikony lucide)
- react-hook-form + zod: formularze logowania i rejestracji
- bez `react-markdown`: podsumowanie przychodzi jako JSON z polami (decyzja 024), a nie Markdown

## Trasy

Wszystkie ścieżki są w `src/router.tsx`.

| Ścieżka | Strona | Dostęp |
|---|---|---|
| `/` | `HomePage`: strona główna | publiczna |
| `/login` | `LoginPage` | tylko niezalogowani (`GuestOnly`) |
| `/register` | `RegisterPage` | tylko niezalogowani (`GuestOnly`) |
| `/dashboard` | `DashboardPage`: test połączenia z API (`GET /me`) | zalogowany |
| `/record` | `RecordPage`: nagrywanie dźwięku karty z wysyłką na bieżąco do Cloud Storage, odsłuch i pobranie | zalogowany |
| `/lectures` | `LecturesPage`: lista nagrań z `GET /lectures`, edycja tytułu i przedmiotu, usuwanie | zalogowany |
| `/lectures/:id` | `LecturePage`: dane wykładu, edycja, odsłuch prosto z Cloud Storage (podpisany URL) | zalogowany |
| każda inna | `NotFoundPage` w układzie aplikacji | zalogowany |

Trasy dla zalogowanych mają wspólny `AppLayout` (sidebar z bloku shadcn `sidebar-07`).

Transkrypcja i podsumowanie dojdą na `/lectures/:id` w fazach 3–4. Wcześniej planowane `/l/:id` zastąpiła `/lectures/:id` (2026-12-21).

## Przepływ danych
- `AuthProvider` subskrybuje `onAuthStateChanged` i udostępnia `{ user, loading }` przez `useAuth()`.
- `RequireAuth` czeka, aż Firebase odtworzy sesję (`loading`), i dopiero wtedy przekierowuje niezalogowanych na `/login`, zapamiętując ścieżkę razem z `?query`. Bez tego po odświeżeniu strony następuje mignięcie ekranu logowania.
- `GuestOnly` odsyła zalogowanego z `/login` i `/register` tam, skąd przyszedł (domyślnie `/dashboard`).
- `lib/api.ts` to jedna funkcja `api<T>(path, init)`. Dokleja `Authorization: Bearer <ID token>`, wysyła z `cache: 'no-store'`, przy `401` raz ponawia z `getIdToken(true)`, a błąd zamienia na `ApiError(status, message z NestJS)`.
- Każdy feature ma własny `api.ts` z funkcjami do swoich endpointów: `features/dashboard/api.ts` (`getMe()`) i `features/lectures/api.ts` (`listLectures`, `createLecture`, `completeUpload`, `deleteLecture`, typ `Lecture`).
- Błędy walidacji z Nest (`message` jako lista) `api()` skleja w jeden komunikat.
- Lista nagrań pobiera dane prostym `useEffect` (jak `DashboardPage`). TanStack Query dojdzie razem z pollingiem statusu w fazie 3: `useLecturePolling(id)` woła `POST /lectures/:id/refresh` co 10 s, dopóki status to `transcribing` lub `summarizing`.

## Nagrywanie (faza 2)
Szczegóły w [flow/record.md](../flow/record.md). Źródło do wyboru przełącznikiem „Karta lub okno / Mikrofon” (decyzja 026): `getDisplayMedia` albo `getUserMedia`. Kawałki są tylko w pamięci, bez IndexedDB (decyzja 019).

Gotowe (2026-12-21):
- `recorder.ts`: sprawdzenie wsparcia i dostępnych źródeł, `getDisplayMedia` (obraz od razu zatrzymany) albo `getUserMedia` (mikrofon), `MediaRecorder` z kawałkami co 10 s przez `onChunk`, `stop()` zwraca cały `Blob`, przerwanie przez „Zatrzymaj udostępnianie” woła `onInterrupted`.
- `useRecorder.ts`: statusy `idle → starting → recording → stopping → stopped`, licznik czasu, wskaźnik poziomu (`AnalyserNode`), wake lock, `beforeunload`, komunikaty błędów po polsku, sprzątanie przy wyjściu ze strony.
- `upload.ts` (`ResumableUploader`): bufor w pamięci, paczki będące wielokrotnością 256 KiB w trakcie nagrywania, ostatnia paczka z rozmiarem całkowitym, `308` + `Range` przesuwa `offset`. Błąd sieci, `5xx` lub `429` oznacza ponowienie co 1, 2, 4… s (do 60 s) i pytanie GCS o stan (`bytes */*`). `404`/`410` to błąd końcowy.
- `lectureUpload.ts`: jeden upload nagrania bez Reacta. `POST /lectures` z tytułem „Nagranie DD.MM, HH:MM” i typem z `MediaRecorder`, paczki z `onChunk`, po stopie `finish()` i `POST /lectures/:id/upload-complete`. Fazy: `creating → uploading ⇄ retrying → finishing → done/failed`. Trwa dalej po przejściu na inną stronę aplikacji. Ostatni kawałek `MediaRecorder` przychodzi już po kliknięciu „Zakończ”, więc trafia do uploadu przez domknięcie, nie przez ref. `upload-complete` jest ponawiany do 3 razy. Nowe nagranie i „Odrzuć” są zablokowane, dopóki trwa wysyłka poprzedniego.
- `RecordPage.tsx`: widok stanów, „Nagrano X MB · Wysłano Y MB”, stan wysyłki (tworzenie, wysyłanie, ponawianie, kończenie, „Zapisane w Nagraniach”, błąd), odsłuch i pobranie po zatrzymaniu. Ostrzeżenie `beforeunload` działa, dopóki trwa nagrywanie albo wysyłka. Karta „Wgraj plik” to na razie samo UI.
- `features/lectures/pages/LecturesPage.tsx` na `/lectures`: lista z `GET /lectures` (tytuł, data, rozmiar, format, status „Wysłane” albo „Niedokończone”), odświeżanie, usuwanie z potwierdzeniem w wierszu, pusty stan. Cały wiersz prowadzi do `/lectures/:id`. Edycja jest tylko na stronie nagrania.
- `features/lectures/pages/LecturePage.tsx` na `/lectures/:id`:
  - nagłówek `LectureHeader`: tytuł z ołówkiem, przedmiot jako znacznik („Dodaj przedmiot”, gdy pusty), data, status. Edycja w miejscu (`PATCH /lectures/:id`): Enter zapisuje, Escape anuluje, pusty przedmiot go usuwa;
  - taby (shadcn `Tabs`): **Nagranie** (`RecordingPlayer` z podpisanym adresem GCS, decyzja 022; po wygaśnięciu adresu pobiera nowy), **Transkrypcja** (domyślny), **Podsumowanie** (`SummaryTab`, decyzja 024);
  - polling `POST /lectures/:id/refresh` co 10 s, dopóki status to `transcribing` albo `summarizing` (przy błędzie rzadziej, do 1 min; `404` kończy).
- `TranscriptTab`: stan transkrypcji (w toku, błąd z „Spróbuj ponownie”, „Transkrybuj” dla nagrań sprzed fazy 3), a gotowy tekst w `SearchableText`. Akapity mają znacznik `m:ss` (decyzja 027): klik przewija nagranie i je odtwarza, czytany akapit jest podświetlony. Starsze wykłady mają „Dodaj znaczniki czasu” (`POST /retranscribe`).
- `SearchableText`: wyszukiwarka w tekście, bez wielkości liter i polskich znaków („zrodlo” znajduje „źródło”), od 2 znaków. Podświetla trafienia, licznik „2 z 3” (z czasem akapitu, gdy jest: „2 z 3 · 14:05”), Enter / Shift+Enter i strzałki przechodzą między trafieniami i przewijają do bieżącego, Escape czyści. Kopiowanie tekstu w tym samym pasku. Przyjmuje zwykły tekst (akapity) albo bloki z rodzajem (`heading`, `term`, `label`, `quote`); podsumowanie używa bloków.
- `SummaryTab`: wstęp, najważniejsze pojęcia i „Egzamin i zaliczenie” (tylko gdy coś padło, z cytatem). Stany: czeka na transkrypcję, „Tworzę podsumowanie”, błąd z „Spróbuj ponownie”, brak mowy, „Utwórz podsumowanie” dla wykładów sprzed fazy 4. „Kopiuj jako Markdown”.
- Karty tabów mają `overflow-visible`, inaczej `overflow-hidden` z shadcn `Card` wyłącza przyklejony pasek wyszukiwania.
- `RecordingPlayer.tsx`: `<audio>` z obejściem braku długości w nagłówku WebM. Przyjmuje `seekRequest` (klik w znacznik) i zgłasza `onPlayback`; `LecturePage` pokazuje mini odtwarzacz (pauza, czas), gdy otwarty jest inny tab niż Nagranie.

Następne kroki: wgranie gotowego pliku (paczki po 8 MiB, ten sam `ResumableUploader`), polling statusu i transkrypcja na `/lectures/:id` (faza 3).

Ograniczenia pokazane w UI:
- Dźwięk karty działa w Chrome i Edge. Firefox i Safari pokazują okno wyboru, ale bez dźwięku karty, więc użytkownik dostaje komunikat o braku dźwięku. Gdy strona nie jest na HTTPS/`localhost` albo brakuje `getDisplayMedia`, `MediaRecorder` lub obsługiwanego formatu, przycisk nagrywania znika i zostaje wgranie pliku.
- Format: `audio/webm;codecs=opus`, a w przeglądarkach bez WebM `audio/mp4` (decyzja 016).
- Nagrywanie wymaga HTTPS (Hosting) lub `localhost`.
- Ostrzeżenie „Nie zamykaj karty” w trakcie nagrywania i wysyłki.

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
    │   │   ├── AppSidebar.tsx # menu: Dashboard, Nagrywanie, Nagrania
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
        ├── recording/
        │   ├── pages/RecordPage.tsx   # /record: nagrywanie, odsłuch, pobranie; karta „Wgraj plik” (samo UI)
        │   ├── components/RecordingPlayer.tsx # <audio> z obejściem braku długości w WebM
        │   ├── recorder.ts            # getDisplayMedia + MediaRecorder, bez Reacta
        │   ├── upload.ts              # ResumableUploader: paczki 256 KiB do sesji GCS, ponawianie
        │   ├── lectureUpload.ts       # POST /lectures → paczki → upload-complete
        │   └── useRecorder.ts         # stan nagrywania i wysyłki, licznik, poziom, wake lock, sprzątanie
        ├── lectures/
        │   ├── pages/LecturesPage.tsx # /lectures: lista, edycja, usuwanie
        │   ├── pages/LecturePage.tsx  # /lectures/:id: szczegóły, edycja, odsłuch z GCS
        │   ├── components/            # LectureHeader (tytuł, przedmiot, edycja), TranscriptTab, SearchableText, LectureMeta
        │   ├── format.ts              # data, rozmiar, format pliku
        │   └── api.ts                 # list/get/create/update/delete, completeUpload, getAudioUrl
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

Kolejne fazy dokładają pliki i foldery w tym samym układzie: transkrypcja w `LecturePage` (faza 3) i podsumowanie w `features/lectures/components/SummaryTab.tsx` (faza 4).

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
