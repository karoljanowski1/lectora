# 018. Upload na bieżąco przez sesję resumable Cloud Storage

Status: przyjęta 2026-12-16, częściowo zastąpiona przez 019. Zastępuje [011](011-upload-podpisane-url.md) i część [016](016-nagranie-jednym-plikiem.md) (wysyłkę całego nagrania po zatrzymaniu). Kawałki w IndexedDB i odzyskiwanie po awarii zastąpione przez [019](019-dzwiek-karty-bez-indexeddb.md).

## Kontekst
Według 011 i 016 nagranie czekało w przeglądarce do końca wykładu, a potem szło jednym `PUT`. Po 90 minutach to kilkadziesiąt MB do wysłania na raz, transkrypcja startuje dopiero po całym uploadzie, a zerwanie łącza oznacza wysyłkę od zera. Chcemy, żeby nagranie trafiało do chmury na bieżąco, w trakcie nagrywania.

## Decyzja
- Nest przy `POST /lectures` otwiera w Cloud Storage **sesję wznawialnego uploadu** (resumable upload) dla obiektu `recordings/{uid}/{lectureId}/audio`: `file.createResumableUpload({ origin, metadata: { contentType } })`. Do przeglądarki wraca adres sesji (`uploadSessionUrl`).
- Przeglądarka w trakcie nagrywania wysyła kolejne paczki audio `PUT`-em na adres sesji z nagłówkiem `Content-Range: bytes {start}-{end}/*`. Całkowity rozmiar jest jeszcze nieznany, stąd `*`. GCS dokleja bajty do jednego obiektu.
- Każda paczka oprócz ostatniej ma rozmiar będący wielokrotnością 256 KiB (wymóg GCS). Przy 48 kbit/s oznacza to wysyłkę mniej więcej co 45 s.
- Ostatnia paczka po zatrzymaniu niesie całkowity rozmiar (`bytes {start}-{end}/{total}`). GCS zamyka sesję i obiekt pojawia się w buckecie. Potem frontend woła `POST /lectures/:id/upload-complete`.
- Wgranie gotowego pliku idzie tą samą drogą: plik dzielony na paczki po 8 MiB, z rozmiarem znanym od początku.
- ~~Kawałki nagrania zostają w IndexedDB aż do udanego `upload-complete`. Po awarii (zamknięta karta, zerwane łącze) frontend pyta sesję, ile bajtów już ma (`Content-Range: bytes */*`), i wysyła resztę z IndexedDB.~~ Zastąpione przez 019: kawałki tylko w pamięci. Po błędzie sieci, przy otwartej karcie, frontend nadal pyta sesję o `offset` i wysyła resztę z pamięci.

## Konsekwencje
- Po zatrzymaniu do wysłania zostaje najwyżej ok. 256 KiB, więc transkrypcja startuje praktycznie od razu.
- Na serwerze nic się nie skleja: kawałki z `MediaRecorder` to kolejne fragmenty jednego strumienia WebM, a GCS składa je w jeden poprawny plik.
- Nie potrzeba podpisanych URL-i ani `signBlob`, więc konto `lectora-api` nie potrzebuje roli `roles/iam.serviceAccountTokenCreator` na sobie (decyzja 006). Sesję tworzy Nest na swoich uprawnieniach (`roles/storage.objectAdmin` na buckecie).
- Adres sesji działa jak przepustka do zapisu tego jednego obiektu. Trzymamy go tylko w pamięci (od 019 bez IndexedDB), nigdy w logach ani w Firestore.
- Sesja jest ważna 7 dni. Po tym czasie `POST /lectures/:id/upload-session` otwiera nową i frontend wysyła całe nagranie od zera (od 019 z pamięci karty).
- Gdy zatrzymamy nagrywanie z nieukończonym uploadem, wykład zostaje w statusie `created`, a w buckecie nic nie widać, dopóki sesja nie zostanie zamknięta.
- **Do sprawdzenia przy implementacji:**
  - czy `fetch` zwraca odpowiedź `308` z GCS jako zwykłą odpowiedź (GCS nie wysyła `Location`, więc nie powinien jej traktować jak przekierowania);
  - czy przeglądarka widzi nagłówek `Range` w odpowiedzi (CORS bucketu: `responseHeader` z `Range`).

## Odrzucone alternatywy
- Jeden `PUT` po zakończeniu (011 + 016): opóźnienie i ryzyko utraty całego uploadu.
- Osobny obiekt na każdy kawałek i sklejanie przez GCS `compose` (najwyżej 32 obiekty na wywołanie, więc sklejanie piętrowe): więcej żądań i logiki na serwerze.
- Kawałki przez Nest: każdy kawałek to żądanie do Cloud Run, a obiekty w GCS są niezmienne, więc i tak skończyłoby się na `compose`.
