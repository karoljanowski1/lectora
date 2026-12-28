# 020. API wykładów: Firestore i Cloud Storage przez firebase-admin

Status: przyjęta, 2026-12-21

## Kontekst
Backend zapisuje wykłady w Firestore i otwiera sesje uploadu w Cloud Storage (decyzja 018). `firebase-admin` jest już w projekcie (weryfikacja ID tokenów, decyzja 010) i zawiera klientów `@google-cloud/firestore` oraz `@google-cloud/storage`.

## Decyzja
- **Jeden klient Google do Firebase, Firestore i Storage:** `firebase-admin`. Ta sama aplikacja (`initializeApp({ projectId })`, poświadczenia z ADC konta `lectora-api`) daje `getAuth()`, `getFirestore()` i `getStorage().bucket(BUCKET)`.
- **Konfiguracja:** `@nestjs/config` ze schematem zod (`api/src/common/config/env.schema.ts`). Każda zmienna ma wartość domyślną, a zła wartość zatrzymuje start aplikacji.
- **Walidacja żądań:** `StandardSchemaValidationPipe` z Nest i schematy zod.
- **`POST /lectures`** najpierw otwiera sesję uploadu, potem tworzy dokument, więc odmowa GCS nie zostawia dokumentu bez sesji. `origin` sesji to nagłówek `Origin` żądania, ale tylko gdy jest na liście `CORS_ORIGINS`.
- **Odpowiedź API** nie zawiera ścieżki w buckecie ani `ownerUid`.
- **Własność:** brak dokumentu albo cudzy dokument to `404`.
- **`DELETE`** usuwa pliki wykładu ze wszystkich prefiksów, potem dokument. Działa też dla porzuconych nagrań w `created`.

Lista endpointów: [backend.md](../architecture/backend.md#api)

## Konsekwencje
- Jedna wersja bibliotek Google. Aktualizacja `firebase-admin` podnosi też klientów Firestore i Storage.
- Usunięty obiekt zostaje w buckecie jako soft-deleted przez 7 dni (domyślna polityka) i przez ten czas zajmuje płatne miejsce ([TODO](../TODO.md)).
- Lista wymaga indeksu złożonego `ownerUid ASC, createdAt DESC`. Po pierwszym wdrożeniu budował się kilka minut i w tym czasie `GET /lectures` zwracał `500` (`FAILED_PRECONDITION`).
- Usunięcie wykładu, którego upload jeszcze trwa, nie zamyka sesji. Przeglądarka może ją dokończyć i zostawić plik bez dokumentu. To rzadki przypadek.
- Przy nagrywaniu rozmiar nie jest znany z góry, więc za duży plik jest usuwany dopiero przy `upload-complete`.

## Odrzucone alternatywy
- Osobne pakiety `@google-cloud/storage` i `@google-cloud/firestore`: druga kopia bibliotek i druga konfiguracja poświadczeń.
- Firebase Storage SDK i reguły Storage: bucket nie jest podpięty pod Firebase (decyzja 017).
- `class-validator`: wymaga klas DTO i metadanych dekoratorów. Zod daje typy z tego samego schematu.
