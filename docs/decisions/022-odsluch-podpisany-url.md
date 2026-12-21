# 022. Odsłuch nagrania przez podpisany URL V4 (signBlob, bez klucza)

Status: przyjęta, 2026-12-21. Potwierdzona tego samego dnia po porównaniu ze streamingiem przez backend (niżej, w odrzuconych alternatywach).

## Kontekst
Strona `/lectures/:id` ma odtwarzać nagranie z bucketu `lectora-517017-recordings`. Bucket jest prywatny: public access prevention i dostęp tylko przez IAM (decyzja 017). Przeglądarka nie ma uprawnień GCP, a `<audio src>` nie wyśle nagłówka `Authorization` z tokenem Firebase.

## Decyzja
- `GET /lectures/:id/audio-url` zwraca `{ url, expiresAt }`. `url` to **podpisany URL V4** (`GET`) do obiektu `recordings/{uid}/{id}/audio`, ważny 30 minut.
- Backend sprawdza właściciela (cudzy wykład: `404`) i to, że upload jest potwierdzony (`audio.uploadedAt`, inaczej `409`).
- Adres trafia tylko do odpowiedzi. Nie jest logowany ani zapisywany w Firestore.
- Lista (`GET /lectures`) nie podpisuje adresów. Podpis powstaje dopiero po wejściu w nagranie.
- **Podpis bez klucza JSON.** `lectora-api` nie ma klucza prywatnego (decyzja 006), więc `@google-cloud/storage` podpisuje przez **IAM Credentials API**, metodą `projects.serviceAccounts.signBlob`. Wymaga to uprawnienia `iam.serviceAccounts.signBlob` na koncie, którym podpisujemy:
  - na Cloud Run: `lectora-api@` musi mieć `roles/iam.serviceAccountTokenCreator` **na sobie samym** (do nadania przed `make deploy`);
  - lokalnie: ADC z impersonacją `lectora-api@`. Konto dewelopera ma już `roles/iam.serviceAccountTokenCreator` na `lectora-api@`.
- Front odtwarza zwykłym `<audio src={url}>` bez `crossOrigin`. Żądanie mediów idzie w trybie no-cors, więc CORS bucketu (tylko `PUT`) nie trzeba zmieniać. Przewijanie działa przez nagłówek `Range`, który obsługuje sam GCS.
- Gdy adres wygaśnie przy otwartej stronie, a odtwarzacz zgłosi błąd, front pobiera nowy adres.

## Konsekwencje
- Audio nie przechodzi przez Nest ani przy wysyłce (decyzja 018), ani przy odsłuchu. Cloud Run nie płaci za transfer i nie trzyma długich połączeń.
- Kto ma adres, ten przez 30 minut może pobrać ten jeden plik bez logowania. To akceptowalne dla nagrania właściciela. Krótki czas ogranicza skutki wycieku.
- Każde wejście na stronę nagrania to jedno wywołanie `signBlob` (IAM Credentials API, bez opłat).
- Lokalnie ADC zwykłego użytkownika (`authorized_user`) nie potrafi podpisać: biblioteka zgłasza `Cannot sign data without client_email`, a API zwraca `503`. Z ADC z impersonacją `lectora-api@` odsłuch i przewijanie działają. Oba sprawdzone 2026-12-21.

## Odrzucone alternatywy
- **Strumieniowanie audio przez Nest** (`GET /lectures/:id/audio` z `Range`): łamie zasadę z decyzji 018, obciąża Cloud Run transferem, wymaga ręcznej obsługi `Range` i tokenu w adresie (`<audio>` nie wyśle nagłówka `Authorization`). Zalety, z których świadomie rezygnujemy: brak dodatkowej roli IAM (`signBlob`), natychmiastowe odcięcie dostępu zamiast ważności do 30 min, log każdego odsłuchu w backendzie.
- **Klucz JSON konta usługi do podpisywania:** sekret do przechowywania i rotacji (decyzja 006).
- **Publiczny odczyt obiektów albo Firebase Storage z regułami:** bucket celowo nie jest podpięty pod Firebase (decyzja 017).
- **Podpisywanie adresów w `GET /lectures`:** do 50 wywołań `signBlob` przy każdym wejściu na listę.
