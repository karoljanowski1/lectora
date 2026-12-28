# 006. Osobne konto usługi `lectora-api` dla Cloud Run

Status: przyjęta

## Kontekst
Domyślne konto Compute (`569450934873-compute@developer.gserviceaccount.com`) ma rolę `roles/editor` na cały projekt. Backend uruchomiony na nim miałby dużo więcej uprawnień, niż potrzebuje.

## Decyzja
Backend na Cloud Run działa jako `lectora-api@lectora-517017.iam.gserviceaccount.com`. Konto startuje bez ról, a role dodajemy w momencie, gdy backend zaczyna używać danej usługi. Nie tworzymy kluczy JSON.

| Rola | Zakres | Po co |
|---|---|---|
| — | — | weryfikacja ID tokenów Firebase nie wymaga roli |
| `roles/datastore.user` | projekt | odczyt i zapis Firestore |
| `roles/storage.objectAdmin` | tylko bucket nagrań | odczyt, zapis i usuwanie obiektów, sesje resumable (decyzja 018) |
| `roles/iam.serviceAccountTokenCreator` | samo konto `lectora-api` | podpisywanie adresów odsłuchu (decyzja 022) |
| `roles/speech.client` | projekt | `BatchRecognize`, odczyt operacji (decyzja 023) |
| `roles/aiplatform.user` | projekt | wywołania Gemini (decyzja 024) |

## Konsekwencje
- Brak roli objawia się błędem `PERMISSION_DENIED` w logach Cloud Run.
- Poza kontem `lectora-api`:
  - Twoje konto (dewelopera) dostaje `roles/iam.serviceAccountTokenCreator` na `lectora-api`, żeby lokalny backend mógł działać przez impersonację.
  - Agent usługi Speech (`service-569450934873@gcp-sa-speech.iam.gserviceaccount.com`) nie potrzebuje roli na buckecie: Speech czyta i zapisuje z uprawnieniami `lectora-api`.
- Konto `firebase-adminsdk-fbsvc@…` zostaje nieużywane. Firebase Admin SDK w backendzie działa na Application Default Credentials, czyli na koncie `lectora-api`.
- Znany problem: Cloud Build przy `make deploy-api` działa na domyślnym koncie Compute z `roles/editor`. Do poprawy ([TODO](../TODO.md)).
