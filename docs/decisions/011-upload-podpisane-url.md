# 011. Upload nagrań przez podpisane URL V4, bez kluczy

Status: zastąpiona przez [018](018-upload-na-biezaco-resumable.md), 2026-12-16

## Kontekst
Nagranie 90-minutowego wykładu to kilkadziesiąt MB. Przesyłanie go przez Nest obciążałoby Cloud Run (limit rozmiaru żądania 32 MiB). Plik musi trafić prosto do Cloud Storage.

## Decyzja
- Nest generuje podpisany URL V4 metodą `PUT` dla konkretnej ścieżki `recordings/{uid}/{lectureId}/audio`, z ustalonym `Content-Type` i ważnością 15 minut.
- Podpis powstaje przez IAM Credentials `signBlob` na koncie `lectora-api`, bez klucza JSON. Wymaga to roli `roles/iam.serviceAccountTokenCreator` nadanej kontu na nim samym.
- Przeglądarka wysyła plik bezpośrednio do GCS, a potem woła `POST /lectures/:id/upload-complete`.
- Bucket ma ustawiony CORS dla domen frontendu: metoda `PUT`, nagłówek `Content-Type`.

## Konsekwencje
- Klient nie potrzebuje Firebase Storage SDK. Bucket nie ma publicznego dostępu (decyzje 014, 017).
- Nest po `upload-complete` sprawdza, czy obiekt istnieje, i odczytuje jego rozmiar. Odrzuca pliki powyżej limitu (`MAX_UPLOAD_BYTES`, domyślnie 500 MB) i usuwa je.
- Lokalnie (bez metadanych Cloud Run) podpisywanie działa po zalogowaniu `gcloud auth application-default login --impersonate-service-account=lectora-api@…`.

## Odrzucone alternatywy
- Firebase Storage SDK z regułami: działa, ale rozprasza logikę dostępu między reguły i backend.
- Upload przez Nest: limit 32 MiB na Cloud Run i niepotrzebny ruch przez backend.
