# Decyzje (ADR)

Każda decyzja to osobny plik `NNN-krotki-opis.md` z sekcjami: Kontekst, Decyzja, Konsekwencje, Odrzucone alternatywy.
Decyzji nie edytujemy po fakcie. Jeśli zmieniamy zdanie, piszemy nową decyzję ze statusem „zastępuje NNN”, a w starej zmieniamy status na „zastąpiona przez NNN”.

Decyzje 001–004 powstały przed założeniem tego repozytorium i nie zostały tu przeniesione. Decyzje 005–008 zostały przepisane z wcześniejszych notatek o konfiguracji projektu.

| Nr | Decyzja | Status |
|---|---|---|
| 001–004 | (poza repozytorium, do uzupełnienia) | — |
| [005](005-speech-to-text-eu.md) | Speech-to-Text v2 w lokalizacji `eu` | przyjęta |
| [006](006-konto-uslugi-lectora-api.md) | Osobne konto usługi `lectora-api` dla Cloud Run | przyjęta |
| [007](007-firebase-w-projekcie-gcp.md) | Firebase w tym samym projekcie co GCP | przyjęta |
| [008](008-region-europe-west4.md) | Region `europe-west4` dla Cloud Run, Firestore i Storage | przyjęta |
| [009](009-react-nest.md) | Aplikacja web: React (Vite) + NestJS | przyjęta |
| [010](010-logowanie-email-haslo.md) | Logowanie e-mail + hasło w Firebase Auth, weryfikacja tokenu w Nest | przyjęta |
| [011](011-upload-podpisane-url.md) | Upload nagrań przez podpisane URL V4, bez kluczy | przyjęta |
| [012](012-przetwarzanie-sterowane-zadaniami.md) | Przetwarzanie sterowane żądaniami, bez Eventarc i Pub/Sub | przyjęta |
| [013](013-vertex-ai-gemini.md) | Podsumowanie przez Gemini w Vertex AI (`europe-west4`) | przyjęta |
| [014](014-dane-tylko-przez-backend.md) | Dane tylko przez backend, reguły blokują klienta | przyjęta |
| [015](015-firebase-hosting-cors.md) | Frontend na Firebase Hosting, API bezpośrednio na Cloud Run | przyjęta |
| [016](016-nagranie-jednym-plikiem.md) | Nagranie jako jeden plik WebM/Opus | przyjęta |
| [017](017-bucket-nagran.md) | Osobny bucket GCS `lectora-517017-recordings` na nagrania i transkrypcje | przyjęta |
