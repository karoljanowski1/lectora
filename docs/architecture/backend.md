# Architektura: backend (NestJS na Cloud Run)

Decyzje: [006](../decisions/006-konto-uslugi-lectora-api.md), [008](../decisions/008-region-europe-west4.md), [009](../decisions/009-react-nest.md), [010](../decisions/010-logowanie-email-haslo.md), [018](../decisions/018-upload-na-biezaco-resumable.md), [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [013](../decisions/013-vertex-ai-gemini.md), [014](../decisions/014-dane-tylko-przez-backend.md), [019](../decisions/019-dzwiek-karty-bez-indexeddb.md), [020](../decisions/020-api-wykladow-firebase-admin.md), [021](../decisions/021-fetch-308-gcs.md)

Szczegóły każdej usługi Google (konfiguracja, IAM, komendy): [google-cloud.md](google-cloud.md).

## Diagram

```
                        Firebase Hosting (web/dist)
                                 │
                 ┌───────────────┼──────────────────────────────┐
                 │ Firebase Auth │ (e-mail + hasło, ID token)    │ PUT paczek (sesja resumable)
                 ▼               ▼                               ▼
          identitytoolkit   Cloud Run: lectora-api (europe-west4)   Cloud Storage lectora-517017-recordings
                            konto: lectora-api@…                     (europe-west4)
                            ┌──────────────────────────┐              ▲   ▲
                            │ FirebaseAuthGuard        │              │   │ wynik JSON
                            │ LecturesController       │──────────────┘   │
                            │ ProcessingService ───────┼──> Speech-to-Text v2 (eu, BatchRecognize)
                            │                   ───────┼──> Agent Platform: Gemini Helium (global)
                            │                   ───────┼──> Firestore (europe-west4): lectures/{id}
                            └──────────────────────────┘
                                       │ stdout JSON
                                       ▼
                             Cloud Logging / Monitoring
```

## Moduły

Kod dzielimy na dwie części:
- `src/common/`: infrastruktura współdzielona, bez własnych endpointów (konfiguracja, Firebase Admin, guardy, dekoratory, typy, później logger i filtry błędów).
- `src/modules/`: funkcje aplikacji. Każdy moduł to folder z `*.module.ts`, kontrolerem i serwisami.

| Element | Gdzie | Odpowiedzialność | Stan |
|---|---|---|---|
| `FirebaseModule` | `common/firebase/` | `firebase-admin`, globalny: `FIREBASE_APP`, `FIREBASE_AUTH`, `FIRESTORE` (decyzja 020) | jest |
| `FirebaseAuthGuard` | `common/guards/` | globalny guard (`APP_GUARD` w `app.module.ts`), weryfikuje ID token | jest |
| `@Public()`, `@CurrentUser()` | `common/decorators/` | wyłączenie guarda, użytkownik z żądania | jest |
| `AuthUser` | `common/types/` | `{ uid, email }` | jest |
| `HealthModule` | `modules/health/` | `GET /health` (publiczny) | jest |
| `MeModule` | `modules/me/` | `GET /me` | jest |
| `ConfigModule` | `@nestjs/config` + `common/config/env.schema.ts` | wczytanie `.env` i walidacja zmiennych (zod), globalny | jest (2026-12-21) |
| `LecturesModule` | `modules/lectures/` | REST `/lectures`, własność wykładu, repozytorium Firestore | jest (2026-12-21) |
| `StorageModule` | `modules/storage/` | sesje resumable uploadu, metadane, usuwanie (`getStorage()` z `firebase-admin`) | jest (2026-12-21) |
| `TranscriptionModule` | `modules/transcription/` | `BatchRecognize`, stan operacji, parsowanie wyniku (`@google-cloud/speech` v2) | faza 3 |
| `ProcessingModule` | `modules/processing/` | maszyna stanów `created → … → done/failed`, transakcje przejść | faza 3 |
| `SummaryModule` | `modules/summary/` | prompt, wywołanie Gemini, walidacja JSON (`@google/genai`) | faza 4 |

`ProcessingService` jest jedynym miejscem, które zmienia `status`. Kontroler tylko deleguje.

## API

| Metoda i ścieżka | Opis | Flow |
|---|---|---|
| `GET /health` | `{ ok: true }`, bez logowania | — |
| `GET /me` | `{ uid, email }` | [auth](../flow/auth.md) |
| `GET /lectures` | lista wykładów użytkownika (bez podsumowań), 50 najnowszych | — |
| `POST /lectures` | nowy wykład + adres sesji resumable uploadu (na starcie nagrywania) | [record](../flow/record.md) |
| `POST /lectures/:id/upload-session` | **odłożone** (decyzja 020): nowa sesja uploadu, gdy stara wygasła | record |
| `POST /lectures/:id/upload-complete` | sprawdzenie pliku i start transkrypcji (`transcribing`); idempotentne (decyzja 023) | record |
| `POST /lectures/:id/refresh` | sprawdza operację STT; po sukcesie zapisuje tekst, ustawia `summarizing` i liczy podsumowanie Gemini (`done`); przejmuje `summarizing` porzucone ponad 5 min | record, [summary-ai](../flow/summary-ai.md) |
| `POST /lectures/:id/retry` | ponawia etap: transkrypcję (błąd, nagranie `created` z uploadem, wiszące ponad 1 h) albo podsumowanie (błąd, `done` bez podsumowania, `summarizing` ponad 5 min) | record, summary-ai |
| `POST /lectures/:id/retranscribe` | transkrypcja od nowa dla `done` bez znaczników czasu; podsumowanie zostaje, przy błędzie wraca poprzednia transkrypcja; inaczej `409` (decyzja 027) | record |
| `GET /lectures/:id` | szczegóły wykładu z podsumowaniem (bez efektów ubocznych) | — |
| `GET /lectures/:id/transcript` | transkrypcja `{ text, segments }` z `transcripts/{uid}/{id}.txt` i `.segments.json` (akapity z czasem, `null` dla starszych; decyzja 027); `409`, gdy jeszcze nie gotowa | record |
| `GET /lectures/:id/summary` | podsumowanie `{ intro, concepts, assessment }` z dokumentu; `409`, gdy jeszcze nie ma | summary-ai |
| `GET /lectures/:id/audio-url` | podpisany URL V4 do odsłuchu `{ url, expiresAt }`, 30 min; `409`, gdy upload niepotwierdzony; `503`, gdy nie da się podpisać (decyzja 022) | — |
| `PATCH /lectures/:id` | zmiana tytułu i/lub przedmiotu: `{ title?, subject? }`, co najmniej jedno pole; pusty `subject` albo `null` czyści przedmiot | — |
| `DELETE /lectures/:id` | usunięcie dokumentu i plików | record |

Błędy mają format `{ statusCode, message, error }`. Cudzy albo nieistniejący wykład zwraca `404`.

Zrobione w fazie 2 (2026-12-21): `GET /lectures`, `POST /lectures`, `GET /lectures/:id`, `PATCH /lectures/:id`, `POST /lectures/:id/upload-complete`, `DELETE /lectures/:id`, a potem `GET /lectures/:id/audio-url` i pole `subject`.

Przykłady:

```
POST /lectures
Authorization: Bearer <ID token>
{ "title": "Bazy danych, wykład 7", "contentType": "audio/webm;codecs=opus" }

201
{ "lecture": { "id": "rjJ5TZf7GrMk0z3MPcpC", "title": "Bazy danych, wykład 7", "status": "created",
               "audio": { "contentType": "audio/webm", "sizeBytes": null, "uploaded": false },
               "createdAt": "2026-12-21T11:51:52.779Z", "updatedAt": "2026-12-21T11:51:52.779Z" },
  "upload": { "sessionUrl": "https://storage.googleapis.com/upload/storage/v1/b/lectora-517017-recordings/o?uploadType=resumable&upload_id=…" } }

POST /lectures  { "title": "", "contentType": "video/mp4" }
400 { "statusCode": 400, "error": "Bad Request",
      "message": ["title: Too small: expected string to have >=1 characters", "contentType: Nieobsługiwany format audio"] }

POST /lectures/:id/upload-complete   (zanim przeglądarka zamknęła sesję)
400 { "statusCode": 400, "error": "Bad Request", "message": "Upload not finished" }
```

## Model danych (Firestore)

Kolekcja `lectures`, dokument `{lectureId}` (auto-id):

```ts
interface LectureDoc {
  ownerUid: string;
  title: string;
  subject?: string | null;    // przedmiot, np. „Analiza matematyczna” (max 100 znaków)
  status: 'created' | 'transcribing' | 'summarizing' | 'done' | 'failed';
  createdAt: Timestamp;
  updatedAt: Timestamp;
  audio: {
    path: string;               // recordings/{uid}/{id}/audio
    contentType: string;        // bez ;codecs=…
    sizeBytes?: number;         // zadeklarowany przy pliku, rzeczywisty po upload-complete
    uploadedAt?: Timestamp;     // upload-complete potwierdził obiekt
  };
  transcription?: {
    operationName: string;
    startedAt: Timestamp;
    finishedAt?: Timestamp;
    transcriptPath?: string;    // transcripts/{uid}/{id}.txt
    segmentsPath?: string;      // transcripts/{uid}/{id}.segments.json (decyzja 027)
    charCount?: number;
    operationNames?: string[];  // gdy części > 5, kilka operacji
    parts?: { path; start }[];  // części długiego nagrania w stt-input/ (decyzja 028)
    previous?: { … };           // poprzednia transkrypcja, tylko w trakcie ponownej
  };
  summary?: { startedAt; finishedAt?; model?; content?: { intro; concepts; assessment }; inputTokens?; outputTokens? }; // flow/summary-ai.md
  error?: { stage: 'transcription' | 'summary'; message: string; at: Timestamp } | null;
}
```

Indeks złożony (`firestore.indexes.json`, wdrożony `make deploy-rules`): `ownerUid ASC, createdAt DESC` dla `GET /lectures`. Reguły (`firestore.rules`): wszystko zablokowane dla klienta (decyzja 014).

## Struktura plików (stan obecny)

```
api/
├── package.json
├── nest-cli.json
├── tsconfig.json
├── tsconfig.build.json
├── AGENTS.md, CLAUDE.md, .claude/, .agents/   # z nest new: wskazówki i skille dla asystentów AI
└── src/
    ├── main.ts                       # bootstrap, StandardSchemaValidationPipe, CORS i PORT z ConfigService, shutdown hooks
    ├── app.module.ts                 # ConfigModule, importy modułów + globalny FirebaseAuthGuard (APP_GUARD)
    ├── common/
    │   ├── config/
    │   │   └── env.schema.ts         # zod: PORT, GCP_PROJECT_ID, BUCKET, CORS_ORIGINS, MAX_UPLOAD_BYTES, NODE_ENV
    │   ├── firebase/
    │   │   └── firebase.module.ts    # initializeApp (ADC), providery FIREBASE_APP, FIREBASE_AUTH, FIRESTORE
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
        ├── me/
        │   ├── me.module.ts
        │   └── me.controller.ts      # GET /me
        ├── storage/
        │   ├── storage.module.ts
        │   ├── storage.service.ts    # sesje uploadu, metadane, podpisany URL, readText/writeText, usuwanie
        │   └── storage.paths.ts      # recordings/, stt-output/, transcripts/ dla wykładu
        ├── transcription/
        │   ├── transcription.module.ts
        │   ├── audio-splitter.service.ts # ffmpeg: części po 18 min (decyzja 028)
        │   ├── transcript-segments.ts # akapity z czasów słów (decyzja 027)
        │   └── transcription.service.ts # Speech-to-Text v2: start (BatchRecognize), check, parseOutput
        └── lectures/
            ├── lectures.module.ts
            ├── lectures.controller.ts# /lectures: POST, GET, GET :id, GET :id/audio-url, GET :id/transcript, GET :id/summary, PATCH :id, POST :id/{upload-complete,refresh,retry,retranscribe}, DELETE :id
            ├── lecture-processing.service.ts # start transkrypcji (rezerwacja w transakcji) i advance przy refresh
            ├── lectures.service.ts   # reguły: limit rozmiaru, origin sesji, własność (404)
            ├── lectures.repository.ts# Firestore: create, get, listByOwner, update, transition (transakcja), delete
            ├── lectures.schemas.ts   # zod: createLectureSchema, updateLectureSchema, lectureIdSchema, ALLOWED_AUDIO_TYPES
            └── lecture.types.ts      # LectureDoc (Firestore), LectureResponse (API)
```

Pliki obok `src/`: `.env.example` (zmienne lokalne), `env.prod.yaml` (zmienne Cloud Run).

Kolejne fazy dokładają pliki w tym samym układzie:

```
src/common/
  logger.ts          JSON z polem severity dla Cloud Logging     faza 5
  filters/           http-exception.filter.ts                    faza 5
src/modules/
  summary/           summary.service.ts, summary.prompt.ts, summary.schema.ts         faza 4
```

## Konfiguracja (zmienne środowiskowe)

| Zmienna | Przykład | Uwagi |
|---|---|---|
| `NODE_ENV` | `production` | na Cloud Run; lokalnie domyślnie `development` |
| `PORT` | `8080` | ustawia Cloud Run; lokalnie domyślnie `3000` |
| `GCP_PROJECT_ID` | `lectora-517017` | |
| `BUCKET` | `lectora-517017-recordings` | bucket utworzony 2026-12-21 (decyzja 017) |
| `CORS_ORIGINS` | `https://lectora-517017.web.app,https://lectora-517017.firebaseapp.com,http://localhost:5173` | |
| `STT_LOCATION` | `eu` | decyzja 005 |
| `STT_MODEL` | `chirp_3` | decyzja 023 |
| `GEMINI_MODEL` | `gemini-helium` | decyzja 024 |
| `GEMINI_LOCATION` | `global` | decyzja 025 (Helium tylko w `global`/`us`) |
| `VERTEX_LOCATION` | `europe-west4` | decyzja 013 |
| `VERTEX_MODEL` | do ustalenia w fazie 4 | |
| `MAX_UPLOAD_BYTES` | `524288000` | 500 MB |
| `MAX_TRANSCRIPT_CHARS` | `400000` | |

`STT_*` są w schemacie od 2026-12-21. Zmienne fazy 4 (`VERTEX_*`, `MAX_TRANSCRIPT_CHARS`) dojdą razem z kodem. Każda zmienna ma wartość domyślną w `env.schema.ts`, a zła wartość zatrzymuje start z komunikatem „Niepoprawne zmienne środowiskowe”.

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
- `api/env.prod.yaml`: `GCP_PROJECT_ID`, `GCP_REGION`, `CORS_ORIGINS`, `NODE_ENV`, `BUCKET`, `MAX_UPLOAD_BYTES`. Bez sekretów. Zmienne fazy 2 trafią na Cloud Run przy najbliższym `make deploy-api`.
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
Lokalny backend pracuje na prawdziwym Firestore, Storage i API. Żeby oddzielić dane, można użyć osobnego bucketu lub prefiksu `dev/`. Impersonacja wymaga roli `roles/iam.serviceAccountTokenCreator` dla Twojego konta na `lectora-api` (nadana 2026-12-21). Bez `--impersonate-service-account` backend działa ze zwykłymi uprawnieniami konta dewelopera. Tak był testowany 2026-12-21, więc brakujące role `lectora-api` wyjdą dopiero na Cloud Run albo przy impersonacji.

`api/.env` nie jest wymagany: wartości domyślne w `env.schema.ts` wskazują na projekt `lectora-517017`.
