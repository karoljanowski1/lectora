# 005. Speech-to-Text v2 w lokalizacji `eu`

Status: przyjęta (decyzja z wcześniejszych notatek; kontekst i konsekwencje odtworzone)

## Kontekst
Nagrania wykładów to dane użytkowników, więc chcemy, żeby były przetwarzane w UE. Speech-to-Text v2 działa w lokalizacjach regionalnych i wieloregionalnych, a nie każdy model jest dostępny w każdej z nich.

## Decyzja
Transkrypcja korzysta z Speech-to-Text v2 w lokalizacji wieloregionalnej `eu`:
- endpoint `eu-speech.googleapis.com`,
- recognizer `projects/lectora-517017/locations/eu/recognizers/_` z konfiguracją podawaną w żądaniu,
- język `pl-PL`.

## Konsekwencje
- Klient Speech w Nest musi mieć ustawiony `apiEndpoint: 'eu-speech.googleapis.com'`. Domyślny endpoint globalny nie obsłuży lokalizacji `eu`.
- Model ustawiamy zmienną `STT_MODEL`. Sprawdzone 2026-12-21: `chirp_3` (decyzja [023](023-transkrypcja-chirp3-status-done.md)). ~~**Do sprawdzenia przed fazą 3:** które modele Chirp są dostępne w `eu` dla `pl-PL` i `BatchRecognize` (tabela „Supported languages / locations” w dokumentacji). Jeśli żaden nie pasuje, zostaje model `long`.~~
- Bucket z nagraniami jest w `europe-west4` (decyzja 008), czyli też w UE.

## Odrzucone alternatywy
- `global`: brak gwarancji, że przetwarzanie zostanie w UE.
- `europe-west4`: możliwy węższy wybór modeli niż w `eu` (do sprawdzenia).
