# Decyzje

Dlaczego Lectora jest zbudowana tak, a nie inaczej. Każdy plik to jedna decyzja: kontekst, wybór, konsekwencje i odrzucone alternatywy.

Są tu tylko decyzje, które obowiązują. Gdy decyzja przestaje obowiązywać, usuwamy ją albo poprawiamy, a jej historia zostaje w gicie. Numerów nie zmieniamy, bo odwołują się do nich komentarze w kodzie, stąd luki w numeracji.

| Nr | Decyzja |
|---|---|
| [005](005-speech-to-text-eu.md) | Speech-to-Text v2 w lokalizacji `eu` |
| [006](006-konto-uslugi-lectora-api.md) | Osobne konto usługi `lectora-api` dla Cloud Run |
| [007](007-firebase-w-projekcie-gcp.md) | Firebase w tym samym projekcie co GCP |
| [008](008-region-europe-west4.md) | Region `europe-west4` dla Cloud Run, Firestore i Storage |
| [009](009-react-nest.md) | Aplikacja web: React (Vite) + NestJS |
| [010](010-logowanie-email-haslo.md) | Logowanie e-mail + hasło, weryfikacja tokenu w Nest |
| [012](012-przetwarzanie-sterowane-zadaniami.md) | Przetwarzanie sterowane żądaniami, bez Eventarc i Pub/Sub |
| [014](014-dane-tylko-przez-backend.md) | Dane tylko przez backend, reguły blokują klienta |
| [015](015-firebase-hosting-cors.md) | Frontend na Firebase Hosting, API bezpośrednio na Cloud Run |
| [016](016-nagranie-jednym-plikiem.md) | Nagranie jako jeden plik WebM/Opus |
| [017](017-bucket-nagran.md) | Osobny bucket na nagrania i transkrypcje |
| [018](018-upload-na-biezaco-resumable.md) | Upload na bieżąco przez sesję resumable Cloud Storage |
| [019](019-dzwiek-karty-bez-indexeddb.md) | Nagrywanie dźwięku karty, kawałki tylko w pamięci |
| [020](020-api-wykladow-firebase-admin.md) | Firestore i Cloud Storage przez `firebase-admin` |
| [021](021-fetch-308-gcs.md) | Wysyłka paczek przez `fetch` |
| [022](022-odsluch-podpisany-url.md) | Odsłuch przez podpisany URL V4, bez klucza |
| [023](023-transkrypcja-chirp3-status-done.md) | Transkrypcja: `chirp_3`, `BatchRecognize` w `eu` |
| [024](024-podsumowanie-gemini-helium.md) | Podsumowanie: Gemini Helium przez Agent Platform API |
| [025](025-gemini-lokalizacja-global.md) | Gemini Helium w lokalizacji `global` |
| [026](026-zrodlo-karta-albo-mikrofon.md) | Źródło nagrania: karta/okno albo mikrofon |
| [027](027-akapity-i-znaczniki-czasu.md) | Akapity i znaczniki czasu z czasów słów |
| [028](028-podzial-nagrania-ffmpeg.md) | Podział długich nagrań na części (ffmpeg) |
