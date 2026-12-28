# 018. Upload na bieżąco przez sesję resumable Cloud Storage

Status: przyjęta, 2026-12-16

## Kontekst
Nagranie 90-minutowego wykładu to kilkadziesiąt MB. Wysłane na raz po zakończeniu opóźniałoby transkrypcję, a zerwane łącze oznaczałoby wysyłkę od zera. Przez backend też nie może iść, bo Cloud Run ma limit 32 MiB na żądanie. Chcemy, żeby nagranie trafiało do chmury w trakcie nagrywania.

## Decyzja
- Nest przy `POST /lectures` otwiera w Cloud Storage **sesję wznawialnego uploadu** (resumable upload) dla obiektu `recordings/{uid}/{lectureId}/audio`: `file.createResumableUpload({ origin, metadata: { contentType } })`. Do przeglądarki wraca adres sesji (`upload.sessionUrl`).
- Przeglądarka w trakcie nagrywania wysyła kolejne paczki audio `PUT`-em na adres sesji z nagłówkiem `Content-Range: bytes {start}-{end}/*`. Całkowity rozmiar jest jeszcze nieznany, stąd `*`.
- Każda paczka oprócz ostatniej ma rozmiar będący wielokrotnością 256 KiB (wymóg GCS). Przy 48 kbit/s oznacza to wysyłkę mniej więcej co 45 s.
- Ostatnia paczka niesie całkowity rozmiar (`bytes {start}-{end}/{total}`). GCS zamyka sesję i obiekt pojawia się w buckecie. Potem frontend woła `POST /lectures/:id/upload-complete`.
- Po błędzie sieci frontend pyta sesję, ile bajtów już ma (`Content-Range: bytes */*`), i wysyła resztę z pamięci karty.

## Konsekwencje
- Po zatrzymaniu do wysłania zostaje najwyżej ok. 256 KiB, więc transkrypcja startuje praktycznie od razu.
- Na serwerze nic się nie skleja: GCS składa paczki w jeden poprawny plik.
- Adres sesji działa jak przepustka do zapisu tego jednego obiektu. Jest tylko w pamięci karty, nigdy w logach ani w Firestore. Wygasa po 7 dniach.
- Dopóki sesja nie zostanie zamknięta, w buckecie nic nie widać, a wykład ma status `created`.

## Odrzucone alternatywy
- Jeden `PUT` na podpisany URL po zakończeniu: opóźnienie i ryzyko utraty całego uploadu.
- Osobny obiekt na każdy kawałek i sklejanie przez GCS `compose` (najwyżej 32 obiekty na wywołanie): więcej żądań i logiki na serwerze.
- Kawałki przez Nest: każdy to żądanie do Cloud Run, a obiekty w GCS są niezmienne, więc i tak skończyłoby się na `compose`.
- Firebase Storage SDK z regułami: rozprasza logikę dostępu między reguły i backend.
