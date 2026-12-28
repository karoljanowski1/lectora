# 028. Podział długich nagrań na części (ffmpeg) dla czasów słów

Status: przyjęta, 2026-12-28. Uzupełnia [027](027-akapity-i-znaczniki-czasu.md), częściowo zastępuje [016](016-nagranie-jednym-plikiem.md) (brak ffmpeg w obrazie).

## Kontekst
- `BatchRecognize` z `chirp_3` przyjmuje audio od 1 minuty do 1 godziny, ale z czasami słów **do 20 minut** ([dokumentacja `chirp_3`](https://docs.cloud.google.com/speech-to-text/v2/docs/chirp_3-model)).
- Potwierdzone na nagraniu 50 min (2026-12-28): `File … is too long. Only audio files up to 20 minutes long are supported for BatchRecognize.`
- Wykład trwa zwykle 45–90 minut, więc bez podziału znaczniki z decyzji 027 psułyby transkrypcję większości nagrań. Wykład ponad godzinę przekracza też limit bez czasów słów.

## Opcje
| Opcja | Ocena |
|---|---|
| ffmpeg w kontenerze Cloud Run, części w buckecie, jedna lub kilka operacji `BatchRecognize` | **wybrana** |
| Czasy tylko dla nagrań do 20 minut | odpada: większość wykładów bez znaczników |
| Osobny `MediaRecorder` co 18 minut w przeglądarce | odpada: kilka sesji uploadu i kilka plików do odsłuchu, a wgrany plik i tak trzeba dzielić |

## Decyzja
- `AudioSplitterService` pobiera nagranie z Cloud Storage do katalogu tymczasowego i mierzy długość (`ffmpeg -c copy -f null`, bo WebM z `MediaRecorder` nie ma jej w nagłówku).
- Do 19 minut: do Speech idzie oryginalny plik. Dłuższe: części po **18 minut plus 10 s zakładki**, bez ponownego kodowania (`-c copy`).
- Części trafiają do `stt-input/{uid}/{id}/{start}/N.webm`. Jedno żądanie przyjmuje najwyżej **5 plików**: `INVALID_ARGUMENT: Number of files is restricted to 5` (komentarz w proto biblioteki 8.3.1 mówi 15, usługa egzekwuje 5). Do 5 części (ok. 90 minut) to jedna operacja, dłuższe nagranie to kilka operacji (`transcription.operationNames`), a wynik składamy po ostatniej. Potem części są usuwane.
- Czas słowa w nagraniu = początek części + `startOffset`. Granica wypada w połowie zakładki, więc żadne słowo nie jest ucięte ani liczone dwa razy z powodu cięcia.
- Gdy podział się nie uda (błąd ffmpeg, plik ponad 120 MB), nowe nagranie jest transkrybowane w całości bez czasów słów. Ponowna transkrypcja kończy się wtedy błędem i zostaje poprzednia.
- Obraz Cloud Run (`node:24-slim`) dostaje `ffmpeg` z repozytorium Debiana.

## Test (2026-12-28)
Ten sam 50-minutowy wykład (WebM/Opus, 17,1 MB), przez kod aplikacji z prawdziwym Cloud Storage i Speech-to-Text:

| Co | Wynik |
|---|---|
| Podział ffmpeg | ok. 0,3 s, 3 części; przesunięcie względem oryginału 0,0 s (korelacja dźwięku) |
| `BatchRecognize` na 3 plikach | ok. 2 min 45 s (jeden plik bez czasów: 2 min 49 s) |
| Tekst | 58 060 znaków; wcześniej w całości bez czasów: 57 894 |
| Akapity | 56, najdłuższy 74 s; ostatnie słowo 50:04, czasy rosnące, bez luk ponad 8 s |

7 krótkich plików (30 s) w 2 operacjach: wszystkie udane, 22 s.

Podział M4A/AAC sprawdzony lokalnie (długości części poprawne), bez transkrypcji.

## Konsekwencje
- Koszt: zakładka dolicza 10 s audio na każde 18 minut (ok. 1%).
- Pliki tymczasowe na Cloud Run zajmują pamięć instancji (512 MiB), stąd limit 120 MB; przy 48 kbit/s to ponad 5 godzin.
- `upload-complete` trwa dłużej o pobranie, podział i wysłanie części. Lokalnie zależy to od łącza (test: 135 s), na Cloud Run bucket jest w tym samym regionie.
