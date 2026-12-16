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

| Moduł | Odpowiedzialność | Zależy od |
|---|---|---|
| `ConfigModule` | wczytanie i walidacja zmiennych środowiskowych (zod) | — |
| `FirebaseModule` | `firebase-admin`: `Auth` i `Firestore` jako providery | Config |
| `AuthModule` | globalny `FirebaseAuthGuard`, `@Public()`, `@CurrentUser()` | Firebase |
| `LecturesModule` | REST `/lectures`, własność wykładu, repozytorium Firestore | Firebase, Storage, Processing |
| `StorageModule` | podpisane URL, odczyt/zapis/usuwanie obiektów (`@google-cloud/storage`) | Config |
| `TranscriptionModule` | `BatchRecognize`, stan operacji, parsowanie wyniku (`@google-cloud/speech` v2) | Config, Storage |
| `SummaryModule` | prompt, wywołanie Gemini, walidacja JSON (`@google/genai`) | Config |
| `ProcessingModule` | maszyna stanów `created → … → done/failed`, transakcje przejść | Lectures repo, Transcription, Summary, Storage |
| `HealthModule` | `GET /health` (publiczny) | — |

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

## Struktura plików

```
api/
├── Dockerfile                    # multi-stage: build (node:22) → runtime (node:22-slim), USER node
├── .dockerignore
├── .env.example                  # lista zmiennych, bez sekretów
├── package.json
├── nest-cli.json
├── tsconfig.json
├── tsconfig.build.json
├── src/
│   ├── main.ts                   # bootstrap, CORS, ValidationPipe, logger JSON, PORT z env
│   ├── app.module.ts
│   ├── config/
│   │   ├── config.module.ts
│   │   └── env.schema.ts         # zod: walidacja zmiennych przy starcie
│   ├── firebase/
│   │   ├── firebase.module.ts
│   │   └── firebase.providers.ts # initializeApp({ projectId }), tokeny FIREBASE_AUTH, FIRESTORE
│   ├── auth/
│   │   ├── auth.module.ts
│   │   ├── firebase-auth.guard.ts
│   │   ├── public.decorator.ts
│   │   ├── current-user.decorator.ts
│   │   └── auth-user.ts          # { uid, email }
│   ├── me/
│   │   └── me.controller.ts
│   ├── lectures/
│   │   ├── lectures.module.ts
│   │   ├── lectures.controller.ts
│   │   ├── lectures.service.ts   # getOwned(), list(), create(), delete()
│   │   ├── lectures.repository.ts# jedyne miejsce z wywołaniami Firestore
│   │   ├── lecture.types.ts      # LectureDoc, LectureStatus
│   │   └── dto/
│   │       ├── create-lecture.dto.ts
│   │       ├── update-lecture.dto.ts
│   │       └── lecture.response.ts  # kształt odpowiedzi (kopiowany do web/)
│   ├── storage/
│   │   ├── storage.module.ts
│   │   ├── storage.service.ts    # createUploadUrl, getMetadata, readText, writeText, deletePrefix
│   │   └── storage.paths.ts      # recordingPath(uid,id), sttOutputPrefix, transcriptPath
│   ├── transcription/
│   │   ├── transcription.module.ts
│   │   ├── transcription.service.ts  # start(), check()
│   │   └── stt-result.parser.ts      # JSON z GCS → tekst
│   ├── summary/
│   │   ├── summary.module.ts
│   │   ├── summary.service.ts    # generate(), ponowienia
│   │   ├── summary.prompt.ts
│   │   └── summary.schema.ts     # responseSchema dla Gemini + schemat zod
│   ├── processing/
│   │   ├── processing.module.ts
│   │   └── processing.service.ts # startTranscription(), advance(), retry()
│   ├── health/
│   │   └── health.controller.ts
│   └── common/
│       ├── logger.ts             # JSON z polem severity dla Cloud Logging
│       └── http-exception.filter.ts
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

`make deploy-api`:
```bash
gcloud run deploy lectora-api \
  --source api \
  --region europe-west4 \
  --service-account lectora-api@lectora-517017.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --timeout 300 --memory 512Mi --cpu 1 \
  --min-instances 0 --max-instances 3 \
  --env-vars-file api/env.prod.yaml \
  --project lectora-517017
```
`--source` buduje obraz w Cloud Build i zapisuje go w Artifact Registry.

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
