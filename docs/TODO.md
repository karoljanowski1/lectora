# TODO

Od logowania po podsumowanie wszystko działa na produkcji. Zostało:

## Funkcje
- [ ] **Odświeżanie statusów na liście nagrań.** Dziś robi to tylko strona wykładu.
- [ ] **Przetwarzanie bez otwartej strony.** Gdy nikt nie wejdzie w wykład, podsumowanie nie powstanie. Możliwe rozwiązanie: Cloud Scheduler wołający `refresh` ([012](decisions/012-przetwarzanie-sterowane-zadaniami.md)).
- [ ] Pasek tabów na stronie wykładu lekko wystaje na bardzo wąskich ekranach.

## Google Cloud
- [ ] **Osobne konto dla Cloud Build.** Teraz działa na domyślnym koncie Compute z `roles/editor`, które ma też dostęp do nagrań.
- [ ] **Sprzątanie bucketu.** Reguła cyklu życia dla `stt-output/`, którego nic nie usuwa, dopóki wykład istnieje.
- [ ] **Soft delete.** Usunięte nagranie zostaje w buckecie jeszcze 7 dni. Zdecydować, czy to wyłączyć.
- [ ] **Poziomy logów.** Dodać pole `severity`, bo Cloud Logging pokazuje wszystkie wpisy jako zwykłe.
- [ ] **Alert e-mail**, gdy przetwarzanie wykładu kończy się statusem `failed`.
- [ ] **Limit plików w `BatchRecognize`.** Google [zapowiada](https://docs.cloud.google.com/speech-to-text/docs/quotas) zmniejszenie z 5 do 1 pliku na żądanie. Wtedy zmienić `MAX_FILES_PER_OPERATION` w `transcription.service.ts`.
- [ ] **Cache strony na Hostingu.** `no-cache` w `firebase.json` obejmuje tylko adres `/index.html`, a `/` i trasy aplikacji są w cache przez godzinę. Rozszerzyć regułę.
- [ ] **NestJS Observe** jest włączony z zastępczym kluczem. Podłączyć albo usunąć.

## Do przetestowania
- [ ] Prawdziwy wykład ponad 60 i ponad 90 minut: czas, tokeny, koszt.
- [ ] Transkrypcja pliku M4A (tak nagrywa Safari). Sam podział ffmpeg działa.

## Prezentacja
- [ ] Szacunek kosztów z kalkulatora Google Cloud.
- [ ] README w katalogu głównym repo: opis, diagram, uruchomienie.
- [ ] Nagranie demo na wypadek problemów z siecią.
