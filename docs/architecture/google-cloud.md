# Architektura: Google Cloud

Wszystkie usługi Google, z których korzysta Lectora: po co są, jak są ustawione, kto ma do nich dostęp i jak woła je kod.

**Projekt:** `lectora-517017` (nr `569450934873`), plan Blaze z budżetem i alertami. Firebase jest w tym samym projekcie. Stan sprawdzony 2026-12-28.

## Mapa

```
Przeglądarka (React)
  ├─ strona ───────────────> Firebase Hosting
  ├─ logowanie ────────────> Firebase Authentication
  ├─ paczki audio (PUT) ───> Cloud Storage     (adres sesji od backendu)
  ├─ odsłuch (GET) ────────> Cloud Storage     (podpisany adres od backendu)
  └─ REST + ID token ──────> Cloud Run: lectora-api (NestJS), konto lectora-api@
                               ├─> Firestore               dane wykładów
                               ├─> Cloud Storage           pliki
                               ├─> IAM Credentials         podpis adresu
                               ├─> Speech-to-Text v2       transkrypcja
                               └─> Agent Platform (Gemini) podsumowanie

make deploy-api: Cloud Build → Artifact Registry → Cloud Run → logi w Cloud Logging
```

| Usługa | Po co | Gdzie działa |
|---|---|---|
| [Firebase Authentication](#firebase-authentication) | konta i tokeny | globalnie |
| [Firebase Hosting](#firebase-hosting) | strona WWW | CDN Google |
| [Cloud Run](#cloud-run) | backend | `europe-west4` |
| [Firestore](#firestore) | dane wykładów | `europe-west4` |
| [Cloud Storage](#cloud-storage) | nagrania i transkrypcje | `europe-west4` |
| [Speech-to-Text v2](#speech-to-text-v2) | mowa na tekst | `eu` |
| [Agent Platform API](#agent-platform-api-gemini) | podsumowania (Gemini) | `global` |
| [IAM](#iam) | uprawnienia i podpisy | globalnie |
| [Cloud Build, Artifact Registry](#cloud-build-i-artifact-registry) | budowanie i obrazy kontenera | `europe-west4` |
| [Cloud Logging](#cloud-logging) | logi backendu | – |

Region `europe-west4` (Holandia) wybraliśmy, żeby dane były w UE i żeby usługi były obok siebie ([008](../decisions/008-region-europe-west4.md)).

---

## Firebase Authentication

- **Po co:** rejestracja, logowanie i tokeny, którymi przeglądarka przedstawia się backendowi.
- **Konfiguracja:** tylko e-mail + hasło, bez MFA. Dozwolone domeny: `localhost`, `lectora-517017.web.app`, `lectora-517017.firebaseapp.com`.
- **Dostęp:** konto może założyć każdy. Weryfikacja tokenu w backendzie nie wymaga roli IAM.
- **Kod:** frontend `signInWithEmailAndPassword`, `getIdToken`; backend `getAuth().verifyIdToken(token)`.

Szczegóły: [flow/auth.md](../flow/auth.md)

## Firebase Hosting

- **Po co:** serwuje zbudowany frontend (`web/dist`) z CDN, przez HTTPS. Adres: https://lectora-517017.web.app
- **Konfiguracja** (`firebase.json`): każda ścieżka prowadzi do `/index.html`, bo trasy obsługuje React Router. Pliki z `/assets/` są w cache przez rok, bo ich nazwy zmieniają się z każdą wersją. Sama strona (`/index.html` i ścieżki bez kropki, czyli `/` i trasy aplikacji) ma `no-cache`: przeglądarka za każdym razem pyta o aktualną wersję, więc wdrożenie widać od razu po odświeżeniu. Reguła dopasowuje ścieżki, bo Hosting dobiera nagłówki według adresu z żądania, a nie według pliku po przekierowaniu.
- **Dostęp:** publiczny odczyt. Wdraża właściciel projektu.
- **Kod:** żaden. Frontend woła API bezpośrednio pod adresem Cloud Run, bo przekierowanie przez Hosting ma limit 60 s ([015](../decisions/015-firebase-hosting-cors.md)).

## Cloud Run

- **Po co:** uruchamia backend NestJS w kontenerze. Skaluje się do zera, więc bez ruchu nic nie kosztuje.
- **Konfiguracja** usługi `lectora-api`:

  | Parametr | Wartość |
  |---|---|
  | Adres | `https://lectora-api-tus5zvzkwq-ez.a.run.app` |
  | Zasoby | 1 vCPU, 512 MiB, startup CPU boost |
  | Instancje | od 0 do 3, do 80 żądań naraz na instancję |
  | Limit czasu żądania | 300 s, bo `refresh` czeka na Gemini |
  | Konto usługi | `lectora-api@lectora-517017.iam.gserviceaccount.com` |
  | Zmienne | `api/env.prod.yaml` |

- **Dostęp:** `allUsers` ma `roles/run.invoker`, czyli wywołać może każdy. Logowanie sprawdza aplikacja (`FirebaseAuthGuard`). CORS wpuszcza tylko nasz frontend.
- **Kod:** w kontenerze nie ma żadnych kluczy. Biblioteki Google same dostają token konta `lectora-api@` z serwera metadanych. Ten mechanizm to **ADC** (Application Default Credentials).

## Firestore

- **Po co:** baza dokumentów. Jeden wykład to jeden dokument w kolekcji `lectures`: tytuł, status, ścieżki plików, treść podsumowania.
- **Konfiguracja:** baza `(default)`, tryb Native. Indeks złożony `ownerUid ASC, createdAt DESC` dla listy wykładów.
- **Dostęp:** tylko backend, rola `roles/datastore.user`. Reguły (`firestore.rules`) blokują przeglądarkę całkowicie: `allow read, write: if false`. Backend używa Admin SDK, którego reguły nie dotyczą, i sam sprawdza właściciela.
- **Kod:** `getFirestore()` w `common/firebase/firebase.module.ts`, zapytania w `lectures.repository.ts`. Zmiany statusu idą transakcjami, więc dwa równoległe żądania nie uruchomią tej samej pracy dwa razy.

Model dokumentu: [backend.md](backend.md#dokument-wykładu)

## Cloud Storage

- **Po co:** pliki: nagrania, wyniki Speech, transkrypcje.
- **Konfiguracja** bucketu `gs://lectora-517017-recordings`:

  | Ustawienie | Wartość | Po co |
  |---|---|---|
  | Uniform bucket-level access | włączone | dostęp tylko przez IAM, bez osobnych uprawnień na plikach |
  | Public access prevention | wymuszone | niczego nie da się upublicznić |
  | Klasa | Standard | pliki są często czytane |
  | Soft delete | wyłączone (`--clear-soft-delete`) | usunięte nagranie znika od razu, bez możliwości przywrócenia |
  | CORS | `infra/storage-cors.json` | `PUT` z naszego frontendu |
  | Cykl życia | `infra/storage-lifecycle.json` | pliki w `stt-output/` kasowane po 30 dniach |

- **Układ:**

  ```
  recordings/{uid}/{id}/audio             nagranie
  stt-input/{uid}/{id}/{run}/N.webm       części długiego nagrania, tymczasowe ({run}: czas startu w ms)
  stt-output/{uid}/{id}/….json            surowy wynik Speech, kasowany po 30 dniach
  transcripts/{uid}/{id}.txt              tekst
  transcripts/{uid}/{id}.segments.json    akapity z czasem
  ```

- **Dostęp:**
  - `lectora-api@`: `roles/storage.objectAdmin` tylko na tym buckecie, nie na całym projekcie;
  - przeglądarka: tylko przez adres od backendu, czyli sesję uploadu (zapis jednego pliku) albo podpisany URL (odczyt jednego pliku przez 30 minut);
  - właściciel i edytorzy projektu, przez role domyślne. Do edytorów należy domyślne konto Compute, na którym działa Cloud Build.
- **Kod** (`storage.service.ts`): `createResumableUpload`, `getSignedUrl`, `getMetadata`, `download`, `save`, `deleteFiles`.

Szczegóły: [flow/upload.md](../flow/upload.md), [flow/listen.md](../flow/listen.md)

Drugi bucket, `run-sources-lectora-517017-europe-west4`, tworzy sam Cloud Run na kod źródłowy wdrożeń.

## Speech-to-Text v2

- **Po co:** transkrypcja nagrania po polsku, z czasem każdego słowa.
- **Konfiguracja:** model `chirp_3`, lokalizacja `eu`, język `pl-PL`, automatyczna interpunkcja, `enableWordTimeOffsets`. Wszystko w żądaniu, w konsoli nic nie tworzymy. Zmienne: `STT_MODEL`, `STT_LOCATION`.
- **Dostęp:** `lectora-api@` z rolą `roles/speech.client`. Speech czyta i zapisuje w buckecie z uprawnieniami tego konta.
- **Kod** (`transcription.service.ts`): `batchRecognize` zleca zadanie, `checkBatchRecognizeProgress` sprawdza stan. Klient łączy się z `eu-speech.googleapis.com`.

Szczegóły: [flow/transcript.md](../flow/transcript.md)

## Agent Platform API (Gemini)

- **Po co:** podsumowanie transkrypcji. To usługa znana wcześniej jako Vertex AI, API `aiplatform.googleapis.com`.
- **Konfiguracja:** model `gemini-helium`, lokalizacja `global`. Zmienne: `GEMINI_MODEL`, `GEMINI_LOCATION`.
- **Dostęp:** `lectora-api@` z rolą `roles/aiplatform.user`, bez klucza API.
- **Kod** (`summary.service.ts`): `generateContent` z biblioteki `@google/genai`, z flagą `vertexai: true` (nazwa została po staremu).
- **Uwaga:** przy `global` Google sam wybiera centrum danych, więc tekst może być przetwarzany poza UE. Dane są przechowywane w UE.

Szczegóły: [flow/summary.md](../flow/summary.md)

## IAM

Backend ma własne konto usługi `lectora-api@lectora-517017.iam.gserviceaccount.com`, z najmniejszym potrzebnym zestawem ról i bez kluczy JSON ([006](../decisions/006-konto-uslugi-lectora-api.md)).

| Kto | Rola | Na czym | Po co |
|---|---|---|---|
| `lectora-api@` | `roles/datastore.user` | projekt | Firestore |
| `lectora-api@` | `roles/storage.objectAdmin` | bucket nagrań | pliki, sesje uploadu |
| `lectora-api@` | `roles/speech.client` | projekt | transkrypcja |
| `lectora-api@` | `roles/aiplatform.user` | projekt | Gemini |
| `lectora-api@` | `roles/iam.serviceAccountTokenCreator` | samo siebie | podpis adresu odsłuchu (`signBlob`) |
| deweloper | `roles/iam.serviceAccountTokenCreator` | konto `lectora-api@` | lokalny backend działa jako `lectora-api@` |
| `allUsers` | `roles/run.invoker` | usługa Cloud Run | przeglądarka może wołać API |

Tak nadaliśmy role:

```bash
SA=lectora-api@lectora-517017.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding lectora-517017 --member=serviceAccount:$SA --role=roles/datastore.user
gcloud projects add-iam-policy-binding lectora-517017 --member=serviceAccount:$SA --role=roles/speech.client
gcloud projects add-iam-policy-binding lectora-517017 --member=serviceAccount:$SA --role=roles/aiplatform.user
gcloud storage buckets add-iam-policy-binding gs://lectora-517017-recordings --member=serviceAccount:$SA --role=roles/storage.objectAdmin
gcloud iam service-accounts add-iam-policy-binding $SA --member=serviceAccount:$SA --role=roles/iam.serviceAccountTokenCreator
```

Nowa rola zaczyna działać po 1–2 minutach. Do tego czasu usługa zwraca `PERMISSION_DENIED`.

W projekcie są też konta, których kod nie używa: `firebase-adminsdk-fbsvc@` (tworzy je Firebase) i domyślne konto Compute (używa go Cloud Build).

## Cloud Build i Artifact Registry

- **Po co:** `gcloud run deploy --source api` wysyła katalog `api/` do Cloud Build, który buduje obraz z `api/Dockerfile`. Obraz trafia do repozytorium `cloud-run-source-deploy` w Artifact Registry, a stamtąd bierze go Cloud Run. Docker lokalnie nie jest potrzebny.
- **Konfiguracja:** `api/Dockerfile` (`node:24-slim` z doinstalowanym ffmpeg), `api/.gcloudignore`.
- **Dostęp:** Cloud Build działa na domyślnym koncie Compute z rolą `roles/editor`.

## Cloud Logging

- **Po co:** logi backendu. Cloud Run sam zbiera to, co kontener wypisze.
- **Konfiguracja:** na produkcji Nest pisze JSON, więc logi da się filtrować, np. po `jsonPayload.params.lectureId`.
- **Czego nie logujemy:** tokenów, adresów sesji uploadu i podpisanych adresów.

---

## Pliki konfiguracyjne

| Plik | Po co |
|---|---|
| `.firebaserc` | mówi Firebase CLI, z którym projektem pracujemy (`lectora-517017`) |
| `firebase.json` | co wdraża Firebase CLI: katalog strony, przekierowania i cache Hostingu, pliki reguł i indeksów Firestore |
| `firestore.rules` | reguły dostępu do Firestore: przeglądarka nie ma żadnego |
| `firestore.indexes.json` | indeks złożony dla listy wykładów |
| `.firebase/` | cache Firebase CLI z ostatniego wdrożenia; poza repo, można usunąć |
| `infra/storage-cors.json` | CORS bucketu nagrań |
| `infra/storage-lifecycle.json` | cykl życia bucketu nagrań |
| `api/Dockerfile` | jak zbudować obraz backendu |
| `api/.gcloudignore` | czego nie wysyłać do Cloud Build |
| `api/env.prod.yaml` | zmienne środowiskowe Cloud Run, bez sekretów |
| `api/.env.example` | wzór lokalnego `api/.env` |
| `web/.env.local` | konfiguracja Firebase dla frontendu i adres API; poza repo, wzór w `web/.env.example` |
| `Makefile` | wszystkie komendy wdrożenia w jednym miejscu |

Wartości `VITE_FIREBASE_*`, w tym `apiKey`, nie są tajne: i tak trafiają do kodu strony. Wskazują tylko projekt, a dostępu pilnują Firebase Auth i backend.

## Wdrożenie

| Komenda | Co robi |
|---|---|
| `make deploy-api` | buduje obraz i wdraża nową rewizję Cloud Run |
| `make deploy-web` | buduje frontend z adresem API z Cloud Run i wysyła na Hosting |
| `make deploy` | jedno i drugie |
| `make deploy-rules` | reguły i indeksy Firestore |
| `make storage-cors` | CORS bucketu |
| `make storage-lifecycle` | cykl życia bucketu |

## Praca lokalna

Lokalny backend używa **prawdziwych** usług: tej samej bazy i tego samego bucketu co produkcja. Logowanie z impersonacją daje mu dokładnie te uprawnienia, które ma na Cloud Run:

```bash
gcloud auth application-default login --impersonate-service-account=lectora-api@lectora-517017.iam.gserviceaccount.com
```

Bez impersonacji nie działa odsłuch, bo zwykłe konto nie potrafi podpisać adresu.

## Sprawdzenie stanu

```bash
gcloud run services describe lectora-api --region europe-west4 --project lectora-517017
gcloud projects get-iam-policy lectora-517017 --flatten="bindings[].members" \
  --filter="bindings.members:lectora-api" --format="value(bindings.role)"
gcloud storage buckets describe gs://lectora-517017-recordings
gcloud firestore indexes composite list --project lectora-517017
gcloud services list --enabled --project lectora-517017
```
