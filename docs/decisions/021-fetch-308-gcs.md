# 021. Wysyłka paczek przez fetch (GCS 308 widoczny z JS)

Status: przyjęta, 2026-12-21. Zamyka pytanie otwarte w [018](018-upload-na-biezaco-resumable.md).

## Kontekst
W sesji resumable GCS odpowiada na każdą niekońcową paczkę kodem `308 Resume Incomplete` z nagłówkiem `Range`. Decyzja 018 zostawiła do sprawdzenia dwie rzeczy:
- czy `fetch` potraktuje `308` jak przekierowanie (GCS nie wysyła `Location`),
- czy przeglądarka pozwoli odczytać nagłówek `Range` (CORS).

Gdyby któraś odpowiedź brzmiała „nie”, uploader musiałby używać `XMLHttpRequest`.

## Test (2026-12-21)
Chrome, strona `http://localhost:5173` (zalogowany użytkownik), lokalny backend, bucket `lectora-517017-recordings` z CORS z `infra/storage-cors.json`:

| Żądanie | Odpowiedź |
|---|---|
| `PUT` 262 144 B, `Content-Range: bytes 0-262143/*` | `status: 308`, `type: "cors"`, `redirected: false`, `headers.get('Range') = "bytes=0-262143"` |
| `PUT` bez treści, `Content-Range: bytes */*` | `308`, `Range: bytes=0-262143` |
| `PUT` 100 B, `Content-Range: bytes 262144-262243/262244` | `200`, obiekt w buckecie (262 244 B) |

## Decyzja
- `web/src/features/recording/upload.ts` (`ResumableUploader`) używa zwykłego `fetch`. `308` traktujemy jako „paczka przyjęta”, nowy `offset` to koniec zakresu z `Range` plus 1.
- Nagłówek `Range` w `responseHeader` CORS bucketu jest wymagany. Bez niego `headers.get('Range')` zwraca `null`.

## Konsekwencje
- Jeden styl kodu sieciowego we froncie (`fetch`, `AbortController`).
- `fetch` nie daje postępu wysyłania pojedynczego żądania. Przy paczkach po 256 KiB postęp liczymy z potwierdzonego `offset`, więc to nie przeszkadza. Przy uploadzie pliku paczki po 8 MiB dadzą postęp co 8 MiB.

## Odrzucone alternatywy
- `XMLHttpRequest`: niepotrzebny, skoro `fetch` widzi `308` i `Range`.
