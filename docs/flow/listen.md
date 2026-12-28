# Flow: odsłuch nagrania

Na stronie `/lectures/:id`, w tabie „Nagranie”, zwykły `<audio>` odtwarza plik **prosto z Cloud Storage**. Backend daje tylko tymczasowy, podpisany adres.

Decyzja: [022](../decisions/022-odsluch-podpisany-url.md)

## Przebieg

```
Przeglądarka                          NestJS (Cloud Run)               Google
GET /lectures/:id/audio-url ────────> czy to Twój wykład?
                                      getSignedUrl(v4, read, 30 min) ─> IAM Credentials: signBlob
                     <─────────────── { url, expiresAt }             <─ podpis
<audio src={url}> ───────────────────────────────────────────────────> Cloud Storage
                     <──────────────────────────────────────────────── audio (we fragmentach)
```

## Dlaczego podpisany adres

Bucket jest prywatny, przeglądarka nie ma uprawnień Google Cloud, a `<audio>` nie potrafi wysłać nagłówka z tokenem. **Podpisany URL V4** rozwiązuje to tak: to zwykły adres pliku z dopisanym w parametrach podpisem i terminem ważności.

```
https://storage.googleapis.com/lectora-517017-recordings/recordings/{uid}/{id}/audio
  ?X-Goog-Algorithm=GOOG4-RSA-SHA256
  &X-Goog-Credential=lectora-api@…
  &X-Goog-Expires=1800
  &X-Goog-Signature=…
```

Cloud Storage sam sprawdza podpis i czas. Kto ma adres, może przez 30 minut pobrać ten jeden plik, dlatego adresu nie logujemy i nie zapisujemy.

## Jak to działa w Google

Podpis wymaga klucza prywatnego konta usługi, a my celowo nie mamy żadnego pliku z kluczem. Zamiast tego:

1. Biblioteka `@google-cloud/storage` składa tekst do podpisania (metoda, ścieżka, czas).
2. Wysyła go do **IAM Credentials API**, metoda `signBlob`.
3. Google podpisuje kluczem konta `lectora-api@`, który nigdy nie opuszcza Google.
4. Biblioteka dokleja podpis do adresu.

Konto `lectora-api@` ma do tego rolę `roles/iam.serviceAccountTokenCreator` **na sobie samym**.

## Backend

`GET /lectures/:id/audio-url` (`lectures.service.ts`, `storage.service.ts`):

| Sytuacja | Odpowiedź |
|---|---|
| wykład użytkownika, plik wysłany | `200 { url, expiresAt }` |
| cudzy albo nieistniejący wykład | `404` |
| nagranie jeszcze niewysłane | `409` |
| nie udało się podpisać | `503` |

Lista wykładów nie podpisuje adresów. Podpis powstaje dopiero po wejściu w wykład.

## Frontend

Pliki: `web/src/features/lectures/pages/LecturePage.tsx`, `web/src/features/recording/components/RecordingPlayer.tsx`

- **Przewijanie:** przeglądarka prosi o fragment pliku nagłówkiem `Range`, a Cloud Storage go oddaje. Nie trzeba pobierać całości.
- **Długość nagrania:** WebM z przeglądarki nie ma jej w nagłówku. Odtwarzacz przeskakuje na koniec pliku, żeby przeglądarka ją ustaliła, i wraca na początek.
- **Wygasły adres:** przy błędzie odtwarzania frontend pobiera nowy adres. Jeśli nagranie grało, wraca do tego samego miejsca.
- **Klik w znacznik czasu** w transkrypcji przewija nagranie i je odtwarza ([transcript.md](transcript.md)).
- **Mini odtwarzacz** (pauza i czas) pojawia się w tabach „Transkrypcja” i „Podsumowanie” po włączeniu nagrania, więc można czytać i słuchać jednocześnie.

CORS bucketu nie jest tu potrzebny, bo `<audio>` bez `crossOrigin` nie podlega tej kontroli.
