# 023. Transkrypcja: model `chirp_3`, `BatchRecognize` w `eu`

Status: przyjęta, 2026-12-21. Uzupełnia [005](005-speech-to-text-eu.md) (lokalizacja) i [012](012-przetwarzanie-sterowane-zadaniami.md) (przetwarzanie sterowane żądaniami).

## Kontekst
Trzeba było wybrać model Speech-to-Text v2, który działa w lokalizacji `eu` dla `pl-PL`, oraz metodę rozpoznawania dla nagrań trwających do 90 minut.

## Test modeli (2026-12-21)
Nagranie z karty Chrome: WebM/Opus, 31,6 s, 183 408 B. `BatchRecognize` w `eu` (`eu-speech.googleapis.com`), `autoDecodingConfig`, `pl-PL`, automatyczna interpunkcja:

| Model | Wynik | Czas od wywołania do wyniku |
|---|---|---|
| `chirp_3` | działa, 443 znaki polskiego tekstu z interpunkcją, rozliczone 32 s audio | 361,6 s |
| `chirp_2` | `INVALID_ARGUMENT: The model "chirp_2" does not exist in the location named "eu"` | — |
| `long` | `INVALID_ARGUMENT: Config contains unsupported fields` (model nie przyjmuje tej konfiguracji w `eu`) | — |

## Decyzja
- **Model `chirp_3`** (zmienna `STT_MODEL`, lokalizacja `STT_LOCATION=eu`). WebM/Opus z `MediaRecorder` dekoduje się przez `autoDecodingConfig`, mimo braku długości w nagłówku.
- **Metoda `BatchRecognize`**, bo jako jedyna przyjmuje nagrania dłuższe niż kilka minut i czyta je prosto z Cloud Storage.
- Transkrypcja startuje w tym samym żądaniu co `POST /lectures/:id/upload-complete`, czyli od razu po zakończeniu nagrania. Gdy już trwa, endpoint zwraca aktualny stan.
- Wynik `BatchRecognize` trafia do `stt-output/{uid}/{id}/` (`gcsOutputConfig`), a tekst do `transcripts/{uid}/{id}.txt`.
- `POST /lectures/:id/retry` uruchamia transkrypcję ponownie po błędzie.

## Konsekwencje
- **Czas:** przetwarzanie wsadowe ma zmienne opóźnienie. Test modeli czekał ok. 6 minut, a przebiegi w aplikacji od 26 s do ok. 75 s dla krótkich nagrań.
- Koszt: rozliczane jest audio, nie czas oczekiwania.
- Gdy nikt nie otworzy strony wykładu ani listy nagrań, status zostaje `transcribing`, a wynik czeka w buckecie (decyzja 012).

## Odrzucone alternatywy
- `chirp_2`, `long`: niedostępne lub odrzucone w `eu` (test wyżej).
- Lokalizacja `us` z szerszym wyborem modeli: przetwarzanie poza UE (decyzja 005).
- Synchroniczne `Recognize`: tylko do 1 minuty audio.
- Strumieniowe `StreamingRecognize`: do 5 minut na strumień, audio musiałoby iść przez backend, a `chirp_3` nie daje w nim czasów słów.
