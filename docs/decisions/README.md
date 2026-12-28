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
| [011](011-upload-podpisane-url.md) | Upload nagrań przez podpisane URL V4, bez kluczy | zastąpiona przez 018 |
| [012](012-przetwarzanie-sterowane-zadaniami.md) | Przetwarzanie sterowane żądaniami, bez Eventarc i Pub/Sub | przyjęta |
| [013](013-vertex-ai-gemini.md) | Podsumowanie przez Gemini w Vertex AI (`europe-west4`) | częściowo zastąpiona przez 024 |
| [014](014-dane-tylko-przez-backend.md) | Dane tylko przez backend, reguły blokują klienta | przyjęta |
| [015](015-firebase-hosting-cors.md) | Frontend na Firebase Hosting, API bezpośrednio na Cloud Run | przyjęta |
| [016](016-nagranie-jednym-plikiem.md) | Nagranie jako jeden plik WebM/Opus | częściowo zastąpiona przez 018, 019 i 028 |
| [017](017-bucket-nagran.md) | Osobny bucket GCS `lectora-517017-recordings` na nagrania i transkrypcje | przyjęta |
| [018](018-upload-na-biezaco-resumable.md) | Upload na bieżąco przez sesję resumable Cloud Storage | częściowo zastąpiona przez 019 |
| [019](019-dzwiek-karty-bez-indexeddb.md) | Nagrywanie dźwięku karty (`getDisplayMedia`), kawałki tylko w pamięci | częściowo zastąpiona przez 026 |
| [020](020-api-wykladow-firebase-admin.md) | API wykładów: Firestore i Cloud Storage przez `firebase-admin` | przyjęta |
| [021](021-fetch-308-gcs.md) | Wysyłka paczek przez `fetch` (GCS `308` widoczny z JS) | przyjęta |
| [022](022-odsluch-podpisany-url.md) | Odsłuch nagrania przez podpisany URL V4 (`signBlob`, bez klucza) | przyjęta |
| [023](023-transkrypcja-chirp3-status-done.md) | Transkrypcja: `chirp_3` w `eu`, do fazy 4 koniec w `done` | częściowo zastąpiona przez 024 i 027 |
| [024](024-podsumowanie-gemini-helium.md) | Podsumowanie: Gemini Helium przez Agent Platform API w `us` | częściowo zastąpiona przez 025 |
| [025](025-gemini-lokalizacja-global.md) | Gemini Helium w lokalizacji `global` | przyjęta |
| [026](026-zrodlo-karta-albo-mikrofon.md) | Źródło nagrania: karta/okno albo mikrofon | przyjęta |
| [027](027-akapity-i-znaczniki-czasu.md) | Akapity i znaczniki czasu z czasów słów Speech-to-Text | przyjęta |
| [028](028-podzial-nagrania-ffmpeg.md) | Podział długich nagrań na części (ffmpeg) dla czasów słów | przyjęta |
