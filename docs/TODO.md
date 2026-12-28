# TODO

Od logowania po podsumowanie wszystko działa na produkcji. Zostało:

## Funkcje
- [ ] **Przetwarzanie bez otwartej strony.** Gdy nikt nie otworzy wykładu ani listy nagrań, podsumowanie nie powstanie. Możliwe rozwiązanie: Cloud Scheduler wołający `refresh` ([012](decisions/012-przetwarzanie-sterowane-zadaniami.md)).

## Google Cloud
- [ ] **Osobne konto dla Cloud Build.** Teraz działa na domyślnym koncie Compute z `roles/editor`, które ma też dostęp do nagrań.
- [ ] **Sprzątanie bucketu.** Reguła cyklu życia dla `stt-output/`, którego nic nie usuwa, dopóki wykład istnieje.
- [ ] **Soft delete.** Usunięte nagranie zostaje w buckecie jeszcze 7 dni. Zdecydować, czy to wyłączyć.
- [ ] **Limit plików w `BatchRecognize`.** Google [zapowiada](https://docs.cloud.google.com/speech-to-text/docs/quotas) zmniejszenie z 5 do 1 pliku na żądanie. Wtedy zmienić `MAX_FILES_PER_OPERATION` w `transcription.service.ts`.
- [ ] **NestJS Observe** jest włączony z zastępczym kluczem. Podłączyć albo usunąć.

## Do przetestowania
- [ ] Prawdziwy wykład ponad 60 i ponad 90 minut: czas, tokeny, koszt.
- [ ] Transkrypcja pliku M4A (tak nagrywa Safari). Sam podział ffmpeg działa.

## Prezentacja
- [ ] Szacunek kosztów z kalkulatora Google Cloud.
- [ ] README w katalogu głównym repo: opis, diagram, uruchomienie.
- [ ] Nagranie demo na wypadek problemów z siecią.
