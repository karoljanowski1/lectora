# 016. Nagranie jako jeden plik WebM/Opus

Status: przyjęta 2026-12-16, częściowo zastąpiona przez 018, 019 i [028](028-podzial-nagrania-ffmpeg.md) (ffmpeg w obrazie). Wysyłka po zatrzymaniu zastąpiona przez [018](018-upload-na-biezaco-resumable.md), a IndexedDB i odzyskiwanie po zamknięciu karty przez [019](019-dzwiek-karty-bez-indexeddb.md) (format i upload pliku obowiązują dalej).

## Kontekst
Nagrywanie można wysyłać na bieżąco w kawałkach (odporne na awarię karty, ale wymaga sklejania na serwerze) albo jednym plikiem po zakończeniu.

## Decyzja
- `MediaRecorder` nagrywa `audio/webm;codecs=opus` z `timeslice` 10 s. W przeglądarkach bez WebM (Safari) nagrywa `audio/mp4`. Kawałki trafiają do pamięci ~~i dodatkowo do IndexedDB~~ (bez IndexedDB od decyzji 019).
- ~~Po zatrzymaniu kawałki są sklejane w jeden `Blob` i wysyłane jednym `PUT` (decyzja 011).~~ Zastąpione przez 018: kawałki idą na bieżąco do jednej sesji resumable.
- ~~Jeśli karta się zamknie, przy następnym wejściu aplikacja proponuje wysłanie nagrania odzyskanego z IndexedDB.~~ Zastąpione przez 019.
- Oprócz nagrywania można wgrać gotowy plik audio (`.webm`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.ogg`).

## Konsekwencje
- Brak sklejania po stronie serwera~~, więc nie potrzeba ffmpeg w obrazie~~ (ffmpeg dzieli długie nagrania od [028](028-podzial-nagrania-ffmpeg.md)).
- Opus przy ~32–64 kbit/s daje ok. 20–45 MB na 90 minut, więc mieści się w pamięci przeglądarki.
- **Do sprawdzenia w fazie 3:** czy `BatchRecognize` przyjmuje WebM/Opus i M4A przez `autoDecodingConfig`. Jeśli nie, dodajemy transkodowanie ffmpeg w Nest przed transkrypcją i zapisujemy to jako nową decyzję.
