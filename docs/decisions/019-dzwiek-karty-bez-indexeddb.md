# 019. Nagrywanie dźwięku karty, kawałki tylko w pamięci

Status: przyjęta, 2026-12-21. Drugie źródło, mikrofon, dodaje [026](026-zrodlo-karta-albo-mikrofon.md).

## Kontekst
Wykłady online ogląda się w innej karcie przeglądarki. Mikrofon zbierałby wtedy dźwięk z głośników i z pokoju, a przeglądarka potrafi oddać czysty dźwięk karty.

Trzeba też było zdecydować, czy zapisywać kawałki nagrania na dysku (IndexedDB), żeby przetrwały zamknięcie karty.

## Decyzja
- Źródłem jest `navigator.mediaDevices.getDisplayMedia({ video: true, audio: … })`. Użytkownik wybiera kartę, okno lub ekran i zaznacza „Udostępnij też dźwięk karty”. Obraz zatrzymujemy od razu, a `MediaRecorder` dostaje same ścieżki audio.
- Opcje audio: `echoCancellation`, `noiseSuppression` i `autoGainControl` wyłączone, bo to czysty sygnał. Opcje Chrome: `systemAudio: 'include'`, `selfBrowserSurface: 'exclude'`, `suppressLocalAudioPlayback: false` (dźwięk karty dalej słychać w głośnikach).
- Brak ścieżki audio to błąd z podpowiedzią dla użytkownika. „Zatrzymaj udostępnianie” albo zamknięcie nagrywanej karty kończy nagrywanie, a to, co już się nagrało, zostaje.
- Kawałki z `MediaRecorder` trzymamy **tylko w pamięci karty**, bez IndexedDB.

## Konsekwencje
- Jeśli karta z Lectorą padnie, tracimy niewysłaną końcówkę (zwykle do ok. 45 s), a sesja uploadu zostaje niezamknięta. Taki wykład ma status `created`, nie ma pliku i można go usunąć.
- 90 minut przy 48 kbit/s to ok. 32 MB w pamięci, więc mieści się bez problemu.
- Dźwięk karty działa w Chrome i Edge. Firefox i Safari pokazują okno wyboru, ale dźwięku nie oddają. Na macOS Chrome zwykle udostępnia dźwięk tylko z karty, nie z całego okna ani ekranu.
- WebM z `MediaRecorder` nie ma długości w nagłówku. Odtwarzacz obchodzi to przewinięciem na koniec i z powrotem, a Speech-to-Text to nie przeszkadza.

## Odrzucone alternatywy
- IndexedDB i odzyskiwanie nagrania po zamknięciu karty: nagranie i tak jest na bieżąco w chmurze, więc zysk to najwyżej ostatnie sekundy, a to najbardziej złożona część flow.
