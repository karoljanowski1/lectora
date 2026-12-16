# Plan implementacji

Każda faza kończy się czymś, co działa na produkcji (Cloud Run + Hosting) i co da się pokazać. Role IAM dodajemy dopiero w fazie, która ich potrzebuje (decyzja [006](decisions/006-konto-uslugi-lectora-api.md)).

## Faza 0: szkielet repo
- [x] Monorepo: `api/` (`nest new`), `web/` (`npm create vite@latest web -- --template react-ts`), `docs/`.
- [ ] Bucket nagrań (decyzja 017):
  ```bash
  gcloud storage buckets create gs://lectora-517017-recordings --project lectora-517017 \
    --location europe-west4 --uniform-bucket-level-access --public-access-prevention
  ```
- [x] `firebase.json` (Hosting), `.firebaserc` (`lectora-517017`).
- [x] `Makefile`: `dev-api`, `dev-web`, `deploy-api`, `deploy-web`, `deploy`, `api-url`.
- [x] `api/Dockerfile`, `api/env.prod.yaml`, `GET /health`.
- [ ] Pierwszy `make deploy-api` i `make deploy-web`.
- [ ] Faza 2: `firestore.rules` z `allow read, write: if false`, `firestore.indexes.json`, sekcja `firestore` w `firebase.json`, `make deploy-rules`.

**Gotowe, gdy:** `curl $API/health` zwraca `{ ok: true }`.

## Faza 1: logowanie ([flow/auth](flow/auth.md))
- [x] Nest: `FirebaseModule`, `FirebaseAuthGuard` (globalny), `@Public()`, `@CurrentUser()`, `GET /me`, `GET /health`, CORS.
- [x] Web: shadcn, strona główna, `lib/firebase.ts`, `AuthProvider`, login i register (zod), dashboard z `GET /me`, `RequireAuth`, `api()` (struktura w [architecture/frontend.md](architecture/frontend.md)).
- [ ] Authorized domains w Firebase.
- [ ] `make deploy-web`.

**IAM:** brak.
**Gotowe, gdy:** po rejestracji na `lectora-517017.web.app` strona pokazuje e-mail pobrany z `GET /me`.

## Faza 2: wykłady i upload ([flow/record](flow/record.md), kroki 1–3)
- [ ] IAM:
  ```bash
  SA=lectora-api@lectora-517017.iam.gserviceaccount.com
  gcloud projects add-iam-policy-binding lectora-517017 --member=serviceAccount:$SA --role=roles/datastore.user
  gcloud storage buckets add-iam-policy-binding gs://lectora-517017-recordings --member=serviceAccount:$SA --role=roles/storage.objectAdmin
  gcloud iam service-accounts add-iam-policy-binding $SA --member=serviceAccount:$SA --role=roles/iam.serviceAccountTokenCreator
  # lokalny backend przez impersonację:
  gcloud iam service-accounts add-iam-policy-binding $SA --member=user:<twój e-mail> --role=roles/iam.serviceAccountTokenCreator
  ```
- [ ] CORS bucketu (`infra/storage-cors.json`).
- [ ] Nest: `StorageModule`, `LecturesModule` (repozytorium, `POST /lectures`, `GET /lectures`, `GET /lectures/:id`, `PATCH /lectures/:id`, `upload-url`, `DELETE`), lista `ALLOWED_AUDIO_TYPES`, indeks Firestore.
- [ ] Web: `features/recording/` (`RecordPage` na `/record`, nagrywanie, upload z paskiem postępu), `features/lectures/` (`LecturesPage` na `/lectures`, `LecturePage` na `/l/:id`, na razie sam status).
- [ ] `upload-complete` na tym etapie tylko sprawdza plik i zostawia status `created`.

**Gotowe, gdy:** nagranie z przeglądarki ląduje w `recordings/{uid}/{id}/audio`, a lista pokazuje wykład.

## Faza 3: transkrypcja ([flow/record](flow/record.md), kroki 4–5)
- [ ] Sprawdzić dostępność modeli dla `pl-PL` w `eu` i ustawić `STT_MODEL` (decyzja 005).
- [ ] IAM: `roles/speech.client` dla `lectora-api`. Jeśli `BatchRecognize` zgłosi brak dostępu do bucketu, dodatkowo `roles/storage.objectAdmin` na buckecie dla agenta usługi Speech (decyzja 006).
- [ ] Nest: `TranscriptionModule` (`start`, `check`, parser wyniku), `ProcessingService.startTranscription` i `advance` (na razie kończy się po zapisie transkrypcji), `POST /refresh`, `GET /transcript`, `POST /retry`.
- [ ] Sprawdzić na prawdziwym pliku WebM/Opus i M4A, czy `autoDecodingConfig` działa (decyzja 016). Jeśli nie, dodać ffmpeg i napisać nową decyzję.
- [ ] Web: `useLecturePolling`, `StatusBadge`, zakładka „Transkrypcja”.
- [ ] Ręczne sprawdzenie parsera na prawdziwym wyniku STT (zapisany JSON z bucketu).

**Gotowe, gdy:** 1-minutowe nagranie kończy się czytelną polską transkrypcją w UI.

## Faza 4: podsumowanie AI ([flow/summary-ai](flow/summary-ai.md))
- [ ] `gcloud services enable aiplatform.googleapis.com`, `roles/aiplatform.user` dla `lectora-api` (decyzja 013).
- [ ] Sprawdzić dostępność modelu Gemini w `europe-west4` i ustawić `VERTEX_MODEL`.
- [ ] Nest: `SummaryModule` (prompt, schemat, zod, ponowienia), dokończenie `advance` (`summarizing → done`, przejęcie porzuconego podsumowania).
- [ ] Web: `SummaryView` (zakładki), „Kopiuj jako Markdown”.
- [ ] Próba na prawdziwym 90-minutowym wykładzie: czas, liczba tokenów, koszt. Wynik zapisać w README.

**Gotowe, gdy:** pełny przebieg od nagrania do notatek działa bez ręcznej ingerencji.

## Faza 5: domknięcie pod zaliczenie
- [ ] Osobne konto dla Cloud Build zamiast domyślnego konta Compute z `roles/editor` (znany problem z decyzji 006).
- [ ] Monitoring: metryka logów „status → failed” i alert e-mail. Dashboard Cloud Run (żądania, opóźnienia, błędy).
- [ ] Reguła cyklu życia bucketu dla `stt-output/`.
- [ ] Opcjonalnie: Cloud Build trigger z GitHuba (CI/CD) i/lub Terraform dla IAM, bucketu i reguł.
- [ ] README: diagram (z [architecture/backend.md](architecture/backend.md)), instrukcja uruchomienia, szacunek kosztów z kalkulatora GCP.
- [ ] Nagranie demo jako zapas na prezentację.

## Poza zakresem (świadomie)
Logowanie Google, linkiem i MFA, udostępnianie notatek innym, nagrywanie dźwięku systemowego, aplikacja desktop i CLI, przetwarzanie w tle bez otwartej karty (ścieżka rozwoju w decyzji 012).
