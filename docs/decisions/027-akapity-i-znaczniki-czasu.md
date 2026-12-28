# 027. Akapity i znaczniki czasu z czasów słów Speech-to-Text

Status: przyjęta, 2026-12-28. Częściowo zastępuje [023](023-transkrypcja-chirp3-status-done.md) (kształt transkrypcji i odpowiedź `GET /transcript`).

## Kontekst
- `chirp_3` zwrócił 50-minutowy wykład jako **jeden** `result` bez podziału na linie: 57 894 znaki ciągłego tekstu.
- Czytanie takiego bloku i odnalezienie fragmentu w nagraniu jest niepraktyczne.

## Opcje
| Opcja | Ocena |
|---|---|
| `features.enableWordTimeOffsets` i własny podział | **wybrana**: działa z `chirp_3` w `eu`, ta sama operacja `BatchRecognize`, czasy pochodzą z audio |
| `features.diarizationConfig` (podział na mówców) | odpada: `INVALID_ARGUMENT: Config contains unsupported fields` w `eu` |
| Podział tekstu przez Gemini | odpada: model może zmienić słowa, a czasów z samego tekstu nie zna |

## Decyzja
- `BatchRecognize` z `enableWordTimeOffsets: true`. Limit 20 minut na plik rozwiązuje [028](028-podzial-nagrania-ffmpeg.md). W pliku JSON w buckecie czasy to tekst (`"startOffset": "1.120s"`), a pierwsze słowo nie ma `startOffset` (0 s).
- Akapity (`transcript-segments.ts`) zaczynają się:
  - po przerwie w mowie co najmniej 1,5 s, gdy bieżący akapit ma co najmniej 30 słów;
  - na końcu zdania, gdy akapit trwa co najmniej 60 s albo ma co najmniej 150 słów;
  - najpóźniej po 300 słowach.
- Zapis w Cloud Storage: `transcripts/{uid}/{id}.segments.json` (`[{ start, end, text }]`, sekundy) obok `.txt`, a w Firestore tylko ścieżka `transcription.segmentsPath`. Gemini dalej dostaje sam tekst.
- `GET /lectures/:id/transcript` zwraca `{ text, segments }`; `segments: null` dla starszych transkrypcji.
- `POST /lectures/:id/retranscribe` robi transkrypcję od nowa dla gotowego wykładu bez znaczników:
  - gotowe podsumowanie zostaje, Gemini nie jest wołane drugi raz;
  - nowy tekst idzie do `{id}.v2.txt`, a na czas operacji poprzednia transkrypcja jest w `transcription.previous`; przy błędzie wraca ona i status `done`, a `error` mówi, co się stało.
- UI: znacznik `m:ss` przy akapicie przewija nagranie, czytany akapit jest podświetlony, wyszukiwarka pokazuje czas trafienia.

## Test (2026-12-28)
Fragment 6 minut prawdziwego wykładu (10:00–16:00), WebM/Opus 2,0 MB, przez `TranscriptionService`:

| Co | Wynik |
|---|---|
| Czas `BatchRecognize` | 54 s |
| Kształt | jeden `result`, każde słowo z czasem |
| Akapity | 7: początki 0:00, 1:01, 2:05, 2:56, 3:56, 4:52, 5:57; po 149–179 słów (ostatni 12) |

Ponowna transkrypcja (błąd operacji, startu i podziału, pusty wynik, sukces z podsumowaniem i bez) sprawdzona na atrapach Firestore, Storage i Speech. UI sprawdzone na tych akapitach i tym audio, z podstawionymi odpowiedziami API.

## Konsekwencje
- W ciągłej mowie przerwy 1,5 s są rzadkie, więc o podziale decyduje głównie koniec zdania po ok. 60 s.
- Ponowna transkrypcja jest rozliczana jak pierwsza (długość całego audio), dlatego uruchamia ją użytkownik, a nie automat.
