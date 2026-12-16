# 016. Nagranie jako jeden plik WebM/Opus

Status: przyjęta, 2026-12-16

## Kontekst
Nagrywanie można wysyłać na bieżąco w kawałkach (odporne na awarię karty, ale wymaga sklejania na serwerze) albo jednym plikiem po zakończeniu.

## Decyzja
- `MediaRecorder` nagrywa `audio/webm;codecs=opus` z `timeslice` 10 s. W przeglądarkach bez WebM (Safari) nagrywa `audio/mp4`. Kawałki trafiają do pamięci i dodatkowo do IndexedDB.
- Po zatrzymaniu kawałki są sklejane w jeden `Blob` i wysyłane jednym `PUT` (decyzja 011).
- Jeśli karta się zamknie, przy następnym wejściu aplikacja proponuje wysłanie nagrania odzyskanego z IndexedDB.
- Oprócz nagrywania można wgrać gotowy plik audio (`.webm`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.ogg`).

## Konsekwencje
- Brak sklejania po stronie serwera, więc nie potrzeba ffmpeg w obrazie.
- Opus przy ~32–64 kbit/s daje ok. 20–45 MB na 90 minut, więc mieści się w pamięci przeglądarki.
- **Do sprawdzenia w fazie 3:** czy `BatchRecognize` przyjmuje WebM/Opus i M4A przez `autoDecodingConfig`. Jeśli nie, dodajemy transkodowanie ffmpeg w Nest przed transkrypcją i zapisujemy to jako nową decyzję.
