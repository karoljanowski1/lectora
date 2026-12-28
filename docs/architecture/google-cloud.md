# Usługi Google Cloud w Lectorze

Przegląd wszystkich usług Google Cloud i Firebase, z których korzysta Lectora: po co jest dana usługa, jak jest skonfigurowana, kto ma do niej dostęp i jak woła ją kod. Stan na **2026-12-21**. Dokument jest bazą do prezentacji projektu.

Projekt: `lectora-517017` („Lectora”), numer `569450934873`, plan Blaze z budżetem i alertami. Region: `europe-west4` (Holandia) dla wszystkiego, co regionalne (decyzja [008](../decisions/008-region-europe-west4.md)). Firebase siedzi w tym samym projekcie co GCP (decyzja [007](../decisions/007-firebase-w-projekcie-gcp.md)).

## Mapa usług

```
Przeglądarka (React)
  │  1. logowanie e-mail + hasło ───────────────> Firebase Authentication (Identity Toolkit)
  │  2. pliki strony <──────────────────────────── Firebase Hosting (CDN)
  │  3. REST z ID tokenem ──────────────────────> Cloud Run: lectora-api (NestJS, europe-west4)
  │                                                  │ konto usługi lectora-api@ (ADC, bez kluczy)
  │                                                  ├──> Firestore (Native, europe-west4): lectures/{id}
  │                                                  ├──> Cloud Storage: tworzy sesję resumable uploadu
  │                                                  ├──> Speech-to-Text v2 (eu)        [faza 3]
  │                                                  └──> Agent Platform: Gemini Helium (global) [faza 4]
  │  4. PUT paczek audio (sesja resumable) ──────> Cloud Storage: gs://lectora-517017-recordings
  │
Wdrożenie: gcloud run deploy --source → Cloud Build → Artifact Registry → Cloud Run
Logi i metryki: Cloud Logging, Cloud Monitoring
```

## Stan usług

| Usługa | Do czego | Stan |
|---|---|---|
| Firebase Authentication | konta e-mail + hasło, ID tokeny | działa (faza 1) |
| Firebase Hosting | frontend `web/dist` | działa, https://lectora-517017.web.app |
| Cloud Run | backend `lectora-api` | działa, rewizja `lectora-api-00006-mmm` **bez** `/lectures` i bez zmiennych fazy 2: potrzebne `make deploy` |
| Cloud Build + Artifact Registry | budowanie obrazu backendu | działa |
| IAM | konto `lectora-api` i jego role | role nadane 2026-12-21 |
| Firestore | dokumenty wykładów | baza istnieje od 2026-12-07; reguły i indeks wdrożone 2026-12-21 |
| Cloud Storage | nagrania, wyniki STT, transkrypcje | bucket utworzony 2026-12-21, CORS ustawiony. Upload z frontu sprawdzony 2026-12-21: nagranie 31,7 s z karty w Chrome (lokalny backend, ADC dewelopera), obiekt w GCS bajt w bajt równy plikowi z przeglądarki (183 408 B, `cmp`), ffmpeg dekoduje całość (Opus 48 kHz stereo) |
| Speech-to-Text v2 | transkrypcja | działa na Cloud Run od rewizji `lectora-api-00008-8wv` (2026-12-21), `chirp_3`, `eu` |
| Agent Platform API (dawniej Vertex AI), Gemini | podsumowanie | włączone 2026-12-21, `gemini-helium` w `global` (decyzja 025); na Cloud Run od rewizji `lectora-api-00009-v5j` (2026-12-21) |
| Cloud Logging / Monitoring | logi Cloud Run, alerty | API włączone, alerty w fazie 5 |

---

## Firebase Authentication
Decyzja [010](../decisions/010-logowanie-email-haslo.md), flow [auth.md](../flow/auth.md).

- **Rola:** rejestracja i logowanie e-mail + hasło. Frontend używa `firebase/auth` (Firebase JS SDK). Po zalogowaniu dostaje **ID token** (JWT podpisany przez Google, ważny 1 h, odświeżany automatycznie).
- **Backend:** każdy endpoint poza `/health` wymaga nagłówka `Authorization: Bearer <ID token>`. Globalny `FirebaseAuthGuard` woła `getAuth().verifyIdToken(token)` z `firebase-admin`. Weryfikacja sprawdza podpis kluczami publicznymi Google i `aud = lectora-517017`, bez kluczy po stronie serwera.
- **API Google pod spodem:** `identitytoolkit.googleapis.com` (logowanie), `securetoken.googleapis.com` (odświeżanie tokenów).
- **Przechowywanie sesji w przeglądarce:** IndexedDB (`browserLocalPersistence`).

## Firebase Hosting
Decyzja [015](../decisions/015-firebase-hosting-cors.md).

- **Rola:** statyczny frontend (React + Vite) na CDN Google z HTTPS. Adresy: `https://lectora-517017.web.app`, `https://lectora-517017.firebaseapp.com`.
- **Konfiguracja (`firebase.json`):** `public: web/dist`, rewrite `** → /index.html` (trasy React Router), `/assets/**` z cache na rok (`immutable`), `/index.html` z `no-cache`.
- **Wdrożenie:** `make deploy-web`, czyli build z `VITE_API_URL` z Cloud Run i potem `firebase deploy --only hosting`.
- API **nie** idzie przez Hosting (bez rewrite na Cloud Run), więc backend ma własny CORS.

## Cloud Run
Decyzje [006](../decisions/006-konto-uslugi-lectora-api.md), [009](../decisions/009-react-nest.md), [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), szczegóły w [backend.md](backend.md).

- **Rola:** kontener z backendem NestJS (`lectora-api`), skalowany od zera.
- **Konfiguracja usługi (2026-12-21):**

  | Parametr | Wartość |
  |---|---|
  | Region | `europe-west4` |
  | URL | `https://lectora-api-tus5zvzkwq-ez.a.run.app` |
  | Konto usługi | `lectora-api@lectora-517017.iam.gserviceaccount.com` |
  | CPU / pamięć | 1 vCPU / 512 MiB, startup CPU boost |
  | Skalowanie | min 0, max 3 instancje |
  | Timeout żądania | 300 s |
  | Dostęp | `--allow-unauthenticated` (logowanie sprawdza aplikacja, nie IAM) |
  | Zmienne | `api/env.prod.yaml`: `GCP_PROJECT_ID`, `GCP_REGION`, `CORS_ORIGINS`, `NODE_ENV`, `BUCKET`, `MAX_UPLOAD_BYTES`, `STT_LOCATION`, `STT_MODEL` |

- **Poświadczenia:** bez plików kluczy. Biblioteki Google w kontenerze dostają token konta `lectora-api` z serwera metadanych (Application Default Credentials, ADC).
- Zmienne z fazy 2 są na Cloud Run od rewizji `lectora-api-00007-q8k`, a `STT_LOCATION` i `STT_MODEL` od `lectora-api-00008-8wv` (oba wdrożenia 2026-12-21).

Test produkcji po wdrożeniu `lectora-api-00008-8wv` (2026-12-21), wywołania z zalogowanej przeglądarki do `https://lectora-api-tus5zvzkwq-ez.a.run.app`:

| Krok | Wynik |
|---|---|
| `GET /lectures` | `200` |
| `GET /lectures/:id/audio-url` | `200`, adres podpisany przez `lectora-api@` (`X-Goog-Credential`): `signBlob` na samym sobie działa bez klucza |
| `<audio src>` z tym adresem | metadane wczytane, odtwarzanie gotowe |
| nowy wykład (3 s tonu z `MediaRecorder`) → `PUT` do sesji → `upload-complete` | `200`, status `transcribing` od razu |
| `refresh` | `done` po 16 s (pusty tekst, bo sam ton); w Cloud Logging wpis `Start transkrypcji` z `jsonPayload.params.model = chirp_3` |
| `DELETE` wykładu testowego | `204` |

## Cloud Build i Artifact Registry
- `gcloud run deploy --source api` pakuje katalog `api/`, Cloud Build buduje obraz z `api/Dockerfile` (dwa etapy, `node:24-slim`), a obraz trafia do repozytorium Artifact Registry `cloud-run-source-deploy` (Docker, `europe-west4`).
- Źródła wdrożeń leżą w buckecie `run-sources-lectora-517017-europe-west4`, który tworzy Cloud Run i który jest oddzielony od danych użytkowników (decyzja 017).
- Cloud Build działa na domyślnym koncie Compute (`569450934873-compute@…`). To znany punkt do uporządkowania w fazie 5 (decyzja 006).

## IAM: konta i role
Decyzja [006](../decisions/006-konto-uslugi-lectora-api.md).

Zasada: backend ma własne konto usługi z najmniejszym potrzebnym zestawem ról, bez kluczy JSON.

| Kto | Rola | Na czym | Po co | Od |
|---|---|---|---|---|
| `lectora-api@` | `roles/datastore.user` | projekt | odczyt i zapis dokumentów Firestore | 2026-12-21 |
| `lectora-api@` | `roles/storage.objectAdmin` | tylko bucket `lectora-517017-recordings` | sesje uploadu, metadane, usuwanie obiektów | 2026-12-21 |
| konto dewelopera | `roles/iam.serviceAccountTokenCreator` | konto `lectora-api@` | lokalny backend może działać jako `lectora-api` (impersonacja) i podpisywać adresy jego imieniem | 2026-12-21 |
| `lectora-api@` | `roles/iam.serviceAccountTokenCreator` | **samo siebie** (`lectora-api@`) | `signBlob` do podpisanych URL-i odsłuchu na Cloud Run (decyzja 022) | 2026-12-21 |
| `lectora-api@` | `roles/speech.client` | projekt | `BatchRecognize` i sprawdzanie operacji | 2026-12-21 |
| `lectora-api@` | `roles/aiplatform.user` | projekt | `generateContent` na modelach Gemini (uprawnienie `aiplatform.endpoints.predict`) | 2026-12-21 |

Rola na buckecie, a nie na projekcie: konto backendu nie widzi bucketu ze źródłami Cloud Run ani żadnego innego.

Komendy wykonane 2026-12-21:
```bash
gcloud projects add-iam-policy-binding lectora-517017 \
  --member=serviceAccount:lectora-api@lectora-517017.iam.gserviceaccount.com --role=roles/datastore.user
gcloud storage buckets add-iam-policy-binding gs://lectora-517017-recordings \
  --member=serviceAccount:lectora-api@lectora-517017.iam.gserviceaccount.com --role=roles/storage.objectAdmin
gcloud iam service-accounts add-iam-policy-binding lectora-api@lectora-517017.iam.gserviceaccount.com \
  --member=user:<konto dewelopera> --role=roles/iam.serviceAccountTokenCreator
```

Inne konta w projekcie: `firebase-adminsdk-fbsvc@` (tworzy je Firebase, nieużywane przez kod) i domyślne konto Compute (Cloud Build).

## Firestore
Decyzje [008](../decisions/008-region-europe-west4.md), [014](../decisions/014-dane-tylko-przez-backend.md), [020](../decisions/020-api-wykladow-firebase-admin.md).

- **Baza:** `(default)`, tryb **Native**, edycja Standard, lokalizacja `europe-west4`, utworzona 2026-12-07. Free tier aktywny (dzienny darmowy limit odczytów i zapisów). Ochrona przed usunięciem i odzyskiwanie do punktu w czasie (PITR) wyłączone. Dostępne są wersje sprzed 1 h (`versionRetentionPeriod: 3600s`).
- **Dane:** kolekcja `lectures`, jeden dokument na wykład (model w [backend.md](backend.md#model-danych-firestore)).
- **Dostęp:** tylko backend, przez `firebase-admin/firestore` (Admin SDK omija reguły). Konto `lectora-api` ma `roles/datastore.user`.
- **Reguły (`firestore.rules`, wdrożone 2026-12-21):** `allow read, write: if false` dla wszystkich dokumentów. Klient z Firebase JS SDK nie przeczyta ani nie zapisze niczego bezpośrednio.
- **Indeks złożony (`firestore.indexes.json`):** `lectures`: `ownerUid ASC, createdAt DESC`, potrzebny do `GET /lectures` (`where ownerUid == … orderBy createdAt desc`). Po wdrożeniu indeks budował się kilka minut (stan `CREATING`). W tym czasie zapytanie kończyło się błędem `FAILED_PRECONDITION: The query requires an index… currently building`.
- **Wdrożenie reguł i indeksów:** `make deploy-rules`, czyli `firebase deploy --only firestore`.
- **Właściwości użyte w kodzie:**
  - `doc().id` generuje id przed zapisem, żeby użyć go w ścieżce pliku,
  - `create()` nie nadpisuje istniejącego dokumentu,
  - `update()` ze ścieżkami z kropką (`'audio.sizeBytes'`),
  - `Timestamp` dla dat,
  - `ignoreUndefinedProperties`, żeby pola opcjonalne nie psuły zapisu.

## Cloud Storage
Decyzje [017](../decisions/017-bucket-nagran.md), [018](../decisions/018-upload-na-biezaco-resumable.md), [020](../decisions/020-api-wykladow-firebase-admin.md), [021](../decisions/021-fetch-308-gcs.md), flow [record.md](../flow/record.md).

### Bucket `gs://lectora-517017-recordings`
Utworzony 2026-12-21:
```bash
gcloud storage buckets create gs://lectora-517017-recordings --project lectora-517017 \
  --location europe-west4 --uniform-bucket-level-access --public-access-prevention
```

| Ustawienie | Wartość | Znaczenie |
|---|---|---|
| Lokalizacja | `EUROPE-WEST4` (region) | dane w UE, ten sam region co Cloud Run i Firestore |
| Klasa | `STANDARD` | częsty dostęp, bez minimalnego czasu przechowywania |
| Uniform bucket-level access | włączone | dostęp tylko przez IAM, bez ACL na obiektach |
| Public access prevention | `enforced` | żadnego obiektu nie da się upublicznić |
| Soft delete | 7 dni (domyślne) | usunięty obiekt da się przywrócić przez 7 dni i za ten czas płaci się jak za zwykły |
| CORS | z `infra/storage-cors.json` | patrz niżej |

Układ obiektów:
```
recordings/{uid}/{lectureId}/audio      nagranie (sesja resumable z przeglądarki)
stt-output/{uid}/{lectureId}/…json      surowy wynik BatchRecognize (faza 3)
stt-input/{uid}/{lectureId}/{start}/N   części nagrań ponad 19 min, usuwane po transkrypcji (decyzja 028)
transcripts/{uid}/{lectureId}.txt       sklejona transkrypcja (faza 3); po ponownej `.v2.txt`
transcripts/{uid}/{lectureId}.segments.json  akapity z czasem (decyzja 027)
```

### Resumable upload (upload wznawialny)
To mechanizm GCS do wysyłania dużych plików w częściach. Lectora wysyła nim nagranie **w trakcie nagrywania**:
1. Backend (`StorageService.createUploadSession`) woła `file.createResumableUpload({ origin, metadata: { contentType } })`. GCS zwraca adres sesji (`…/upload/storage/v1/b/lectora-517017-recordings/o?uploadType=resumable&upload_id=…`).
2. Adres działa jak przepustka: pozwala zapisać **tylko ten jeden obiekt**, bez logowania, przez 7 dni. Dlatego API oddaje go tylko w odpowiedzi i nigdy go nie loguje ani nie zapisuje.
3. Przeglądarka wysyła paczki `PUT` z nagłówkiem `Content-Range: bytes {start}-{end}/*`. Każda paczka poza ostatnią musi być wielokrotnością **256 KiB**. GCS odpowiada `308` i nagłówkiem `Range: bytes=0-{ostatni}`.
4. Stan sesji: `PUT` bez treści z `Content-Range: bytes */*` zwraca `308` z potwierdzonym zakresem.
5. Ostatnia paczka niesie rozmiar całkowity (`bytes {start}-{end}/{total}`). GCS odpowiada `200` i obiekt pojawia się w buckecie.

Zaletą jest to, że audio nie przechodzi przez Cloud Run, więc nie ma limitu rozmiaru żądania ani kosztu CPU backendu.

### CORS bucketu
Przeglądarka wysyła `PUT` do `storage.googleapis.com` z innego originu, więc bucket musi na to pozwolić. `infra/storage-cors.json`, wgrane 2026-12-21 (`make storage-cors`):

| Pole | Wartość | Po co |
|---|---|---|
| `origin` | `https://lectora-517017.web.app`, `https://lectora-517017.firebaseapp.com`, `http://localhost:5173` | tylko nasz frontend |
| `method` | `PUT` | wysyłanie paczek |
| `responseHeader` | `Content-Type`, `Content-Range`, `Range` | JS musi widzieć `Range` z odpowiedzi `308` |
| `maxAgeSeconds` | `3600` | cache preflight w przeglądarce |

Do tego `origin` przekazany przy tworzeniu sesji: GCS dokłada nagłówki CORS do odpowiedzi na `PUT`-y tej sesji. Backend przekazuje origin z żądania tylko wtedy, gdy jest na liście `CORS_ORIGINS`.

### Test w przeglądarce (2026-12-21)
Z zalogowanej strony `http://localhost:5173`, z lokalnym backendem:

| Krok | Wynik |
|---|---|
| `POST /lectures` (`audio/webm;codecs=opus`) | `201`, wykład `created`, `contentType` obcięty do `audio/webm`, jest `sessionUrl` |
| `PUT` 256 KiB, `Content-Range: bytes 0-262143/*` | `308`, `Range: bytes=0-262143` widoczny z JS, odpowiedź typu `cors`, bez przekierowania |
| `PUT` bez treści, `Content-Range: bytes */*` | `308`, `Range: bytes=0-262143` |
| ostatni `PUT` 100 B, `bytes 262144-262243/262244` | `200`, obiekt w buckecie |
| `POST /lectures/:id/upload-complete` | `200`, `sizeBytes: 262244`, `uploaded: true` |
| `DELETE /lectures/:id` | `204`, potem `GET` zwraca `404`, obiekt widoczny jako soft-deleted |

Wniosek: `fetch` wystarcza, `XMLHttpRequest` nie jest potrzebny (decyzja [021](../decisions/021-fetch-308-gcs.md)).

### Odsłuch: podpisany URL V4 (decyzja [022](../decisions/022-odsluch-podpisany-url.md))
Bucket jest prywatny, a `<audio>` nie wyśle tokenu. Dlatego `GET /lectures/:id/audio-url` zwraca **podpisany URL V4**: zwykły adres `https://storage.googleapis.com/lectora-517017-recordings/recordings/...` z parametrami `X-Goog-Algorithm=GOOG4-RSA-SHA256`, `X-Goog-Credential` (konto `lectora-api@`, data, region `auto`), `X-Goog-Expires=1800` i `X-Goog-Signature`. GCS sam sprawdza podpis i czas, więc backend nie bierze udziału w pobieraniu.

Jak powstaje podpis bez klucza prywatnego:
1. Biblioteka `@google-cloud/storage` składa „string to sign” (metoda, ścieżka, nagłówki, czas).
2. Wysyła jego skrót do **IAM Credentials API**: `POST https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/lectora-api@lectora-517017.iam.gserviceaccount.com:signBlob`.
3. Google podpisuje go kluczem konta usługi, którym zarządza samo (klucz nigdy nie opuszcza Google).
4. Biblioteka dokleja podpis do adresu.

Wymagane uprawnienie: `iam.serviceAccounts.signBlob` (w roli `roles/iam.serviceAccountTokenCreator`) na koncie `lectora-api@`. API `iamcredentials.googleapis.com` jest włączone w projekcie.

Odtwarzanie: `<audio src>` bez `crossOrigin`, więc żądanie mediów idzie w trybie no-cors i CORS bucketu (tylko `PUT`) wystarcza. Przewijanie to żądania `Range` obsługiwane przez GCS.

Testy 2026-12-21 z lokalnym backendem:

| ADC | Wynik |
|---|---|
| `authorized_user` (zwykłe konto dewelopera) | podpis się nie udaje (`Cannot sign data without client_email`), API zwraca `503` |
| `impersonated_service_account` (`lectora-api@`) | podpisany URL działa: `<audio>` ładuje nagranie z `storage.googleapis.com` (31,6 s), przewinięcie na 20 s i odtwarzanie bez błędów |
| dowolne, nagranie bez potwierdzonego uploadu | `409` |

Po przejściu na impersonację lista wykładów, edycja i odsłuch działały bez zmian w kodzie, czyli role `lectora-api@` (`datastore.user`, `storage.objectAdmin` na buckecie) wystarczają. To pierwszy test z uprawnieniami konta backendu, a nie właściciela projektu.

## Speech-to-Text v2 (faza 3)
Decyzja [005](../decisions/005-speech-to-text-eu.md), flow [record.md](../flow/record.md) kroki 5–6.

Decyzja [023](../decisions/023-transkrypcja-chirp3-status-done.md): model i status końcowy.

- `BatchRecognize` w lokalizacji `eu`. Klient `@google-cloud/speech` (`v2.SpeechClient`) z `apiEndpoint: 'eu-speech.googleapis.com'`: globalny endpoint nie zna lokalizacji `eu` ani jej operacji.
- Recognizer `projects/lectora-517017/locations/eu/recognizers/_` (domyślny, konfiguracja w żądaniu): model `chirp_3`, `languageCodes: ['pl-PL']`, `enableAutomaticPunctuation`, `enableWordTimeOffsets`, `autoDecodingConfig: {}`.
- Wejście: `gs://lectora-517017-recordings/recordings/{uid}/{id}/audio`. Wynik: JSON w `stt-output/{uid}/{id}/` (`gcsOutputConfig`), potem sklejony tekst w `transcripts/{uid}/{id}.txt` i akapity w `.segments.json`.
- **Limity `chirp_3`:** do 1 godziny na plik, a z czasami słów do **20 minut**. Dłuższe nagrania API dzieli przez ffmpeg na części po 18 minut i wysyła po najwyżej 5 plików na operację (`Number of files is restricted to 5`, [decyzja 028](../decisions/028-podzial-nagrania-ffmpeg.md)).
- To długotrwała operacja (LRO). Nest zapisuje jej nazwę (`projects/569450934873/locations/eu/operations/…`) w Firestore i sprawdza ją przy `POST /lectures/:id/refresh` (`checkBatchRecognizeProgress`), bez pracy w tle (decyzja 012).
- API `speech.googleapis.com` włączone, rola `roles/speech.client` nadana `lectora-api@` 2026-12-21:
  ```bash
  gcloud projects add-iam-policy-binding lectora-517017 \
    --member=serviceAccount:lectora-api@lectora-517017.iam.gserviceaccount.com --role=roles/speech.client --condition=None
  ```
  Przez ok. minutę po nadaniu `BatchRecognize` zwracał `PERMISSION_DENIED` (propagacja IAM).

Test modeli w `eu` dla `pl-PL` (2026-12-21, nagranie WebM/Opus 31,6 s):

| Model | Wynik |
|---|---|
| `chirp_3` | działa: polski tekst z interpunkcją, rozliczone 32 s, wynik po 361,6 s |
| `chirp_2` | `INVALID_ARGUMENT`: model nie istnieje w lokalizacji `eu` |
| `long` | `INVALID_ARGUMENT`: konfiguracja z nieobsługiwanymi polami |

- WebM z `MediaRecorder` bez długości w nagłówku (decyzja 019) dekoduje się przez `autoDecodingConfig` bez problemu.
- **Czas:** przetwarzanie wsadowe ma zmienne opóźnienie: test modeli czekał 6 min, a pełny przepływ w aplikacji niecałe 67 s (start 12:36:07, JSON w buckecie 12:36:15, wykrycie przy `refresh` 12:37:14). Płaci się za długość audio, nie za czekanie.
- **Dostęp do bucketu:** agent usługi Speech nie potrzebuje roli na buckecie. Odczyt nagrania i zapis JSON w `stt-output/` idą z uprawnieniami `lectora-api@` (`storage.objectAdmin` na buckecie).

Pełny przepływ w aplikacji (2026-12-21, lokalny backend z ADC `lectora-api@`, nagranie 31,6 s):

| Krok | Wynik |
|---|---|
| `POST /lectures/:id/retry` (nagranie sprzed fazy 3) | `200`, status `transcribing`, nazwa operacji w Firestore |
| `BatchRecognize` | `stt-output/{uid}/{id}/audio_transcript_<uuid>.json`, 1 327 B |
| `POST /lectures/:id/refresh` (polling co 10 s) | po ok. 1 min status `done`, `transcripts/{uid}/{id}.txt`, 443 znaki |
| `GET /lectures/:id/transcript` | `{ text }`, tekst widoczny w karcie „Transkrypcja” |
| automatyczny start po `upload-complete` (nowe nagranie) | status `transcribing` od razu w odpowiedzi, jedna operacja w logach |
| dwa równoległe `retry` | jedna operacja `BatchRecognize` (rezerwacja w transakcji Firestore) |
| 1 000 sztucznych bajtów zamiast audio | `failed`: „Audio data does not appear to be in a supported encoding…”, w UI „Spróbuj ponownie” |

### Długi wykład na produkcji (2026-12-21)
Nagranie 50 min z YouTube (zajęcia z zarządzania projektami), WebM/Opus 17,1 MB, wykład `tDQxkrPkAdnWi4Dk1JrN`:

| Etap | Wynik |
|---|---|
| `BatchRecognize` `chirp_3`, `eu` | 2 min 49 s; 57 894 znaki, 8 423 słowa |
| Kształt wyniku | **jeden** `result` na całe nagranie, bez `resultEndOffset`; w `metadata.prompt` widać instrukcję modelu „Only output the transcript, with no newlines”. Dlatego tekst nie ma akapitów |
| Jakość | terminy poprawne; nazwiska przekręcone („Szer, Idvir” zamiast Shenhar, Dvir); dużo wtrąceń mówcy („powiedzmy sobie” 97×, „że tak powiem” 35×) |
| Gemini Helium (`global`) | 9,8 s; 11 pojęć, wszystkie obecne w transkrypcji; `assessment` pusty, zgodnie z treścią (brak słów „egzamin”, „zalicz”) |

Test funkcji `chirp_3` w `eu` na 1-minutowym nagraniu (2026-12-21):

| Funkcja | Wynik |
|---|---|
| `features.enableWordTimeOffsets: true` | działa: każde słowo z `startOffset` i `endOffset`; w pliku w GCS jako tekst (`"1.120s"`), pierwsze słowo bez `startOffset`. Używane w aplikacji ([decyzja 027](../decisions/027-akapity-i-znaczniki-czasu.md)) |
| `features.diarizationConfig` (rozpoznawanie mówców) | `INVALID_ARGUMENT: Config contains unsupported fields` |

Test przez kod aplikacji (2026-12-28): 6 minut wykładu, 2,0 MB, wynik po 54 s, 7 akapitów po ok. minucie. Cały wykład (50 min) w jednym pliku z czasami słów: błąd „Only audio files up to 20 minutes long are supported”; w 3 częściach: ok. 2 min 45 s, 56 akapitów, 58 060 znaków.

Błąd „Audio data does not appear to be in a supported encoding” w teście z 2026-12-21 nie pochodził ze Speech-to-Text: do bucketu trafił HTML strony (630 B, serwer deweloperski zwrócił `index.html` zamiast pliku audio). Wskazówka: przy tym błędzie najpierw sprawdzić rozmiar i początek obiektu (`gcloud storage ls -L`, `gcloud storage cat`).

## Agent Platform API: Gemini (faza 4)
Decyzje [013](../decisions/013-vertex-ai-gemini.md) i [024](../decisions/024-podsumowanie-gemini-helium.md), flow [summary-ai.md](../flow/summary-ai.md).

- **Nazwa:** `aiplatform.googleapis.com` to Agent Platform API. Vertex AI to dawna nazwa tej samej usługi; w SDK `@google/genai` nadal `vertexai: true`.
- **Włączenie** 2026-12-21:

```bash
gcloud services enable aiplatform.googleapis.com --project lectora-517017
gcloud projects add-iam-policy-binding lectora-517017 \
  --member=serviceAccount:lectora-api@lectora-517017.iam.gserviceaccount.com \
  --role=roles/aiplatform.user --condition=None
```

- **Propagacja IAM:** przez ok. 1–2 min po nadaniu roli `403 Permission 'aiplatform.endpoints.predict' denied`, potem OK.
- **Model i lokalizacja:** `gemini-helium` w `global` (endpoint `aiplatform.googleapis.com`, decyzja 025), zmienne `GEMINI_MODEL`, `GEMINI_LOCATION`. Uwierzytelnienie ADC, bez klucza API. W UE Helium nie ma (404 także na endpoincie wieloregionowym `aiplatform.eu.rep.googleapis.com`).

Test dostępności 2026-12-21 (szczegóły w decyzji 024):

| Model | regiony europejskie (`europe-west4` i inne) | `eu` | `global` | `us` |
|---|---|---|---|---|
| `gemini-helium` | 404 (brak modelu) | 404 | 429 (po jednym OK) | OK do ok. 13:40 UTC, potem też 429 |
| `gemini-4-argon` | 404 | 429 | 429 (po jednym OK) | 429 |

- **429 `RESOURCE_EXHAUSTED`**: treść błędu typowa dla przeciążenia wspólnej puli Google (dynamic shared quota). W Service Usage API limity tokenów projektu mają `effectiveLimit: -1` (bez limitu), a limity liczby żądań nie mają wartości, więc nie potwierdziliśmy ich do końca. Rozwiązania płatne: Provisioned Throughput.
- **Wywołanie:** `generateContent` z `systemInstruction`, `responseMimeType: application/json`, `responseJsonSchema` (z `z.toJSONSchema`), `temperature 0.2`, `thinkingLevel LOW`.
- **Dane:** przy `global` Google sam wybiera centrum danych do przetworzenia tekstu (może być poza UE; dokumentacja odradza `global` przy wymaganiach co do miejsca przetwarzania). Nagranie, transkrypcja i podsumowanie są przechowywane w UE.

Wyniki (2026-12-21, lokalnie, konto `lectora-api@` przez impersonację):

| Przebieg | Wynik |
|---|---|
| Nagranie 13:09 (443 znaki, luźna rozmowa) przez `POST /retry` | `done` po 3,5 s; model napisał, że to rozmowa bez struktury wykładu; `assessment` pusty |
| Sztuczny wykład (tekst, 1 301 tokenów wejścia) bezpośrednio przez `SummaryService` | 8,9 s, 759 tokenów wyjścia; 6 pojęć; 4 pozycje egzamin/zaliczenie z dosłownymi cytatami |
| Pełny przebieg: syntezator mowy macOS (głos Zosia) → WebM/Opus 256 KB → upload → STT `chirp_3` → Gemini | ok. 17 s od `upload-complete` do `done`; sekcja „Egzamin i zaliczenie” z datą 26 stycznia i terminem projektu |
| Helium w `global` w trakcie testu | 3 ponowienia (2 s, 8 s), potem `failed`, „Gemini chwilowo niedostępne (HTTP 429), spróbuj ponownie” |
| Produkcja, rewizja `lectora-api-00009-v5j` (14:06–14:09 UTC): nagranie z syntezatora przez API na Cloud Run | upload i transkrypcja OK; podsumowanie: 4 próby (`upload-complete` i 3× `retry`), za każdym razem 3× 429 w logach (`Gemini chwilowo niedostępne, ponawiam`), status `failed` z `stage: summary`. Brak 403, więc konto `lectora-api@` na Cloud Run ma dostęp do Agent Platform; brakuje tylko wolnej mocy w `global` |

## Cloud Logging i Monitoring
- Cloud Run zbiera stdout i stderr kontenera do Cloud Logging, bez dodatkowej konfiguracji.
- Na Cloud Run (`NODE_ENV=production`) Nest pisze logi jako JSON (`ConsoleLogger({ json: true })`), np. `{"level":"log","message":"Nagranie w buckecie","context":"LecturesService","params":{"lectureId":"…","sizeBytes":358400}}`. Cloud Logging zapisuje to jako `jsonPayload`, więc da się filtrować po `jsonPayload.params.lectureId`. Pole poziomu nazywa się `level`, a Cloud Logging czyta `severity`, więc do fazy 5 wszystkie wpisy mają poziom DEFAULT.
- Backend nigdy nie loguje adresu sesji uploadu ani tokenów.
- Faza 5: logger z polem `severity` w JSON, metryka z logów „przejście do `failed`” i alert e-mail.

## Bezpieczeństwo: podsumowanie
- **Brak kluczy i sekretów w repo i w kontenerze:** wszystko przez ADC i konto `lectora-api`.
- **Najmniejsze uprawnienia:** rola na Storage tylko na jednym buckecie, a Firestore niedostępne dla klienta (reguły `if false`).
- **Dane użytkownika oddzielone ścieżką z `uid`**, a backend sprawdza właściciela przy każdym żądaniu. Cudzy wykład zwraca `404`, nie `403`.
- **Bucket prywatny** (public access prevention). Do zapisu służy wyłącznie adres sesji ważny dla jednego obiektu.
- **CORS na API i na buckecie** tylko dla trzech originów frontendu.

## Lokalne uruchomienie a chmura
- Lokalny backend (`make dev-api`) pracuje na **prawdziwym** Firestore i Storage w projekcie, bez emulatorów.
- Poświadczenia: ADC z `gcloud auth application-default login`. Żeby lokalnie mieć dokładnie uprawnienia Cloud Run, logujemy się z impersonacją:
  ```bash
  gcloud auth application-default login --impersonate-service-account=lectora-api@lectora-517017.iam.gserviceaccount.com
  ```
  Bez impersonacji backend działa z uprawnieniami konta dewelopera (właściciela projektu), co ukrywa brakujące role. Do tego ADC zwykłego użytkownika nie potrafi podpisać URL-i, więc odsłuch (`GET /lectures/:id/audio-url`) działa lokalnie tylko z impersonacją.

## Komendy do sprawdzenia stanu
```bash
gcloud services list --enabled --project lectora-517017
gcloud run services describe lectora-api --region europe-west4 --project lectora-517017
gcloud firestore databases list --project lectora-517017
gcloud firestore indexes composite list --project lectora-517017
gcloud storage buckets describe gs://lectora-517017-recordings
gcloud storage buckets get-iam-policy gs://lectora-517017-recordings
gcloud projects get-iam-policy lectora-517017 --flatten="bindings[].members" \
  --filter="bindings.members:lectora-api" --format="value(bindings.role)"
gcloud storage ls -r gs://lectora-517017-recordings/
```
