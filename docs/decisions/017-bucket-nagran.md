# 017. Osobny bucket GCS `lectora-517017-recordings`

Status: przyjęta, 2026-12-16

## Kontekst
W projekcie jest tylko bucket `run-sources-lectora-517017-europe-west4`, którego Cloud Run używa na źródła przy `gcloud run deploy --source`. Domyślnego bucketu Firebase Storage nie ma. Upload idzie przez adresy wydawane przez backend (decyzja 018), więc reguły Firebase Storage nie są potrzebne.

## Decyzja
- Tworzymy zwykły bucket `gs://lectora-517017-recordings` w `europe-west4` (decyzja 008).
- Bucket ma jednolity dostęp na poziomie bucketu (uniform bucket-level access) i wymuszoną blokadę dostępu publicznego (public access prevention).
- Nie podpinamy go pod Firebase Storage i nie mamy pliku `storage.rules`. Dostęp kontroluje wyłącznie IAM: `lectora-api` ma `roles/storage.objectAdmin` tylko na tym buckecie.
- W buckecie są prefiksy `recordings/`, `stt-input/`, `stt-output/` i `transcripts/` (szczegóły w [google-cloud.md](../architecture/google-cloud.md#cloud-storage)).

## Konsekwencje
- `firebase.json` nie ma sekcji `storage`, a `make deploy-rules` wdraża tylko reguły Firestore.
- Nie mieszamy danych użytkowników z artefaktami wdrożeń.
- CORS dla uploadu ustawiamy na tym buckecie (`infra/storage-cors.json`).

## Odrzucone alternatywy
- Domyślny bucket Firebase Storage: wymaga reguł, a klient i tak z niego nie korzysta.
- Bucket `run-sources-…`: przeznaczony na źródła Cloud Run, nie na dane.
