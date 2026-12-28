# Flow: nagrywanie i transkrypcja (record)

Decyzje: [005](../decisions/005-speech-to-text-eu.md), [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [014](../decisions/014-dane-tylko-przez-backend.md), [016](../decisions/016-nagranie-jednym-plikiem.md), [018](../decisions/018-upload-na-biezaco-resumable.md), [019](../decisions/019-dzwiek-karty-bez-indexeddb.md), [020](../decisions/020-api-wykladow-firebase-admin.md), [021](../decisions/021-fetch-308-gcs.md)

Konfiguracja usług Google użytych w tym flow (bucket, CORS, IAM, Firestore): [architecture/google-cloud.md](../architecture/google-cloud.md).

Obejmuje drogę od kliknięcia „Nagrywaj” do gotowej transkrypcji. Dalszy ciąg opisuje [summary-ai.md](summary-ai.md).

Źródło wybiera użytkownik (decyzja 026): dźwięk karty, okna lub ekranu wybranego w oknie udostępniania przeglądarki (`getDisplayMedia`) albo mikrofon (`getUserMedia`, z redukcją szumu i echa oraz automatycznym wzmocnieniem). Kawałki nagrania są tylko w pamięci karty, bez IndexedDB (decyzja 019).

## Stan implementacji (2026-12-21)
- **Gotowe (web):** krok 2, czyli nagrywanie w przeglądarce: `features/recording/recorder.ts`, `useRecorder.ts`, `pages/RecordPage.tsx` na `/record`, `components/RecordingPlayer.tsx`. Po zatrzymaniu nagranie można odsłuchać i pobrać. Sprawdzone ręcznie w Chrome.
- **Samo UI:** karta „Wgraj plik” (wybór pliku, pasek postępu, nieaktywny przycisk „Wyślij”).
- **Gotowe (web, wysyłka):** kroki 1, 3 i 4 we froncie: `lectureUpload.ts` (`POST /lectures` → paczki → `upload-complete`) i `upload.ts` (sesja resumable). Strona `/lectures` z listą i usuwaniem. Sprawdzone 2026-12-21 w przeglądarce na sztucznych kawałkach audio, także z dwoma symulowanymi zerwaniami sieci (ponowienie i wysyłka od potwierdzonego `offset`). Potem prawdziwe nagranie w Chrome (31,7 s, 183 408 B): obiekt `recordings/{uid}/{id}/audio` pobrany z GCS jest identyczny z plikiem „Pobierz” (`cmp`), a `ffmpeg -i audio -f null -` dekoduje całość, więc ostatni kawałek `MediaRecorder` trafia do chmury.
- **Gotowe (API, infrastruktura):**
  - krok 1 (`POST /lectures`) i krok 4 po stronie API (`upload-complete` w wersji fazy 2) oraz `GET`, `PATCH` i `DELETE /lectures` (decyzja 020),
  - bucket z CORS, role IAM, reguły i indeks Firestore,
  - przepływ z przeglądarki sprawdzony ręcznie 2026-12-21: utworzenie wykładu, paczka 256 KiB, zamknięcie sesji, `upload-complete`, usunięcie (wyniki w [google-cloud.md](../architecture/google-cloud.md#test-w-przeglądarce-2026-12-21)).
- **Do zrobienia:**
  - wdrożenie nowego API na Cloud Run (`make deploy-api`),
  - kroki 5–6 (transkrypcja, faza 3).

Nagranie trafia do Cloud Storage **na bieżąco, w trakcie nagrywania**: paczki audio idą do jednej sesji wznawialnego uploadu (resumable upload), a GCS składa je w jeden plik (decyzja 018). Audio nie przechodzi przez Nest.

## Przegląd

```
Przeglądarka                                  Nest (Cloud Run)                 Cloud Storage
────────────                                  ────────────────                 ─────────────
Start
  POST /lectures {title, contentType} ──────> createResumableUpload ─────────> sesja dla recordings/{uid}/{id}/audio
                                              lectures/{id} (status: created)   (najpierw sesja, potem dokument)
                          <────────────────── {lecture, upload.sessionUrl}
W trakcie (kawałek co 10 s → pamięć karty)
  bufor ≥ 256 KiB → PUT sessionUrl, Content-Range: bytes a-b/* ──────────────> dopisuje bajty
                          <──────────────────────────────────────────────────── 308, Range: bytes=0-b
Stop
  PUT reszta, Content-Range: bytes a-b/total ────────────────────────────────> zamyka sesję → obiekt gotowy
  POST /lectures/{id}/upload-complete ──────> sprawdza obiekt; faza 2: audio.uploadedAt, faza 3: BatchRecognize (transcribing)
Potem co 10 s
  POST /lectures/{id}/refresh ──────────────> STT gotowe? → transkrypcja → summarizing → Gemini → done
```

## Statusy wykładu

```
created ──upload-complete──> transcribing ──refresh: STT ok──> summarizing ──> done
   │                              │                                 │
   └── (nagrywanie/upload trwa)   └── refresh: STT błąd ──> failed <─┘ błąd Gemini
                                                              │
                                          POST /retry ────────┘ (wraca do etapu, który się nie udał)
```

| Status | Znaczenie |
|---|---|
| `created` | dokument istnieje, sesja uploadu otwarta, nagrywanie lub wysyłka w toku. W buckecie jeszcze nie ma obiektu |
| `transcribing` | plik kompletny, `BatchRecognize` uruchomione, `transcription.operationName` zapisane |
| `summarizing` | transkrypcja zapisana, trwa wywołanie Gemini |
| `done` | jest transkrypcja i podsumowanie |
| `failed` | `error.stage` (`transcription` / `summary`) i `error.message`. Problemy z uploadem nie zmieniają statusu: wykład zostaje w `created`, a frontend dosyła brakujące bajty |

## Krok 1: utworzenie wykładu i sesji uploadu
Na starcie nagrywania (albo po wybraniu pliku).

```
POST /lectures
{ "title": "Nagranie 16.12, 14:05", "contentType": "audio/webm" }      // przy pliku także "sizeBytes"

201
{
  "lecture": { "id": "abc123", "status": "created", ... },
  "upload": { "sessionUrl": "https://storage.googleapis.com/upload/storage/v1/b/lectora-517017-recordings/o?uploadType=resumable&upload_id=..." }
}
```

Nest (`LecturesController.create` → `StorageService.createUploadSession`):
1. Walidacja DTO (`api/src/modules/lectures/dto/create-lecture.dto.ts`):
   - `title` 1–200 znaków. Przy nagrywaniu frontend wysyła tytuł domyślny z datą, a użytkownik może go zmienić później (`PATCH /lectures/:id`).
   - `contentType` z listy `ALLOWED_AUDIO_TYPES`: `audio/webm`, `audio/ogg`, `audio/mp4` (też Safari przy nagrywaniu i pliki `.m4a`), `audio/mpeg`, `audio/wav`, `audio/x-wav`, `audio/flac`. Parametr `;codecs=…` jest obcinany przed sprawdzeniem.
   - `sizeBytes` (opcjonalne, tylko przy pliku) `≤ MAX_UPLOAD_BYTES`.
2. `lectures/{id}` w Firestore: `ownerUid`, `title`, `status: created`, `audio.path`, `audio.contentType`, `createdAt`.
3. Sesja resumable:
   ```ts
   const [sessionUrl] = await bucket.file(`recordings/${uid}/${id}/audio`).createResumableUpload({
     origin,                          // nagłówek Origin żądania, tylko jeśli jest na liście CORS_ORIGINS
     metadata: { contentType },
   });
   ```
   Dzięki `origin` GCS odpowiada na `PUT`-y z przeglądarki z poprawnymi nagłówkami CORS.
4. `sessionUrl` wraca tylko w odpowiedzi. Nie zapisujemy go w Firestore ani w logach, bo daje prawo zapisu tego obiektu.

Gdy sesja wygaśnie (7 dni) albo się zgubi, frontend pokazuje błąd wysyłki, a nagranie da się pobrać z karty. Endpoint `POST /lectures/:id/upload-session` jest odłożony (decyzja 020).

## Krok 2: nagrywanie (zrobione)
`web/src/features/recording/recorder.ts` (bez Reacta), `useRecorder.ts` (stan i zasoby), `pages/RecordPage.tsx` (widok)

1. `getUnsupportedReason()` sprawdza po kolei: bezpieczny kontekst (HTTPS lub `localhost`), choć jedno źródło (`getDisplayMedia` albo `getUserMedia`, `getAvailableSources()`), `MediaRecorder` i obsługiwany format. Gdy czegoś brakuje, strona chowa przycisk nagrywania i zostawia wgranie pliku.
2. `navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, systemAudio: 'include', selfBrowserSurface: 'exclude', suppressLocalAudioPlayback: false })`. Chrome wymaga `video: true`, żeby pokazać okno wyboru, więc ścieżki obrazu zatrzymujemy od razu. Brak ścieżki audio (nie zaznaczono „Udostępnij też dźwięk karty”) to błąd `NoAudioSelectedError` z podpowiedzią w UI.
3. `new MediaRecorder(new MediaStream(audioTracks), { mimeType, audioBitsPerSecond: 48000 })`, `start(10_000)`. `mimeType` to `audio/webm;codecs=opus`, a gdy przeglądarka go nie wspiera (Safari), `audio/mp4` (decyzja 016).
4. Każdy `dataavailable` dokłada kawałek do tablicy w pamięci i woła `onChunk`. Tu podepnie się uploader (krok 3). Strona pokazuje „Nagrano X MB” jako sumę kawałków.
5. Licznik czasu liczony od `performance.now()` przy starcie. Wskaźnik poziomu: `AudioContext` → `AnalyserNode` (bez podłączenia do głośników), RMS z `getByteTimeDomainData` co 80 ms, 32 słupki.
6. `navigator.wakeLock.request('screen')`, żeby laptop nie usnął. Blokada wraca po powrocie do karty (przeglądarka zdejmuje ją przy ukryciu karty). `beforeunload` ostrzega przy próbie zamknięcia karty w trakcie nagrywania.
7. Stop: `recorder.stop()`, a plik (`Blob`) składamy dopiero w zdarzeniu `stop`, bo ostatni `dataavailable` przychodzi tuż przed nim. Ścieżki są zatrzymywane, a strona dostaje `URL.createObjectURL(blob)` do odtwarzacza i przycisku „Pobierz”.
8. Przerwanie z zewnątrz: „Zatrzymaj udostępnianie” albo zamknięcie nagrywanej karty daje `ended` na ścieżce audio. Recorder się zatrzymuje, a strona pokazuje komunikat i to, co zdążyło się nagrać.
9. Wyjście ze strony w trakcie (np. link w menu) przerywa nagrywanie i zwalnia zasoby: ścieżki, `AudioContext`, wake lock, URL nagrania.

Kawałki z `MediaRecorder` to kolejne fragmenty jednego strumienia (nagłówek jest tylko w pierwszym), więc sklejone po kolei dają poprawny plik.

WebM z `MediaRecorder` nie ma długości w nagłówku, więc `<audio>` pokazuje najpierw 1 s, potem 2, 3… `RecordingPlayer` przewija wtedy na koniec pliku i wraca na początek, co zmusza przeglądarkę do ustalenia długości (obejście do potwierdzenia w Chrome). Pobrany i wysłany plik dalej nie ma długości w nagłówku.

Przeglądarki: dźwięk karty działa w Chrome i Edge. Firefox i Safari pokazują okno wyboru, ale bez dźwięku karty. Na macOS Chrome zwykle udostępnia dźwięk tylko z karty, nie z całego okna ani ekranu.

## Krok 3: wysyłanie paczek w trakcie
`web/src/features/recording/upload.ts` (klasa `ResumableUploader`), `lectureUpload.ts` (całość: wykład, paczki, potwierdzenie)

Uploader trzyma `offset` (ile bajtów GCS już potwierdził) i bufor niewysłanych bajtów.

1. Nowy kawałek trafia na koniec bufora.
2. Gdy bufor ma co najmniej 256 KiB, wysyłamy największą wielokrotność 256 KiB:
   ```
   PUT {sessionUrl}
   Content-Range: bytes {offset}-{offset+n-1}/*
   ```
   GCS odpowiada `308` i nagłówkiem `Range: bytes=0-{ostatni}`. Nowy `offset` to `ostatni + 1`. Jeśli GCS przyjął mniej, niż wysłaliśmy, resztę wysyłamy ponownie.
3. Wysyłamy jedną paczkę naraz (kolejka). Przy 48 kbit/s paczka 256 KiB zbiera się co ok. 45 s.
4. Błąd sieci lub `5xx`: ponowienie z rosnącym odstępem (1 s, 2 s, 4 s… do 60 s). Przed ponowieniem pytamy o stan:
   ```
   PUT {sessionUrl}
   Content-Range: bytes */*
   ```
   i od `offset` z odpowiedzi wysyłamy dalej. Nagrywanie w tym czasie trwa, kawałki czekają w pamięci karty.
5. `404`/`410` (sesja wygasła lub nie istnieje): komunikat o błędzie wysyłki. Nagranie w pamięci zostaje i da się je pobrać. `POST /lectures/:id/upload-session` jest odłożony (decyzja 020), bo przy nagrywaniu na bieżąco sesja ważna 7 dni nie wygasa.

**Sprawdzone 2026-12-21 (decyzja 021):** `fetch` oddaje `308` z GCS jako zwykłą odpowiedź (`redirected: false`) i widzi nagłówek `Range` dzięki CORS bucketu. Uploader używa `fetch`, nie `XMLHttpRequest`.

## Krok 4: koniec nagrania
1. Uploader wysyła resztę bufora (może być mniejsza niż 256 KiB) z całkowitym rozmiarem:
   ```
   PUT {sessionUrl}
   Content-Range: bytes {offset}-{total-1}/{total}
   ```
   GCS odpowiada `200`/`201` z metadanymi obiektu. Od tej chwili plik `recordings/{uid}/{id}/audio` jest w buckecie.
2. `POST /lectures/{id}/upload-complete` (krok 5).
3. Po udanym `upload-complete` zwalniamy kawałki z pamięci.

## Wgranie gotowego pliku
`<input type="file" accept="audio/*">` → `POST /lectures` z `sizeBytes` → ten sam uploader, tylko z paczkami po 8 MiB (wielokrotność 256 KiB) i znanym `total` w każdym `Content-Range`. Pasek postępu liczy `offset / total`.

## Awaria karty
Bez odzyskiwania (decyzja 019). Jeśli karta z Lectorą padnie albo zostanie zamknięta, przepada niewysłana końcówka (najwyżej ok. 256 KiB, czyli ok. 45 s). Sesja uploadu zostaje niezamknięta, a wykład zostaje w `created` bez pliku. Lista wykładów powinna pozwolić go usunąć.

## CORS bucketu
`infra/storage-cors.json` (wgrany 2026-12-21, `make storage-cors`):
```json
[{ "origin": ["https://lectora-517017.web.app", "https://lectora-517017.firebaseapp.com", "http://localhost:5173"],
   "method": ["PUT"],
   "responseHeader": ["Content-Type", "Content-Range", "Range"],
   "maxAgeSeconds": 3600 }]
```
```bash
gcloud storage buckets update gs://lectora-517017-recordings --cors-file=infra/storage-cors.json
```

## Krok 5: potwierdzenie i start transkrypcji (zrobione 2026-12-21)

```
POST /lectures/abc123/upload-complete   →   200 { "lecture": { "status": "transcribing", ... } }
```

Nest (`ProcessingService.startTranscription`):
1. `LecturesService.getOwned(ownerUid, id)`: brak lub cudzy wykład → `404` (nie `403`, żeby nie zdradzać, że istnieje). Status inny niż `created` → `409`.
2. `file.getMetadata()`: brak obiektu (sesja niezamknięta) → `400 Upload not finished`. Rozmiar powyżej limitu → usunięcie pliku i `413`.
3. `BatchRecognize` (`TranscriptionService.start`):
   ```ts
   speech.batchRecognize({
     recognizer: `projects/${env.GCP_PROJECT_ID}/locations/${env.STT_LOCATION}/recognizers/_`, // eu
     config: {
       autoDecodingConfig: {},
       languageCodes: ['pl-PL'],
       model: env.STT_MODEL,
       features: { enableAutomaticPunctuation: true, enableWordTimeOffsets: true },
     },
     files: [{ uri: `gs://${BUCKET}/recordings/${uid}/${id}/audio` }],
     recognitionOutputConfig: {
       gcsOutputConfig: { uri: `gs://${BUCKET}/stt-output/${uid}/${id}/` },
     },
   })
   ```
   Klient: ``new v2.SpeechClient({ apiEndpoint: `${env.STT_LOCATION}-speech.googleapis.com` })``, czyli `eu-speech.googleapis.com`.
   Nagranie ponad 19 minut jest wcześniej dzielone na części po 18 minut (`stt-input/`), a `files` ma wtedy kilka plików (decyzja 028).
4. Zapis `transcription.operationName`, `transcription.parts`, `transcription.startedAt`, `status: transcribing`.
5. Błąd przy starcie → `status: failed`, `error.stage: transcription`.

## Krok 6: polling i zakończenie transkrypcji (zrobione 2026-12-21)
`LecturePage` (`/lectures/:id`) co 10 s, dopóki status jest `transcribing` (pętla `setTimeout`, kolejne żądanie po odpowiedzi; przy błędzie rzadziej, do 1 min; `404` kończy):

```
POST /lectures/abc123/refresh   →   200 { "id": "abc123", "status": "transcribing", ... }
```

Nest (`LectureProcessingService.advance`), dla `transcribing`:
1. Brak `operationName` (start zarezerwowany, Speech jeszcze nie odpowiedział): czekamy do 6 min, potem `failed` („Start transkrypcji przerwany”).
2. `checkBatchRecognizeProgress(operationName)` przez klienta `eu-speech.googleapis.com`. Chwilowy błąd: bez zmian. Trwały (`INVALID_ARGUMENT`, `NOT_FOUND`, `PERMISSION_DENIED`): `failed`.
3. `done === false` → wykład bez zmian.
4. Błąd operacji albo błąd dla pliku w `results[uri].error` → `failed`.
5. Sukces:
   - odczyt JSON z `stt-output/{uid}/{id}/` (URI z `results[uri].cloudStorageResult.uri`); błąd odczytu → `failed`,
   - akapity z czasów słów `results[].alternatives[0].words` (decyzja 027); wynik bez czasów: `transcript` każdego fragmentu jako akapit,
   - sprawdzenie, że wykład nadal istnieje i czeka na to samo uruchomienie (usunięty w trakcie: nie zapisujemy tekstu),
   - zapis `transcripts/{uid}/{id}.txt` i `transcripts/{uid}/{id}.segments.json`,
   - transakcja Firestore: tylko jeśli status nadal `transcribing` z tym samym `startedAt`, ustawia `summarizing` (pusta transkrypcja: `done`), `transcription.finishedAt`, `transcriptPath`, `charCount`, a w tym samym żądaniu liczy podsumowanie ([summary-ai.md](summary-ai.md), decyzja 024).

## Odczyt transkrypcji
`GET /lectures/:id/transcript` → `{ "text": "…", "segments": [{ "start": 125.0, "end": 176.9, "text": "…" }] }` z `transcripts/{uid}/{id}.txt` i `.segments.json` (`segments: null` dla transkrypcji sprzed decyzji 027; `409`, gdy jeszcze nie gotowa). Transkrypcja nie siedzi w Firestore (limit 1 MiB na dokument i zbędny koszt przy liście).

## Ponawianie i usuwanie
- `POST /lectures/:id/retry`: transkrypcja od nowa dla `failed` (`error.stage: transcription`), dla `created` z potwierdzonym uploadem (nagrania sprzed fazy 3) i dla `transcribing` wiszącego ponad godzinę. W fazie 4 dojdzie `summary`.
- `POST /lectures/:id/retranscribe`: dla `done` bez znaczników czasu. Gotowe podsumowanie zostaje, a przy błędzie wraca poprzednia transkrypcja (decyzja 027).
- **Bez podwójnego startu:** start transkrypcji najpierw rezerwuje się transakcją Firestore (status `transcribing`, znacznik `startedAt`), dopiero potem woła `BatchRecognize`. Sprawdzone 2026-12-21: dwa równoległe `retry` dały jedną operację.
- `DELETE /lectures/:id`: usuwa obiekty z prefiksów `recordings/`, `stt-input/`, `stt-output/`, `transcripts/` dla tego wykładu, a potem dokument. Operacja STT, która jeszcze trwa, może potem dopisać JSON do `stt-output/` (Speech nie da się zatrzymać z naszej strony). Do sprzątania w fazie 5 (reguła cyklu życia `stt-output/`).

## Układ bucketu

```
gs://lectora-517017-recordings/
  recordings/{uid}/{lectureId}/audio          ← nagranie (paczki z przeglądarki przez sesję resumable)
  stt-output/{uid}/{lectureId}/…json          ← surowy wynik BatchRecognize
  stt-input/{uid}/{lectureId}/{start}/N.webm  ← części długiego nagrania, usuwane po transkrypcji
  transcripts/{uid}/{lectureId}.txt           ← sklejony tekst (po ponownej transkrypcji `.v2.txt`)
  transcripts/{uid}/{lectureId}.segments.json ← akapity z czasem
```

Opcjonalnie reguła cyklu życia bucketu: usuwanie `stt-output/` po 30 dniach.

## Uprawnienia (faza 2 i 3)
- `lectora-api`: `roles/datastore.user` i `roles/storage.objectAdmin` na buckecie (także tworzenie sesji resumable), obie nadane 2026-12-21. `roles/speech.client` w fazie 3.
- ~~**Do sprawdzenia:** jeśli `BatchRecognize` zgłosi brak dostępu do bucketu, trzeba nadać `roles/storage.objectAdmin` na buckecie agentowi usługi Speech.~~ Sprawdzone 2026-12-21: niepotrzebne. Speech czyta nagranie i zapisuje JSON w `stt-output/` z uprawnieniami wywołującego (`lectora-api@`), a agent usługi Speech nie ma żadnej roli na buckecie.

## Co pokazać na demo
Nagranie ~1 minuty z licznikiem „wysłano X MB” w trakcie, zmiana statusu `transcribing → summarizing → done`, a w konsoli GCP plik w buckecie i wpisy w logach Cloud Run.
