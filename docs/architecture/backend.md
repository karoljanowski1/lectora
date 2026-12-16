# Architektura: backend (NestJS na Cloud Run)

Decyzje: [006](../decisions/006-konto-uslugi-lectora-api.md), [008](../decisions/008-region-europe-west4.md), [009](../decisions/009-react-nest.md), [010](../decisions/010-logowanie-email-haslo.md), [011](../decisions/011-upload-podpisane-url.md), [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [013](../decisions/013-vertex-ai-gemini.md), [014](../decisions/014-dane-tylko-przez-backend.md)

## Diagram

```
                        Firebase Hosting (web/dist)
                                 │
                 ┌───────────────┼──────────────────────────────┐
                 │ Firebase Auth │ (e-mail + hasło, ID token)    │ PUT (podpisany URL)
                 ▼               ▼                               ▼
          identitytoolkit   Cloud Run: lectora-api (europe-west4)   Cloud Storage lectora-517017-recordings
                            konto: lectora-api@…                     (europe-west4)
                            ┌──────────────────────────┐              ▲   ▲
                            │ FirebaseAuthGuard        │              │   │ wynik JSON
                            │ LecturesController       │──────────────┘   │
                            │ ProcessingService ───────┼──> Speech-to-Text v2 (eu, BatchRecognize)
                            │                   ───────┼──> Vertex AI Gemini (europe-west4)
                            │                   ───────┼──> Firestore (europe-west4): lectures/{id}
                            └──────────────────────────┘
                                       │ stdout JSON
                                       ▼
                             Cloud Logging / Monitoring
```

## Moduły

Kod dzielimy na dwie części:
- `src/common/`: infrastruktura współdzielona, bez własnych endpointów (Firebase Admin, guardy, dekoratory, typy, później konfiguracja, logger i filtry błędów).
- `src/modules/`: funkcje aplikacji. Każdy moduł to folder z `*.module.ts`, kontrolerem i serwisami.

| Element | Gdzie | Odpowiedzialność | Stan |
|---|---|---|---|
| `FirebaseModule` | `common/firebase/` | `firebase-admin`: `Auth` jako provider (`FIREBASE_AUTH`), globalny | jest |
| `FirebaseAuthGuard` | `common/guards/` | globalny guard (`APP_GUARD` w `app.module.ts`), weryfikuje ID token | jest |
| `@Public()`, `@CurrentUser()` | `common/decorators/` | wyłączenie guarda, użytkownik z żądania | jest |
| `AuthUser` | `common/types/` | `{ uid, email }` | jest |
| `HealthModule` | `modules/health/` | `GET /health` (publiczny) | jest |
| `MeModule` | `modules/me/` | `GET /me` | jest |
| `ConfigModule` | `common/config/` | wczytanie i walidacja zmiennych środowiskowych (zod) | faza 2 |
| `LecturesModule` | `modules/lectures/` | REST `/lectures`, własność wykładu, repozytorium Firestore | faza 2 |
| `StorageModule` | `modules/storage/` | podpisane URL, odczyt/zapis/usuwanie obiektów (`@google-cloud/storage`) | faza 2 |
| `TranscriptionModule` | `modules/transcription/` | `BatchRecognize`, stan operacji, parsowanie wyniku (`@google-cloud/speech` v2) | faza 3 |
| `ProcessingModule` | `modules/processing/` | maszyna stanów `created → … → done/failed`, transakcje przejść | faza 3 |
| `SummaryModule` | `modules/summary/` | prompt, wywołanie Gemini, walidacja JSON (`@google/genai`) | faza 4 |

`ProcessingService` jest jedynym miejscem, które zmienia `status`. Kontroler tylko deleguje.

## API

| Metoda i ścieżka | Opis | Flow |
|---|---|---|
| `GET /health` | `{ ok: true }`, bez logowania | — |
| `GET /me` | `{ uid, email }` | [auth](../flow/auth.md) |
| `GET /lectures` | lista wykładów użytkownika (bez podsumowań), od najnowszych | — |
| `POST /lectures` | nowy wykład + podpisany URL | [record](../flow/record.md) |
| `POST /lectures/:id/upload-url` | nowy podpisany URL (gdy stary wygasł) | record |
| `POST /lectures/:id/upload-complete` | sprawdzenie pliku, start transkrypcji | record |
| `POST /lectures/:id/refresh` | posunięcie przetwarzania, zwraca wykład | record, [summary-ai](../flow/summary-ai.md) |
| `POST /lectures/:id/retry` | ponowienie etapu, który się nie udał | record, summary-ai |
| `GET /lectures/:id` | szczegóły wykładu z podsumowaniem (bez efektów ubocznych) | — |
| `GET /lectures/:id/transcript` | transkrypcja jako `text/plain` | record |
| `PATCH /lectures/:id` | zmiana tytułu | — |
| `DELETE /lectures/:id` | usunięcie dokumentu i plików | record |

Błędy mają format `{ statusCode, message }`. Cudzy albo nieistniejący wykład zwraca `404`.

## Model danych (Firestore)

Kolekcja `lectures`, dokument `{lectureId}` (auto-id):

```ts
interface LectureDoc {
  ownerUid: string;
  title: string;
  status: 'created' | 'transcribing' | 'summarizing' | 'done' | 'failed';
  createdAt: Timestamp;
  updatedAt: Timestamp;
  audio: { path: string; contentType: string; sizeBytes?: number };
  transcription?: {
    operationName: string;
    startedAt: Timestamp;
    finishedAt?: Timestamp;
    transcriptPath?: string;    // transcripts/{uid}/{id}.txt
    charCount?: number;
  };
  summary?: { /* patrz flow/summary-ai.md */ };
  error?: { stage: 'transcription' | 'summary'; message: string; at: Timestamp };
}
```

Indeks złożony (`firestore.indexes.json`): `ownerUid ASC, createdAt DESC` dla `GET /lectures`.

## Struktura plików (stan obecny)

```
api/
├── package.json
├── nest-cli.json
├── tsconfig.json
├── tsconfig.build.json
├── AGENTS.md, CLAUDE.md, .claude/, .agents/   # z nest new: wskazówki i skille dla asystentów AI
└── src/
    ├── main.ts                       # bootstrap, CORS (CORS_ORIGINS), PORT z env
    ├── app.module.ts                 # importy modułów + globalny FirebaseAuthGuard (APP_GUARD)
    ├── common/
    │   ├── firebase/
    │   │   └── firebase.module.ts    # initializeApp({ projectId }), provider FIREBASE_AUTH
    │   ├── guards/
    │   │   └── firebase-auth.guard.ts# Bearer <ID token> → verifyIdToken → request.user
    │   ├── decorators/
    │   │   ├── public.decorator.ts   # @Public(): endpoint bez logowania
    │   │   └── current-user.decorator.ts # @CurrentUser(): AuthUser z żądania
    │   └── types/
    │       └── auth-user.ts          # { uid, email }
    └── modules/
        ├── health/
        │   ├── health.module.ts
        │   └── health.controller.ts  # GET /health
        └── me/
            ├── me.module.ts
            └── me.controller.ts      # GET /me
```

Kolejne fazy dokładają pliki w tym samym układzie:

```
src/common/
  config/            config.module.ts, env.schema.ts (zod)       faza 2
  logger.ts          JSON z polem severity dla Cloud Logging     faza 5
  filters/           http-exception.filter.ts                    faza 5
src/modules/
  lectures/          lectures.module/controller/service/repository.ts, lecture.types.ts,
                     dto/ (create-lecture, update-lecture, lecture.response)   faza 2
  storage/           storage.service.ts (createUploadUrl, getMetadata, readText,
                     writeText, deletePrefix), storage.paths.ts               faza 2
  transcription/     transcription.service.ts (start, check), stt-result.parser.ts   faza 3
  processing/        processing.service.ts (startTranscription, advance, retry)      faza 3
  summary/           summary.service.ts, summary.prompt.ts, summary.schema.ts         faza 4
api/Dockerfile, .dockerignore, .env.example                                           faza 0/2
```

## Konfiguracja (zmienne środowiskowe)

| Zmienna | Przykład | Uwagi |
|---|---|---|
| `PORT` | `8080` | ustawia Cloud Run |
| `GCP_PROJECT_ID` | `lectora-517017` | |
| `BUCKET` | `lectora-517017-recordings` | bucket do utworzenia w fazie 0 (decyzja 017) |
| `CORS_ORIGINS` | `https://lectora-517017.web.app,https://lectora-517017.firebaseapp.com,http://localhost:5173` | |
| `STT_LOCATION` | `eu` | decyzja 005 |
| `STT_MODEL` | do ustalenia w fazie 3 | |
| `VERTEX_LOCATION` | `europe-west4` | decyzja 013 |
| `VERTEX_MODEL` | do ustalenia w fazie 4 | |
| `MAX_UPLOAD_BYTES` | `524288000` | 500 MB |
| `MAX_TRANSCRIPT_CHARS` | `400000` | |

Brak sekretów, więc Secret Manager nie jest potrzebny. Wszystkie usługi uwierzytelniają się przez ADC.

## Wdrożenie

```bash
make deploy-api
```

Co robi (`Makefile` w katalogu głównym):
```bash
gcloud run deploy lectora-api \
  --source api \
  --project lectora-517017 \
  --region europe-west4 \
  --service-account lectora-api@lectora-517017.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --timeout 300 --memory 512Mi --cpu 1 \
  --min-instances 0 --max-instances 3 \
  --env-vars-file api/env.prod.yaml \
  --quiet
```
- `--source api` wysyła katalog do Cloud Build, który buduje obraz z `api/Dockerfile` i zapisuje go w Artifact Registry (`cloud-run-source-deploy`).
- `api/Dockerfile`: dwa etapy na `node:24-slim` (npm 11). Pierwszy robi `npm ci`, `nest build` i `npm prune --omit=dev`, drugi uruchamia `node dist/main.js` jako użytkownik `node`.
- `api/env.prod.yaml`: `GCP_PROJECT_ID`, `GCP_REGION`, `CORS_ORIGINS`. Bez sekretów.
- `--env-vars-file` zastępuje wszystkie zmienne usługi, więc każda nowa zmienna musi trafić do tego pliku.
- URL usługi: `make api-url` (dziś `https://lectora-api-tus5zvzkwq-ez.a.run.app`).

Wymagania: `gcloud` zalogowany na konto z prawem do wdrażania w projekcie. Cloud Build działa na domyślnym koncie Compute (znany problem z decyzji 006, faza 5).

## Logowanie i monitoring
- Logger pisze JSON do stdout: `{ severity, message, lectureId, uid, stage }`. Cloud Logging sam rozpoznaje `severity`.
- Każde przejście statusu to jeden wpis `INFO`, każdy błąd zewnętrznej usługi to `ERROR` z kodem.
- W Monitoringu: metryka oparta na logach „przejścia do failed” z alertem e-mail. Pokazać na obronie.

## Uruchomienie lokalne
```bash
gcloud auth application-default login \
  --impersonate-service-account=lectora-api@lectora-517017.iam.gserviceaccount.com
cd api && cp .env.example .env && npm run start:dev
```
Lokalny backend pracuje na prawdziwym Firestore, Storage i API. Żeby oddzielić dane, można użyć osobnego bucketu lub prefiksu `dev/`. Impersonacja wymaga roli `roles/iam.serviceAccountTokenCreator` dla Twojego konta na `lectora-api`.
