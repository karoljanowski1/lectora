# Flow: nagrywanie w przeglądarce

Nagranie powstaje w całości w przeglądarce, przez `MediaRecorder`. Backend nie bierze w tym udziału. Kawałki dźwięku są od razu wysyłane do Cloud Storage, co opisuje [upload.md](upload.md).

Decyzje: [016](../decisions/016-nagranie-jednym-plikiem.md), [019](../decisions/019-dzwiek-karty-bez-indexeddb.md), [026](../decisions/026-zrodlo-karta-albo-mikrofon.md)

Pliki w `web/src/features/recording/`: `recorder.ts` (nagrywanie, bez Reacta), `useRecorder.ts` (stan), `pages/RecordPage.tsx` (strona `/record`).

## Źródło dźwięku

| | Karta lub okno | Mikrofon |
|---|---|---|
| Do czego | wykład online | wykład na sali |
| API przeglądarki | `getDisplayMedia` | `getUserMedia` |
| Redukcja echa i szumu, wyrównanie głośności | wyłączone, bo sygnał jest czysty | włączone, bo prowadzący stoi daleko |
| Gdzie działa | Chrome i Edge na komputerze | wszędzie, także na telefonie |

Domyślnie wybrana jest karta. Gdy przeglądarka nie ma `getDisplayMedia` (telefon), zostaje mikrofon.

Przy nagrywaniu karty Chrome wymaga zgody na obraz, więc prosimy o `video: true`, ale ścieżkę obrazu od razu zatrzymujemy. Nagrywamy sam dźwięk. Jeśli użytkownik nie zaznaczy „Udostępnij też dźwięk karty”, dostaje podpowiedź, co zrobić.

## Przebieg

```
Start → wybór źródła → MediaRecorder.start(10 s)
                          │ co 10 s kawałek (dataavailable)
                          ├──> tablica w pamięci karty   (odsłuch i „Pobierz”)
                          └──> uploader                  (upload.md)
Stop  → ostatni kawałek → plik Blob → odtwarzacz na stronie
```

1. Sprawdzenie, czy przeglądarka potrafi nagrywać: HTTPS albo `localhost`, choć jedno źródło, `MediaRecorder` i obsługiwany format.
2. `MediaRecorder` koduje dźwięk do **WebM/Opus, 48 kbit/s**. Safari nie zna WebM, więc nagrywa MP4. 90 minut to ok. 32 MB.
3. Co **10 sekund** przychodzi kolejny kawałek. Kawałki są fragmentami jednego strumienia: nagłówek pliku ma tylko pierwszy, więc osobno nie da się ich odtworzyć, ale sklejone po kolei dają poprawny plik.
4. Po „Zakończ” przychodzi ostatni kawałek, a całość da się odsłuchać i pobrać.

Stany nagrywania: `idle → starting → recording → stopping → stopped`.

## Co się dzieje w trakcie

- **Poziom dźwięku:** `AnalyserNode` z Web Audio mierzy głośność co 80 ms i rysuje 32 słupki.
- **Ekran nie gaśnie:** `navigator.wakeLock`.
- **Ostrzeżenie przed zamknięciem karty:** `beforeunload`, dopóki trwa nagrywanie albo wysyłka i otwarta jest strona nagrywania.
- **Zatrzymanie udostępniania** albo odłączenie mikrofonu kończy nagranie, a to, co już się nagrało, zostaje i jest wysyłane.
- **Przejście na inną stronę aplikacji** kończy nagrywanie, ale wysyłka trwa dalej w tle, już bez ostrzeżenia przed zamknięciem karty.

## Ograniczenia

- Kawałki są tylko w pamięci karty. Gdy karta padnie, przepada niewysłana końcówka i plik zostaje niedokończony.
- Firefox i Safari nie oddają dźwięku karty. Na macOS Chrome udostępnia zwykle dźwięk karty, a nie całego okna czy ekranu.
- WebM z `MediaRecorder` nie ma w nagłówku długości, więc odtwarzacz musi ją ustalić sam ([listen.md](listen.md)).
- Pauzy nie ma.
