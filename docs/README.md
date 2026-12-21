# Lectora: dokumentacja

Aplikacja web dla studentów: nagranie wykładu w przeglądarce, transkrypcja (Speech-to-Text v2) i podsumowanie AI (Gemini w Vertex AI). Frontend React na Firebase Hosting, backend NestJS na Cloud Run, dane w Firestore i Cloud Storage. Projekt GCP `lectora-517017`, region `europe-west4`.

## Spis

- [plan.md](plan.md): plan implementacji w fazach
- Flow
  - [flow/auth.md](flow/auth.md): rejestracja, logowanie, weryfikacja tokenu w Nest
  - [flow/record.md](flow/record.md): nagranie, upload, transkrypcja
  - [flow/summary-ai.md](flow/summary-ai.md): podsumowanie przez Gemini
- Architektura
  - [architecture/backend.md](architecture/backend.md): moduły Nest, API, model danych, struktura plików, wdrożenie
  - [architecture/frontend.md](architecture/frontend.md): trasy, przepływ danych, struktura plików, wdrożenie
  - [architecture/google-cloud.md](architecture/google-cloud.md): **wszystkie usługi Google Cloud i Firebase**: konfiguracja, IAM, komendy, testy (do prezentacji)
- [decisions/](decisions/README.md): decyzje o usługach i architekturze (ADR)

## Struktura repozytorium

```
lectora-1/
├── api/                    # NestJS → Cloud Run (architecture/backend.md)
├── web/                    # React + Vite → Firebase Hosting (architecture/frontend.md)
├── infra/
│   └── storage-cors.json   # CORS bucketu dla uploadu z przeglądarki
├── docs/
├── firebase.json           # Firebase Hosting (web/dist) + Firestore (reguły, indeksy)
├── .firebaserc
├── firestore.rules         # wszystko zablokowane dla klienta (decyzja 014)
├── firestore.indexes.json  # lectures: ownerUid ASC, createdAt DESC
└── Makefile                # dev-api, dev-web, deploy-api, deploy-web, deploy, api-url, deploy-rules, storage-cors
```

## Stan projektu GCP (2026-12-21)

Pełny opis każdej usługi: [architecture/google-cloud.md](architecture/google-cloud.md).

| Element | Stan |
|---|---|
| Projekt | `lectora-517017` („Lectora”), nr `569450934873`, ACTIVE, plan Blaze, budżet z alertami |
| Firebase | w tym samym projekcie (007), Auth: tylko e-mail + hasło |
| Region | `europe-west4` dla Cloud Run, Firestore i Storage (008), Speech-to-Text w `eu` (005) |
| Firestore | tryb Native, `europe-west4`, reguły „wszystko zablokowane” i indeks `lectures` wdrożone 2026-12-21 |
| Bucket nagrań | `lectora-517017-recordings` (017), utworzony 2026-12-21: `europe-west4`, uniform access, public access prevention, CORS z `infra/storage-cors.json`. Obok `run-sources-lectora-517017-europe-west4` (źródła Cloud Run) |
| Konto backendu | `lectora-api@…` (006): `roles/datastore.user` (projekt), `roles/storage.objectAdmin` (tylko bucket nagrań), od 2026-12-21 |
| Włączone API | run, cloudbuild, artifactregistry, firestore, datastore, storage, speech, identitytoolkit, securetoken, firebase, firebasehosting, firebaserules, iam, iamcredentials, billingbudgets, logging, monitoring |
| Do włączenia | `aiplatform.googleapis.com` w fazie 4 (013) |

Sprawdzenie:
```bash
gcloud services list --enabled --project lectora-517017
gcloud iam service-accounts list --project lectora-517017
gcloud projects get-iam-policy lectora-517017
gcloud run services describe lectora-api --region europe-west4 --project lectora-517017
gcloud firestore databases describe --project lectora-517017
gcloud storage buckets list --project lectora-517017
```
