# Architektura: frontend

Frontend to aplikacja **React 19** (TypeScript, Vite) na **Firebase Hosting**. Nagrywa dźwięk, wysyła go do Cloud Storage i pokazuje wyniki. Dane bierze wyłącznie z naszego API, a z Firebase używa tylko logowania.

**Biblioteki:** React Router (trasy), Tailwind CSS i shadcn/ui (wygląd), react-hook-form i zod (formularze), Firebase JS SDK (logowanie).

## Struktura

```
web/src/
├── main.tsx            start aplikacji
├── router.tsx          wszystkie trasy
├── lib/
│   ├── firebase.ts     inicjalizacja Firebase Auth
│   └── api.ts          fetch do API z ID tokenem
├── components/
│   ├── ui/             gotowe komponenty shadcn/ui
│   ├── app/            układ po zalogowaniu: menu boczne, konto
│   └── pages/          strona 404
└── features/           jeden folder na funkcję aplikacji
    ├── landing/        strona główna
    ├── auth/           logowanie, rejestracja, ochrona tras
    ├── dashboard/      start po zalogowaniu: karta nagrywania i lista wykładów
    ├── recording/      nagrywanie, upload, odtwarzacz
    └── lectures/       lista i strona wykładu
```

Każdy folder w `features/` ma własne strony (`pages/`) i komponenty. Zapytania do API są w `api.ts`; nagrywanie i dashboard korzystają z `lectures/`.

## Trasy

| Ścieżka | Strona | Dostęp |
|---|---|---|
| `/` | strona główna | każdy |
| `/login`, `/register` | logowanie, rejestracja | niezalogowani |
| `/dashboard` | bez nagrań: „Nagraj pierwszy wykład”; z nagraniami: karta „Nagraj wykład” i lista wykładów | zalogowani |
| `/record` | nagrywanie | zalogowani |
| `/lectures` | lista nagrań | zalogowani |
| `/lectures/:id` | wykład: Nagranie, Transkrypcja, Podsumowanie | zalogowani |

## Skąd strona bierze dane

- **`api()`** z `lib/api.ts` to jedyna droga do backendu. Dokleja token, przy `401` odświeża go i ponawia żądanie, a błędy zamienia na komunikaty.
- **Lista i szczegóły** pobierane są zwykłym `useEffect`, bez dodatkowej biblioteki do danych. Listę dla `/dashboard` i `/lectures` pobiera wspólny hook `useLectures`.
- **Status na stronie wykładu, dashboardzie i liście nagrań** odświeża wspólny hook `useLecturePolling`: co 10 s `POST /lectures/:id/refresh`, dopóki trwa transkrypcja albo podsumowanie. Następne żądanie wychodzi dopiero po odpowiedzi na poprzednie. Na liście każdy przetwarzany wykład ma własną pętlę, więc długie podsumowanie jednego nie wstrzymuje pozostałych.
- **Audio** omija API: `PUT` prosto do Cloud Storage i `<audio>` prosto z Cloud Storage.

## Najważniejsze części

| Plik | Co robi | Flow |
|---|---|---|
| `auth/AuthProvider.tsx`, `RequireAuth.tsx` | stan logowania i ochrona tras | [auth](../flow/auth.md) |
| `recording/recorder.ts`, `useRecorder.ts` | nagrywanie | [record](../flow/record.md) |
| `recording/upload.ts`, `lectureUpload.ts` | wysyłka paczek | [upload](../flow/upload.md) |
| `recording/components/RecordingPlayer.tsx` | odtwarzacz | [listen](../flow/listen.md) |
| `lectures/pages/LecturePage.tsx` | strona wykładu: taby, mini odtwarzacz | |
| `dashboard/pages/DashboardPage.tsx` | start po zalogowaniu | |
| `lectures/pages/LecturesPage.tsx` | lista nagrań | |
| `lectures/useLectures.ts` | pobieranie listy, wspólne dla dashboardu i listy nagrań | |
| `lectures/components/LectureList.tsx`, `LectureRow.tsx` | lista, jej stany i wiersz, wspólne dla dashboardu i listy nagrań | |
| `lectures/useLecturePolling.ts` | odświeżanie statusu, wspólne dla listy i strony wykładu | [transcript](../flow/transcript.md) |
| `lectures/components/DeleteLectureDialog.tsx` | potwierdzenie usunięcia, wspólne dla listy i strony wykładu | |
| `lectures/components/TranscriptTab.tsx` | transkrypcja ze znacznikami czasu | [transcript](../flow/transcript.md) |
| `lectures/components/SummaryTab.tsx` | podsumowanie | [summary](../flow/summary.md) |
| `lectures/components/SearchableText.tsx` | wyszukiwarka w tekście, wspólna dla obu tabów | |

## Konfiguracja

Zmienne z `web/.env.local` (wzór w `web/.env.example`) są wpisywane w kod podczas budowania:

| Zmienna | Po co |
|---|---|
| `VITE_API_URL` | adres backendu |
| `VITE_FIREBASE_*` | który projekt Firebase; to nie są sekrety |

## Uruchomienie i wdrożenie

```bash
make dev-web      # http://localhost:5173
make deploy-web   # Firebase Hosting
```

`make deploy-web` pobiera adres API z Cloud Run, buduje stronę z tym adresem i wysyła `web/dist` na Hosting. Do czego służą `firebase.json` i `.firebaserc`: [google-cloud.md](google-cloud.md#pliki-konfiguracyjne).
