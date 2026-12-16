# 006. Osobne konto usługi `lectora-api` dla Cloud Run

Status: przyjęta (decyzja z wcześniejszych notatek; kontekst i konsekwencje odtworzone)

## Kontekst
Domyślne konto Compute (`569450934873-compute@developer.gserviceaccount.com`) ma rolę `roles/editor` na cały projekt. Backend uruchomiony na nim miałby dużo więcej uprawnień, niż potrzebuje.

## Decyzja
Backend na Cloud Run działa jako `lectora-api@lectora-517017.iam.gserviceaccount.com`. Konto startuje bez ról, a role dodajemy w momencie, gdy backend zaczyna używać danej usługi. Nie tworzymy kluczy JSON.

Docelowe role (szczegóły i kolejność w [plan.md](../plan.md)):

| Rola | Zakres | Po co | Faza |
|---|---|---|---|
| — | — | weryfikacja ID tokenów Firebase nie wymaga roli | 1 |
| `roles/datastore.user` | projekt | odczyt i zapis Firestore | 2 |
| `roles/storage.objectAdmin` | tylko bucket nagrań | odczyt, zapis i usuwanie obiektów | 2 |
| `roles/iam.serviceAccountTokenCreator` | samo konto `lectora-api` | `signBlob` do podpisanych URL (decyzja 011) | 2 |
| `roles/speech.client` | projekt | `BatchRecognize`, odczyt operacji | 3 |
| `roles/aiplatform.user` | projekt | wywołania Gemini (decyzja 013) | 4 |

## Konsekwencje
- Każda faza zaczyna się od nadania roli. Brak roli objawia się błędem `PERMISSION_DENIED` w logach Cloud Run.
- Poza kontem `lectora-api`:
  - Twoje konto (dewelopera) dostaje `roles/iam.serviceAccountTokenCreator` na `lectora-api`, żeby lokalny backend mógł działać przez impersonację (faza 2).
  - Agent usługi Speech (`service-569450934873@gcp-sa-speech.iam.gserviceaccount.com`) może potrzebować `roles/storage.objectAdmin` na buckecie. Do sprawdzenia w fazie 3, nadajemy tylko przy błędzie dostępu.
- Konto `firebase-adminsdk-fbsvc@…` zostaje nieużywane. Firebase Admin SDK w backendzie działa na Application Default Credentials, czyli na koncie `lectora-api`.
- Znany problem: Cloud Build przy `make deploy-api` działa na domyślnym koncie Compute z `roles/editor`. Do poprawy w fazie 5 (osobne konto dla Cloud Build).
