# 023. Transkrypcja: model `chirp_3` w `eu`, a do fazy 4 koniec w statusie `done`

Status: przyjęta, 2026-12-21; częściowo zastąpiona przez [024](024-podsumowanie-gemini-helium.md) (od fazy 4 po transkrypcji jest `summarizing`) i [027](027-akapity-i-znaczniki-czasu.md) (akapity z czasem). Uzupełnia [005](005-speech-to-text-eu.md) (wybór modelu) i [012](012-przetwarzanie-sterowane-zadaniami.md) (cykl życia bez podsumowania).

## Kontekst
- Decyzja 005 zostawiła do sprawdzenia, który model Speech-to-Text v2 działa w lokalizacji `eu` dla `pl-PL` w `BatchRecognize`.
- Transkrypcja powstaje teraz, a podsumowanie (Gemini, faza 4) później. Cykl życia z `flow/record.md` zakłada `transcribing → summarizing → done`.

## Test modeli (2026-12-21)
Nagranie z karty Chrome: WebM/Opus, 31,6 s, 183 408 B. `BatchRecognize` w `eu` (`eu-speech.googleapis.com`), `autoDecodingConfig`, `pl-PL`, automatyczna interpunkcja, wynik inline:

| Model | Wynik | Czas od wywołania do wyniku |
|---|---|---|
| `chirp_3` | działa, 443 znaki polskiego tekstu z interpunkcją, rozliczone 32 s audio | 361,6 s |
| `chirp_2` | `INVALID_ARGUMENT: The model "chirp_2" does not exist in the location named "eu"` | — |
| `long` | `INVALID_ARGUMENT: Config contains unsupported fields` (model nie przyjmuje tej konfiguracji w `eu`) | — |

Pierwsza próba skończyła się `PERMISSION_DENIED` (`speech.recognizers.recognize`), bo rola `roles/speech.client` była nadana chwilę wcześniej. Po ok. 1 minucie (propagacja IAM) zadziałało.

## Decyzja
- **Model `chirp_3`** (zmienna `STT_MODEL`, lokalizacja `STT_LOCATION=eu`). WebM/Opus z `MediaRecorder` dekoduje się przez `autoDecodingConfig` bez ffmpeg, mimo braku długości w nagłówku.
- ~~**Do fazy 4 udana transkrypcja kończy się w statusie `done`.**~~ Od 2026-12-21 (decyzja 024) po transkrypcji jest `summarizing`, a `done` dopiero po podsumowaniu. Faza 4 wstawi `summarizing` między `transcribing` a `done`. Do tego czasu `done` bez `summary` znaczy „transkrypcja gotowa, podsumowania jeszcze nie ma” (UI: „Transkrypcja gotowa”).
- Transkrypcja startuje w tym samym żądaniu co `POST /lectures/:id/upload-complete`, czyli od razu po zakończeniu nagrania. Endpoint jest idempotentny: gdy transkrypcja już trwa, zwraca aktualny stan (front ponawia to wywołanie).
- Wynik `BatchRecognize` trafia do `stt-output/{uid}/{id}/` (`gcsOutputConfig`), a sklejony tekst do `transcripts/{uid}/{id}.txt`. ~~`GET /lectures/:id/transcript` zwraca `{ text }`~~ (od decyzji 027 `{ text, segments }`; JSON zamiast `text/plain` z planu: jeden klient `api()` we froncie).
- `POST /lectures/:id/retry` uruchamia transkrypcję po błędzie albo dla nagrań wysłanych przed tą zmianą (`created` z potwierdzonym uploadem).

## Konsekwencje
- **Czas:** `BatchRecognize` to przetwarzanie wsadowe ze zmiennym opóźnieniem: test modeli czekał ok. 6 minut, a przebiegi w aplikacji od 26 s do ok. 75 s. UI mówi „może to potrwać kilka minut”, a polling (`refresh` co 10 s) działa tylko na stronie wykładu.
- Koszt: rozliczane jest audio (tu 32 s), nie czas oczekiwania.
- Gdy nikt nie otworzy strony wykładu, status zostaje `transcribing`, a wynik czeka w buckecie (decyzja 012).

## Odrzucone alternatywy
- `chirp_2`, `long`: niedostępne lub odrzucone w `eu` (test wyżej).
- Lokalizacja `global` albo `us` z szerszym wyborem modeli: przetwarzanie poza UE (decyzja 005).
- Synchroniczne `Recognize`: szybsze, ale tylko do 1 minuty audio, a wykłady trwają do 90 minut.
- Status pośredni `transcribed`: nowy stan tylko na czas między fazami 3 i 4.
