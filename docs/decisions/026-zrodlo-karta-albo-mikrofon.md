# 026. Źródło nagrania: karta/okno albo mikrofon

Status: przyjęta, 2026-12-21. Częściowo zastępuje [019](019-dzwiek-karty-bez-indexeddb.md) (jedynym źródłem był `getDisplayMedia`).

## Kontekst
- Decyzja 019 ograniczyła nagrywanie do dźwięku karty, okna lub ekranu, bo docelowe były wykłady online.
- Użytkownik chce też nagrywać wykład na sali: tryb „albo okno, albo mikrofon”.
- Telefony nie mają `getDisplayMedia`, więc bez mikrofonu nie nagrałyby nic.

## Decyzja
- Na stronie nagrywania przełącznik **Karta lub okno / Mikrofon** (wybór przed startem, zablokowany w trakcie). Domyślnie karta lub okno; gdy przeglądarka nie ma `getDisplayMedia` (telefon), domyślnie i jedynie mikrofon.
- Mikrofon: `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })`. Przetwarzanie przeglądarki **włączone**, odwrotnie niż przy karcie: na sali prowadzący stoi daleko, w tle są szumy, a Speech-to-Text lepiej radzi sobie z wyrównaną głośnością.
- Karta lub okno: bez zmian względem 019.
- Wszystko dalej wspólne: ten sam `MediaRecorder` (WebM/Opus 48 kbit/s, kawałki co 10 s w pamięci), ten sam upload do sesji resumable, transkrypcja i podsumowanie.
- Komunikaty błędów mikrofonu: brak zgody (`NotAllowedError`), brak urządzenia (`NotFoundError`), mikrofon zajęty (`NotReadableError`). Odłączenie mikrofonu w trakcie kończy nagranie jak „Zatrzymaj udostępnianie” (zdarzenie `ended` na ścieżce).
- Nagrywanie jest możliwe, gdy działa choć jedno źródło (`getAvailableSources()`).

## Konsekwencje
- Przeglądarka pyta o zgodę na mikrofon przy pierwszym nagraniu; zgoda jest pamiętana dla domeny (`lectora-517017.web.app`, `localhost`).
- Nagrywanie z mikrofonu działa także na telefonie, ale wymaga otwartej karty i niewygaszonego ekranu (wake lock jak dotąd).
- Usługi Google bez zmian: jakość transkrypcji z sali zależy od odległości od prowadzącego; `chirp_3` dostaje ten sam format.
