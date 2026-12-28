# Plan implementacji

Każda faza kończy się czymś, co działa na produkcji (Cloud Run + Hosting) i co da się pokazać. Role IAM dodajemy dopiero w fazie, która ich potrzebuje (decyzja [006](decisions/006-konto-uslugi-lectora-api.md)).

## Faza 0: szkielet repo
- [x] Monorepo: `api/` (`nest new`), `web/` (`npm create vite@latest web -- --template react-ts`), `docs/`.
- [x] Bucket nagrań (decyzja 017), utworzony 2026-12-21:
  ```bash
  gcloud storage buckets create gs://lectora-517017-recordings --project lectora-517017 \
    --location europe-west4 --uniform-bucket-level-access --public-access-prevention
  ```
- [x] `firebase.json` (Hosting), `.firebaserc` (`lectora-517017`).
- [x] `Makefile`: `dev-api`, `dev-web`, `deploy-api`, `deploy-web`, `deploy`, `api-url`.
- [x] `api/Dockerfile`, `api/env.prod.yaml`, `GET /health`.
- [x] Pierwszy `make deploy-api` i `make deploy-web` (rewizja `lectora-api-00006`, https://lectora-517017.web.app).
- [x] Faza 2: `firestore.rules` z `allow read, write: if false`, `firestore.indexes.json`, sekcja `firestore` w `firebase.json`, `make deploy-rules` (wdrożone 2026-12-21).

**Gotowe, gdy:** `curl $API/health` zwraca `{ ok: true }`.

## Faza 1: logowanie ([flow/auth](flow/auth.md))
- [x] Nest: `FirebaseModule`, `FirebaseAuthGuard` (globalny), `@Public()`, `@CurrentUser()`, `GET /me`, `GET /health`, CORS.
- [x] Web: shadcn, strona główna, `lib/firebase.ts`, `AuthProvider`, login i register (zod), dashboard z `GET /me`, `RequireAuth`, `api()` (struktura w [architecture/frontend.md](architecture/frontend.md)).
- [ ] Authorized domains w Firebase.
- [x] `make deploy-web`.

**IAM:** brak.
**Gotowe, gdy:** po rejestracji na `lectora-517017.web.app` strona pokazuje e-mail pobrany z `GET /me`.

## Faza 2: wykłady i upload na bieżąco ([flow/record](flow/record.md), kroki 1–4, decyzja 018)
- [x] IAM (nadane 2026-12-21):
  ```bash
  SA=lectora-api@lectora-517017.iam.gserviceaccount.com
  gcloud projects add-iam-policy-binding lectora-517017 --member=serviceAccount:$SA --role=roles/datastore.user
  gcloud storage buckets add-iam-policy-binding gs://lectora-517017-recordings --member=serviceAccount:$SA --role=roles/storage.objectAdmin
  # lokalny backend przez impersonację:
  gcloud iam service-accounts add-iam-policy-binding $SA --member=user:<twój e-mail> --role=roles/iam.serviceAccountTokenCreator
  ```
- [x] Bucket `lectora-517017-recordings` (faza 0) i jego CORS: `PUT`, nagłówki `Content-Range` i `Range` (`infra/storage-cors.json`, `make storage-cors`).
- [x] Nest: `ConfigModule` (zod), `StorageModule`, `LecturesModule` (repozytorium, `POST /lectures`, `GET /lectures`, `GET /lectures/:id`, `PATCH /lectures/:id`, `upload-complete`, `DELETE`), `StorageService.createUploadSession` (resumable, z `origin`), lista `ALLOWED_AUDIO_TYPES`, indeks Firestore (decyzja 020). `upload-session` odłożony.
- [x] `make deploy-api` z nowymi zmiennymi (`BUCKET`, `MAX_UPLOAD_BYTES`, `NODE_ENV`): `lectora-api-00007-q8k`, potem z transkrypcją `lectora-api-00008-8wv` (2026-12-21).
- [x] Web: nagrywanie dźwięku karty bez wysyłki (`RecordPage` na `/record`, `recorder.ts`, `useRecorder.ts`, `RecordingPlayer.tsx`; decyzja 019, bez IndexedDB).
- [x] Web: `upload.ts` i `lectureUpload.ts` z paczkami 256 KiB w trakcie nagrywania (podpięte pod `onChunk`), `LecturesPage` na `/lectures` (2026-12-21).
- [x] Web: `LecturePage` na `/lectures/:id` z odsłuchem przez podpisany URL (decyzja 022), edycja tytułu i przedmiotu (2026-12-21). Lokalnie odsłuch wymaga ADC z impersonacją (włączone i sprawdzone 2026-12-21).
- [x] IAM: `roles/iam.serviceAccountTokenCreator` dla `lectora-api@` na sobie samym (podpisy na Cloud Run), nadane i sprawdzone 2026-12-21.
- [ ] Web: upload gotowego pliku paczkami 8 MiB.
- [x] Sprawdzić, czy `fetch` widzi odpowiedź `308` i nagłówek `Range` z GCS: widzi (decyzja 021).
- [x] `upload-complete` na tym etapie tylko sprawdza plik i zostawia status `created`.

**Gotowe, gdy:** w trakcie nagrywania licznik „wysłano” rośnie, po zatrzymaniu plik `recordings/{uid}/{id}/audio` jest w buckecie i da się go odtworzyć, a lista pokazuje wykład. Lokalnie spełnione 2026-12-21 (nagranie 31,7 s, plik w GCS identyczny z pobranym). Na produkcji brakuje `make deploy`.

## Faza 3: transkrypcja ([flow/record](flow/record.md), kroki 5–6)
- [x] Sprawdzić dostępność modeli dla `pl-PL` w `eu` i ustawić `STT_MODEL`: `chirp_3` (decyzja 023).
- [x] IAM: `roles/speech.client` dla `lectora-api` (2026-12-21). Jeśli `BatchRecognize` zgłosi brak dostępu do bucketu, dodatkowo `roles/storage.objectAdmin` na buckecie dla agenta usługi Speech (decyzja 006).
- [x] Nest: `TranscriptionModule` (`start`, `check`, parser wyniku), `LectureProcessingService.startTranscription` i `advance` (kończy w `done`, decyzja 023), `POST /refresh`, `GET /transcript`, `POST /retry`.
- [ ] Sprawdzić na prawdziwym pliku WebM/Opus (zrobione 2026-12-21) i M4A, czy `autoDecodingConfig` działa (decyzja 016). Jeśli nie, dodać ffmpeg i napisać nową decyzję.
- [x] Web: polling `refresh` co 10 s na `/lectures/:id`, status na liście, karta „Transkrypcja” z przyciskiem „Transkrybuj” / „Spróbuj ponownie”.
- [x] Ręczne sprawdzenie parsera na prawdziwym wyniku STT (6 minut wykładu, 2026-12-28).
- [x] Akapity i znaczniki czasu, `POST /retranscribe`, przewijanie nagrania z transkrypcji (decyzja 027), podział nagrań ponad 19 minut (decyzja 028). Wdrożone 2026-12-28: rewizja `lectora-api-00010-6wp`, w obrazie ffmpeg 5.1.9 z Debiana 12.
- [ ] Na produkcji: nagranie ponad 19 minut (w logach „Nagranie podzielone”).

**Gotowe, gdy:** 1-minutowe nagranie kończy się czytelną polską transkrypcją w UI.

## Faza 4: podsumowanie AI ([flow/summary-ai](flow/summary-ai.md))
- [x] `gcloud services enable aiplatform.googleapis.com` (Agent Platform API), `roles/aiplatform.user` dla `lectora-api` (2026-12-21).
- [x] Dostępność modeli: w `europe-west4` i `eu` brak Helium; `gemini-helium` w `global` (decyzje 024, 025).
- [x] Nest: `SummaryModule` (prompt, schemat zod → JSON Schema, ponowienia przy 429), `advance` (`summarizing → done`, przejęcie porzuconego podsumowania), `GET /lectures/:id/summary`, `retry` dla podsumowania.
- [x] Web: tab „Podsumowanie” (wstęp, pojęcia, egzamin i zaliczenie), wyszukiwarka, „Kopiuj jako Markdown”.
- [x] `make deploy` z `GEMINI_MODEL` i `GEMINI_LOCATION`: rewizja `lectora-api-00009-v5j` (2026-12-21). Podsumowanie na produkcji w dniu wdrożenia trafiało na 429.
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
Logowanie Google, linkiem i MFA, udostępnianie notatek innym, nagrywanie z mikrofonu i odzyskiwanie nagrania po zamknięciu karty (decyzja 019), aplikacja desktop i CLI, przetwarzanie w tle bez otwartej karty (ścieżka rozwoju w decyzji 012).
