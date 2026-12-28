# Flow: upload nagrania

Nagranie trafia do **Cloud Storage na bieżąco, w trakcie nagrywania**, prosto z przeglądarki. Backend otwiera sesję wysyłki i na końcu sprawdza plik, a samo audio go omija. Pobiera je dopiero później, żeby przygotować je do [transkrypcji](transcript.md).

Decyzje: [017](../decisions/017-bucket-nagran.md), [018](../decisions/018-upload-na-biezaco-resumable.md), [021](../decisions/021-fetch-308-gcs.md)

## Przebieg

```
Przeglądarka                          NestJS (Cloud Run)              Cloud Storage
Start nagrywania
  POST /lectures ───────────────────> createResumableUpload ────────> otwiera sesję
                <──────────────────── { lecture, upload.sessionUrl }
W trakcie, gdy zbierze się 256 KiB
  PUT sessionUrl ───────────────────────────────────────────────────> dopisuje bajty
  Content-Range: bytes 0-262143/*
                <──────────────────────────────────────────────────── 308, Range: bytes=0-262143
Stop
  PUT reszta ───────────────────────────────────────────────────────> zamyka sesję, plik gotowy
  Content-Range: bytes 262144-300000/300001
                <──────────────────────────────────────────────────── 200
  POST /lectures/:id/upload-complete ─> sprawdza plik, startuje transkrypcję
```

## Usługa Google: resumable upload

Upload wznawialny to mechanizm Cloud Storage do wysyłania pliku w częściach w ramach jednej **sesji**.

- Adres sesji działa jak przepustka: pozwala zapisać **tylko ten jeden plik**, bez logowania, przez 7 dni. Dlatego backend oddaje go tylko w odpowiedzi, nie loguje go i nie zapisuje.
- Cloud Storage sam składa paczki w jeden plik. Na serwerze nic nie sklejamy.
- Plik pojawia się w buckecie dopiero po zamknięciu sesji ostatnią paczką.

**Dlaczego nie przez backend:** Cloud Run ma limit 32 MiB na żądanie, a każdy megabajt przechodziłby przez płatny kontener.

## Jak dzielony jest upload

| Co | Wielkość | Skąd się bierze |
|---|---|---|
| Kawałek z `MediaRecorder` | co 10 s | [nagrywanie](record.md) |
| **Paczka uploadu** | wielokrotność **256 KiB** (przy 48 kbit/s co ok. 45 s) | wymóg Cloud Storage dla każdej paczki poza ostatnią |
| Ostatnia paczka | dowolna, reszta danych | zamyka sesję, bo podaje całkowity rozmiar |

Kawałki dokładają się do bufora. Gdy zbierze się co najmniej 256 KiB, uploader wysyła największą pełną wielokrotność, a resztę zostawia na później. Z tym podziałem nie ma nic wspólnego dzielenie nagrania na części do transkrypcji ([transcript.md](transcript.md)).

## Frontend

Pliki w `web/src/features/recording/`: `lectureUpload.ts` (całość), `upload.ts` (klasa `ResumableUploader`).

1. `POST /lectures` z tytułem „Nagranie DD.MM, GG:MM” i typem pliku. W odpowiedzi jest `sessionUrl`.
2. Paczki `PUT` na `sessionUrl`, zawsze jedna naraz. `308` oznacza „przyjęte, czekam na więcej”, a nagłówek `Range` mówi, ile bajtów Cloud Storage już ma.
3. **Zerwana sieć:** ponowienie po 1, 2, 4… s (najwyżej 60 s). Przed ponowieniem frontend pyta Cloud Storage o stan (`PUT` bez treści, `Content-Range: bytes */*`, a po zakończeniu nagrania `bytes */{rozmiar}`) i wysyła dalej od potwierdzonego miejsca. Nagrywanie w tym czasie trwa.
4. **Sesja wygasła (`404`/`410`):** błąd i podpowiedź, żeby pobrać nagranie z tej strony.
5. Po ostatniej paczce `POST /lectures/:id/upload-complete`, do 3 prób.

Strona pokazuje „Nagrano X MB · Wysłano Y MB”, a po wszystkim link do wykładu.

## Backend

Pliki: `api/src/modules/lectures/lectures.service.ts`, `api/src/modules/storage/storage.service.ts`

**`POST /lectures`**
1. Sprawdza tytuł (1–200 znaków) i typ pliku: `audio/webm` albo `audio/mp4` (Safari).
2. Otwiera sesję: `bucket.file(path).createResumableUpload({ origin, metadata: { contentType } })`. `origin` to adres frontendu, dzięki któremu Cloud Storage dokłada nagłówki CORS.
3. Zapisuje dokument wykładu w Firestore ze statusem `created`. Sesja powstaje najpierw, więc po błędzie Cloud Storage nie zostaje pusty wykład.

**`POST /lectures/:id/upload-complete`**
1. Sprawdza, czy plik jest w buckecie. Jeśli nie, `400 Upload not finished`.
2. Plik większy niż 500 MiB (`MAX_UPLOAD_BYTES`) usuwa i zwraca `413`.
3. Zapisuje rozmiar i datę, a potem w tym samym żądaniu [startuje transkrypcję](transcript.md).

Powtórzone wywołanie niczego nie psuje: gdy transkrypcja już trwa, zwraca aktualny stan.

## Gdzie jest nagranie

`gs://lectora-517017-recordings/recordings/{uid}/{lectureId}/audio`

Bucket jest w `europe-west4`, prywatny, dostępny tylko przez IAM. Cały układ bucketu jest w [google-cloud.md](../architecture/google-cloud.md#cloud-storage).

Przeglądarka wysyła `PUT` na inną domenę (`storage.googleapis.com`), więc bucket ma **CORS** z `infra/storage-cors.json`: tylko metoda `PUT`, tylko adresy naszego frontendu i widoczny nagłówek `Range`, bez którego uploader nie wiedziałby, ile już wysłał.

## Sprawdzone

- Nagranie 31,7 s z karty Chrome: plik w buckecie jest bajt w bajt taki sam jak w przeglądarce (183 408 B).
- Zerwanie sieci w trakcie: wysyłka wznawia się od potwierdzonego miejsca.

## Ograniczenia

Porzucone nagranie (padnięta karta) zostaje na liście ze statusem `created` i można je usunąć.
