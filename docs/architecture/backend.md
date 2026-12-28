# Architektura: backend

Backend to jedna aplikacja **NestJS** (TypeScript) w kontenerze na **Cloud Run**. Sprawdza, kim jest użytkownik, pilnuje, żeby widział tylko swoje wykłady, i woła usługi Google. Wysyłka i odsłuch nagrania go omijają. Sam pobiera nagranie tylko raz, przed transkrypcją, żeby zmierzyć jego długość i podzielić je, jeśli jest długie.

Usługi Google: [google-cloud.md](google-cloud.md)

## Struktura

```
api/src/
├── main.ts                     start aplikacji: CORS, walidacja, logi JSON
├── app.module.ts               lista modułów i globalny FirebaseAuthGuard
├── common/                     wspólne dla modułów
│   ├── config/                 zmienne środowiskowe sprawdzane przy starcie (zod)
│   ├── firebase/               firebase-admin: Auth i Firestore
│   ├── guards/                 FirebaseAuthGuard: weryfikacja ID tokenu
│   ├── decorators/             @Public(), @CurrentUser()
│   └── types/                  AuthUser { uid, email }
└── modules/
    ├── health/                 GET /health
    ├── me/                     GET /me
    ├── lectures/               REST /lectures, zapis w Firestore, statusy
    ├── storage/                Cloud Storage: sesje uploadu, podpisane adresy, pliki
    ├── transcription/          Speech-to-Text, podział ffmpeg, akapity
    └── summary/                Gemini: prompt, schemat, wywołanie
```

W module `lectures` każdy plik ma jedno zadanie:

| Plik | Zadanie |
|---|---|
| `lectures.controller.ts` | adresy i kody HTTP |
| `lectures.schemas.ts` | sprawdzanie danych wejściowych (zod) |
| `lectures.service.ts` | reguły: właściciel, limity, co wolno w danym statusie |
| `lecture-processing.service.ts` | przejścia statusów: transkrypcja i podsumowanie |
| `lectures.repository.ts` | zapytania do Firestore |
| `lecture.types.ts` | kształt dokumentu i odpowiedzi API |

## API

Każdy endpoint poza `/health` wymaga nagłówka `Authorization: Bearer <ID token>`.

| Endpoint | Co robi | Flow |
|---|---|---|
| `GET /health` | `{ ok: true }` | |
| `GET /me` | `{ uid, email }` | [auth](../flow/auth.md) |
| `GET /lectures` | 50 najnowszych wykładów | |
| `GET /lectures/:id` | jeden wykład | |
| `POST /lectures` | nowy wykład i adres sesji uploadu | [upload](../flow/upload.md) |
| `POST /lectures/:id/upload-complete` | sprawdza plik, startuje transkrypcję | [upload](../flow/upload.md) |
| `POST /lectures/:id/refresh` | posuwa przetwarzanie do przodu | [transcript](../flow/transcript.md) |
| `POST /lectures/:id/retry` | ponawia nieudany etap | [transcript](../flow/transcript.md), [summary](../flow/summary.md) |
| `GET /lectures/:id/transcript` | `{ text, segments }` | [transcript](../flow/transcript.md) |
| `GET /lectures/:id/summary` | `{ intro, concepts, assessment }` | [summary](../flow/summary.md) |
| `GET /lectures/:id/audio-url` | podpisany adres nagrania | [listen](../flow/listen.md) |
| `PATCH /lectures/:id` | zmiana tytułu i przedmiotu | |
| `DELETE /lectures/:id` | usuwa pliki i dokument | |

Błędy mają kształt `{ statusCode, message, error }`. Cudzy wykład daje `404`, a wywołanie w złym momencie (np. transkrypcja jeszcze niegotowa) `409`.

## Statusy wykładu

```
created ──> transcribing ──> summarizing ──> done
                 │                │
                 └──> failed <────┘     POST /retry wraca do nieudanego etapu
```

| Status | Znaczenie |
|---|---|
| `created` | trwa nagrywanie albo wysyłka |
| `transcribing` | pracuje Speech-to-Text |
| `summarizing` | pracuje Gemini |
| `done` | gotowe |
| `failed` | błąd; `error.stage` mówi, na którym etapie |

**W tle nic nie działa.** Cloud Run daje procesor tylko na czas żądania, więc przetwarzanie posuwa się do przodu, gdy frontend woła `refresh` ([012](../decisions/012-przetwarzanie-sterowane-zadaniami.md)). Przejścia statusów są transakcjami Firestore, dzięki czemu dwa równoległe żądania nie zrobią tego samego dwa razy.

## Dokument wykładu

Firestore, `lectures/{id}`:

```ts
{
  ownerUid: string;            // właściciel, uid z Firebase
  title: string;
  subject?: string | null;     // przedmiot
  status: 'created' | 'transcribing' | 'summarizing' | 'done' | 'failed';
  audio: { path; contentType; sizeBytes?; uploadedAt? };
  transcription?: {
    startedAt; finishedAt?;
    operationName?;            // zadanie w Speech-to-Text
    operationNames?;           // gdy zadań jest kilka
    parts?;                    // części długiego nagrania
    transcriptPath?; segmentsPath?; charCount?;
  };
  summary?: { startedAt; finishedAt?; model?; content?; inputTokens?; outputTokens? };
  error?: { stage: 'transcription' | 'summary'; message; at } | null;
  createdAt; updatedAt;
}
```

Odpowiedź API nie zawiera `ownerUid` ani ścieżek w buckecie.

## Zmienne środowiskowe

Każda ma wartość domyślną w `env.schema.ts`, a błędna zatrzymuje start aplikacji. Na Cloud Run pochodzą z `api/env.prod.yaml`.

| Zmienna | Na produkcji | Po co |
|---|---|---|
| `GCP_PROJECT_ID` | `lectora-517017` | projekt Google Cloud |
| `BUCKET` | `lectora-517017-recordings` | bucket nagrań |
| `CORS_ORIGINS` | adresy frontendu | kto może wołać API z przeglądarki |
| `MAX_UPLOAD_BYTES` | `524288000` | limit nagrania, 500 MiB |
| `STT_LOCATION`, `STT_MODEL` | `eu`, `chirp_3` | Speech-to-Text |
| `GEMINI_LOCATION`, `GEMINI_MODEL` | `global`, `gemini-helium` | podsumowania |
| `NODE_ENV` | `production` | logi w JSON |
| `PORT` | ustawia Cloud Run | lokalnie `3000` |

Sekretów nie ma, bo do usług Google loguje się konto usługi.

## Uruchomienie i wdrożenie

```bash
make dev-api      # http://localhost:3000
make deploy-api   # Cloud Run
```

Lokalnie potrzebne jest logowanie z impersonacją, opisane w [google-cloud.md](google-cloud.md#praca-lokalna).
