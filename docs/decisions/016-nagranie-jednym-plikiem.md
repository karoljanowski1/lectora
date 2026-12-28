# 016. Nagranie jako jeden plik WebM/Opus

Status: przyjęta, 2026-12-16

## Kontekst
`MediaRecorder` oddaje nagranie w kawałkach. Można trzymać je w chmurze osobno i sklejać na serwerze albo złożyć z nich jeden plik.

## Decyzja
- Jedno nagranie to **jeden plik** w buckecie. Kawałki są fragmentami jednego strumienia, a składa je Cloud Storage w ramach jednej sesji uploadu (decyzja [018](018-upload-na-biezaco-resumable.md)).
- `MediaRecorder` nagrywa `audio/webm;codecs=opus` z kawałkami co 10 s. W przeglądarkach bez WebM (Safari) nagrywa `audio/mp4`.
- API przyjmuje tylko te dwa formaty. Aplikacja nagrywa wykłady i nie ma wgrywania gotowych plików.

## Konsekwencje
- Na serwerze nic nie sklejamy. Do odsłuchu i do transkrypcji jest ten sam plik.
- Opus przy 48 kbit/s daje ok. 32 MB na 90 minut, więc nagranie mieści się w pamięci przeglądarki.
- Speech-to-Text rozpoznaje WebM/Opus przez `autoDecodingConfig`, bez zmiany formatu.
