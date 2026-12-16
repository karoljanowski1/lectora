# Flow: nagrywanie i transkrypcja (record)

Decyzje: [005](../decisions/005-speech-to-text-eu.md), [011](../decisions/011-upload-podpisane-url.md), [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [014](../decisions/014-dane-tylko-przez-backend.md), [016](../decisions/016-nagranie-jednym-plikiem.md)

Obejmuje drogę od kliknięcia „Nagrywaj” do gotowej transkrypcji. Dalszy ciąg opisuje [summary-ai.md](summary-ai.md).

## Statusy wykładu

```
created ──upload-complete──> transcribing ──refresh: STT ok──> summarizing ──> done
   │                              │                                 │
   └── (plik nie dotarł)          └── refresh: STT błąd ──> failed <─┘ błąd Gemini
                                                              │
                                          POST /retry ────────┘ (wraca do etapu, który się nie udał)
```

| Status | Znaczenie |
|---|---|
| `created` | dokument istnieje, wydano podpisany URL, pliku jeszcze nie ma |
| `transcribing` | `BatchRecognize` uruchomione, `transcription.operationName` zapisane |
| `summarizing` | transkrypcja zapisana, trwa wywołanie Gemini |
| `done` | jest transkrypcja i podsumowanie |
| `failed` | `error.stage` (`transcription` / `summary`) i `error.message`. Problemy z uploadem nie zmieniają statusu: wykład zostaje w `created`, a użytkownik może wysłać plik ponownie |

## Krok 1: nagranie w przeglądarce
`web/src/features/recording/recorder.ts`

1. `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } })`. Echo cancellation wyłączamy, bo przy nagrywaniu sali tylko przeszkadza.
2. `new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 })`, `start(10_000)`. `mimeType` to `audio/webm;codecs=opus`, a gdy przeglądarka go nie wspiera (Safari), `audio/mp4` (decyzja 016).
3. Każdy `dataavailable` dopisuje kawałek do tablicy w pamięci i do IndexedDB (klucz: lokalny id nagrania).
4. `navigator.wakeLock.request('screen')`, żeby laptop nie usnął. Licznik czasu i wskaźnik poziomu dźwięku (`AnalyserNode`) pokazują, że nagrywanie działa.
5. `beforeunload` ostrzega przy próbie zamknięcia karty w trakcie nagrywania.
6. Stop: `recorder.stop()`, kawałki sklejone w `new Blob(chunks, { type: recorder.mimeType })`, zatrzymanie ścieżek mikrofonu.

Alternatywnie użytkownik wybiera gotowy plik (`<input type="file" accept="audio/*">`) i od kroku 2 wszystko działa tak samo.

## Krok 2: utworzenie wykładu i podpisany URL

```
POST /lectures
{ "title": "Sieci komputerowe – wykład 7", "contentType": "audio/webm", "sizeBytes": 31457280 }

201
{
  "lecture": { "id": "abc123", "status": "created", ... },
  "upload": {
    "url": "https://storage.googleapis.com/lectora-517017-recordings/recordings/<uid>/abc123/audio?X-Goog-Signature=...",
    "method": "PUT",
    "headers": { "Content-Type": "audio/webm" },
    "expiresAt": "2026-12-16T20:15:00Z"
  }
}
```

Nest:
1. Walidacja DTO: `title` 1–200 znaków, `sizeBytes ≤ MAX_UPLOAD_BYTES`, `contentType` z listy `ALLOWED_AUDIO_TYPES` (`api/src/lectures/dto/create-lecture.dto.ts`):
   `audio/webm`, `audio/ogg`, `audio/mp4` (też Safari przy nagrywaniu i pliki `.m4a`), `audio/mpeg`, `audio/wav`, `audio/x-wav`, `audio/flac`.
   Typ parametru `;codecs=…` jest obcinany przed sprawdzeniem.
2. `lectures/{id}` w Firestore: `ownerUid`, `title`, `status: created`, `audio.path`, `audio.contentType`, `createdAt`.
3. `StorageService.createUploadUrl(path, contentType)`: `file.getSignedUrl({ version: 'v4', action: 'write', expires: +15 min, contentType })`. Podpis przez `signBlob` (bez klucza).

## Krok 3: upload do Cloud Storage
`web/src/features/recording/upload.ts`

- `XMLHttpRequest` z `PUT`, bo daje postęp (`upload.onprogress`), czego `fetch` nie ma. Nagłówek `Content-Type` musi być identyczny z podpisanym.
- Wymaga CORS na buckecie, np. `infra/storage-cors.json`:
  ```json
  [{ "origin": ["https://lectora-517017.web.app", "https://lectora-517017.firebaseapp.com", "http://localhost:5173"],
     "method": ["PUT"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600 }]
  ```
  `gcloud storage buckets update gs://lectora-517017-recordings --cors-file=infra/storage-cors.json`
- Gdy URL wygaśnie przed końcem (wolne łącze), `POST /lectures/:id/upload-url` wydaje nowy.
- Po sukcesie usuwamy kopię z IndexedDB.

## Krok 4: potwierdzenie i start transkrypcji

```
POST /lectures/abc123/upload-complete   →   200 { "lecture": { "status": "transcribing", ... } }
```

Nest (`ProcessingService.startTranscription`):
1. `LecturesService.getOwned(id, uid)`: brak lub cudzy wykład → `404` (nie `403`, żeby nie zdradzać, że istnieje). Status inny niż `created` → `409`.
2. `file.getMetadata()`: brak pliku → `400 Upload not found`. Rozmiar powyżej limitu → usunięcie pliku i `413`.
3. `BatchRecognize` (`TranscriptionService.start`):
   ```ts
   speech.batchRecognize({
     recognizer: `projects/${env.GCP_PROJECT_ID}/locations/${env.STT_LOCATION}/recognizers/_`, // eu
     config: {
       autoDecodingConfig: {},
       languageCodes: ['pl-PL'],
       model: env.STT_MODEL,
       features: { enableAutomaticPunctuation: true },
     },
     files: [{ uri: `gs://${BUCKET}/recordings/${uid}/${id}/audio` }],
     recognitionOutputConfig: {
       gcsOutputConfig: { uri: `gs://${BUCKET}/stt-output/${uid}/${id}/` },
     },
   })
   ```
   Klient: ``new v2.SpeechClient({ apiEndpoint: `${env.STT_LOCATION}-speech.googleapis.com` })``, czyli `eu-speech.googleapis.com`.
4. Zapis `transcription.operationName`, `transcription.startedAt`, `status: transcribing`.
5. Błąd przy starcie → `status: failed`, `error.stage: transcription`.

## Krok 5: polling i zakończenie transkrypcji
Frontend (`useLecturePolling`) co 10 s, dopóki status jest `transcribing` lub `summarizing`:

```
POST /lectures/abc123/refresh   →   200 { "lecture": { ... } }
```

Nest (`ProcessingService.advance`), dla `transcribing`:
1. `speech.checkBatchRecognizeProgress(operationName)` (albo `operationsClient.getOperation`).
2. `done === false` → zwraca wykład bez zmian (opcjonalnie z `progressPercent` z metadanych operacji).
3. Błąd operacji albo błąd dla pliku w `response.results[uri].error` → `failed`.
4. Sukces:
   - odczyt JSON z `stt-output/{uid}/{id}/` (URI z `response.results[uri].uri`),
   - sklejenie `results[].alternatives[0].transcript` w tekst (każdy wynik jako osobny akapit),
   - zapis `transcripts/{uid}/{id}.txt` w buckecie,
   - transakcja Firestore: tylko jeśli status nadal `transcribing`, ustawia `summarizing`, `transcription.transcriptPath`, `transcription.charCount`, `summary.startedAt`.
     Jeśli transakcja przegra (inny `refresh` był szybszy), zwracamy aktualny stan i kończymy.
   - dalej to samo żądanie przechodzi do podsumowania ([summary-ai.md](summary-ai.md)).

## Odczyt transkrypcji
`GET /lectures/:id/transcript` → `text/plain` z `transcripts/{uid}/{id}.txt`. Transkrypcja nie siedzi w Firestore (limit 1 MiB na dokument i zbędny koszt przy liście).

## Ponawianie i usuwanie
- `POST /lectures/:id/retry`: tylko dla `failed`. Według `error.stage`: `transcription` uruchamia krok 4 od nowa, a `summary` przechodzi do `summarizing`.
- `DELETE /lectures/:id`: usuwa obiekty z prefiksów `recordings/`, `stt-output/`, `transcripts/` dla tego wykładu, a potem dokument.

## Układ bucketu

```
gs://lectora-517017-recordings/
  recordings/{uid}/{lectureId}/audio          ← nagranie (PUT z przeglądarki)
  stt-output/{uid}/{lectureId}/…json          ← surowy wynik BatchRecognize
  transcripts/{uid}/{lectureId}.txt           ← sklejony tekst
```

Opcjonalnie reguła cyklu życia bucketu: usuwanie `stt-output/` po 30 dniach.

## Uprawnienia (faza 2 i 3)
- `lectora-api`: `roles/datastore.user`, `roles/storage.objectAdmin` na buckecie, `roles/iam.serviceAccountTokenCreator` na sobie, `roles/speech.client`.
- **Do sprawdzenia:** jeśli `BatchRecognize` zgłosi brak dostępu do bucketu, trzeba nadać `roles/storage.objectAdmin` na buckecie agentowi usługi Speech (`service-569450934873@gcp-sa-speech.iam.gserviceaccount.com`).

## Co pokazać na demo
Nagranie ~1 minuty, pasek postępu uploadu, zmiana statusu `transcribing → summarizing → done`, a w konsoli GCP plik w buckecie i wpisy w logach Cloud Run.
