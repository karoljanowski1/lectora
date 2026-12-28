# 012. Przetwarzanie sterowane żądaniami, bez Eventarc i Pub/Sub

Status: przyjęta, 2026-12-16

## Kontekst
`BatchRecognize` dla 90 minut audio to długotrwała operacja (LRO), która trwa kilka minut. Na Cloud Run CPU jest domyślnie przydzielane tylko w trakcie obsługi żądania, więc praca „w tle” po wysłaniu odpowiedzi może się zatrzymać. Eventarc i Pub/Sub nie są włączone w projekcie.

## Decyzja
Przetwarzanie posuwa się do przodu tylko w ramach żądań HTTP:
1. `POST /lectures/:id/upload-complete` uruchamia `BatchRecognize` i zapisuje nazwę operacji w Firestore (`status = transcribing`). Nie czeka na wynik, tylko na start operacji.
2. Frontend co ~10 s woła `POST /lectures/:id/refresh`. Nest sprawdza stan operacji:
   - operacja trwa, więc nic się nie zmienia,
   - operacja zakończona sukcesem, więc Nest zapisuje transkrypcję, przechodzi do `summarizing` i w tym samym żądaniu wywołuje Gemini, a potem ustawia `done`,
   - błąd, więc `failed` z opisem.
3. Przejścia między statusami są robione transakcją Firestore, więc dwa równoległe `refresh` nie uruchomią podsumowania dwa razy.

## Konsekwencje
- Prosto, bez dodatkowych usług i bez publicznych endpointów dla zdarzeń.
- Jeśli użytkownik zamknie kartę, przetwarzanie stoi do jego powrotu. Operacja STT i tak kończy się po stronie Google, a wynik czeka w buckecie. Dla projektu zaliczeniowego to akceptowalne.
- Żądanie `refresh`, które robi podsumowanie, trwa do ~1 min. Timeout Cloud Run ustawiamy na 300 s.
- Ścieżka rozwoju: Cloud Scheduler wołający `refresh` dla wiszących wykładów albo Eventarc na zapis wyniku STT do bucketu. Wymaga włączenia nowych API i osobnej decyzji.

## Odrzucone alternatywy
- Eventarc na zapis pliku w GCS: wymaga `eventarc` i `pubsub`, dodatkowego konta usługi i weryfikacji tokenów OIDC w Nest.
- Czekanie na wynik w jednym żądaniu: wiele minut otwartego połączenia, a każdy błąd sieci zaczyna wszystko od nowa.
- CPU zawsze przydzielone i praca w tle: płacimy za bezczynność, a restart instancji gubi pracę.
