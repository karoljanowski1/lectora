# 020. API wykładów: Firestore i Cloud Storage przez firebase-admin

Status: przyjęta, 2026-12-21

## Kontekst
Faza 2 potrzebuje w backendzie zapisu wykładów w Firestore i sesji resumable uploadu w Cloud Storage (decyzja 018). `firebase-admin` jest już w projekcie (weryfikacja ID tokenów, decyzja 010) i zawiera klientów `@google-cloud/firestore` oraz `@google-cloud/storage`. Decyzja 019 usunęła odzyskiwanie nagrania po zamknięciu karty, co zmienia, które endpointy są potrzebne.

## Decyzja
- **Jeden klient Google w backendzie:** `firebase-admin`. Ta sama aplikacja (`initializeApp({ projectId })`, poświadczenia z ADC konta `lectora-api`) daje `getAuth()`, `getFirestore()` i `getStorage().bucket(BUCKET)`. Nie deklarujemy osobno `@google-cloud/storage` ani `@google-cloud/firestore`.
- **Konfiguracja:** `@nestjs/config` ze schematem zod (`api/src/common/config/env.schema.ts`). Każda zmienna ma wartość domyślną, a zła wartość zatrzymuje start aplikacji. Zmienne: `PORT`, `GCP_PROJECT_ID`, `BUCKET`, `CORS_ORIGINS`, `MAX_UPLOAD_BYTES`, `NODE_ENV`.
- **Endpointy fazy 2:**
  - `POST /lectures`: sprawdza `title` (1–200 znaków), `contentType` (obcięty z `;codecs=…`, z listy `ALLOWED_AUDIO_TYPES`) i opcjonalny `sizeBytes` (`≤ MAX_UPLOAD_BYTES`, inaczej `413`). Najpierw otwiera sesję resumable, potem tworzy dokument, więc odmowa GCS nie zostawia dokumentu bez sesji.
  - `GET /lectures`: 50 najnowszych wykładów użytkownika.
  - `GET /lectures/:id`.
  - `PATCH /lectures/:id`: zmiana tytułu.
  - `POST /lectures/:id/upload-complete`: sprawdza obiekt w buckecie (`400 Upload not finished`, gdy go nie ma, `413` i usunięcie, gdy za duży). Zapisuje `audio.sizeBytes` i `audio.uploadedAt`. Status zostaje `created` do fazy 3.
  - `DELETE /lectures/:id`: usuwa obiekty spod `recordings/`, `stt-output/` i `transcripts/` wykładu, potem dokument.
- **Odkładamy `POST /lectures/:id/upload-session`:** bez odzyskiwania po zamknięciu karty (019) nowa sesja byłaby potrzebna tylko po 7 dniach nagrywania.
- **`DELETE` jest obowiązkowy już w fazie 2:** porzucone wykłady w `created` (padnięta karta, decyzja 019) trzeba móc usunąć.
- **Walidacja:** `StandardSchemaValidationPipe` z Nest i schematy zod (`@Body({ schema })`, `@Param('id', { schema })`).
- **Odpowiedź API** to `LectureResponse` (`id`, `title`, `status`, `audio: { contentType, sizeBytes, uploaded }`, daty ISO). Bez ścieżki w buckecie i bez `ownerUid`.
- **Własność:** brak dokumentu albo cudzy dokument to `404`.
- **Origin sesji uploadu** to nagłówek `Origin` żądania, ale tylko gdy jest na liście `CORS_ORIGINS`.

## Konsekwencje
- Jedna wersja bibliotek Google, zgodna z tym, co testuje Firebase. Aktualizacja `firebase-admin` podnosi też klientów Firestore i Storage.
- Usunięty obiekt zostaje w buckecie jako soft-deleted przez 7 dni (domyślna polityka nowego bucketu). Da się go przywrócić, ale przez ten czas zajmuje płatne miejsce. **Do decyzji w fazie 5:** czy wyłączyć soft delete na tym buckecie, żeby „usuń” znaczyło usunięcie od razu.
- Lista wymaga indeksu złożonego `ownerUid ASC, createdAt DESC` (`firestore.indexes.json`). Po pierwszym wdrożeniu indeks budował się kilka minut i w tym czasie `GET /lectures` zwracał `500` (`FAILED_PRECONDITION`).
- Usunięcie wykładu, którego upload jeszcze trwa, nie zamyka sesji resumable (adresu nie przechowujemy). Przeglądarka może ją dokończyć i odtworzyć obiekt bez dokumentu. To rzadki przypadek, do sprzątania w fazie 5 (np. reguła cyklu życia bucketu).
- `MAX_UPLOAD_BYTES` jest sprawdzany przy `POST /lectures` (gdy jest `sizeBytes`) i przy `upload-complete`. Przy nagrywaniu rozmiar nie jest znany z góry, więc za duży obiekt zostaje usunięty dopiero przy `upload-complete`.
- Zmiana statusu z `created` na `transcribing` czyta i zapisuje dokument bez transakcji. W fazie 3 przejścia statusu przejdą do `ProcessingService` z transakcją (backend.md).

## Odrzucone alternatywy
- Osobne pakiety `@google-cloud/storage` i `@google-cloud/firestore`: druga kopia bibliotek i druga konfiguracja poświadczeń.
- Firebase Storage SDK i reguły Storage: bucket nie jest podpięty pod Firebase (decyzja 017).
- `class-validator`: wymaga klas DTO i metadanych dekoratorów. Zod daje typy z tego samego schematu.
