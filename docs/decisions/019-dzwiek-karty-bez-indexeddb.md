# 019. Nagrywanie dźwięku karty, kawałki tylko w pamięci

Status: przyjęta, 2026-12-21; częściowo zastąpiona przez [026](026-zrodlo-karta-albo-mikrofon.md) (drugie źródło: mikrofon). Częściowo zastępuje [016](016-nagranie-jednym-plikiem.md) (zapis kawałków w IndexedDB) i [018](018-upload-na-biezaco-resumable.md) (kawałki w IndexedDB i odzyskiwanie po awarii).

## Kontekst
Decyzje 016 i 018 zakładały nagrywanie z mikrofonu (`getUserMedia`) i trzymanie kawałków w IndexedDB do udanego `upload-complete`. Dzięki temu nagrywanie przetrwałoby przerwę w sieci i zamknięcie karty („Dokończ wysyłanie”).

Docelowe użycie to jednak wykłady online, oglądane w innej karcie przeglądarki. Użytkownik chce wybrać źródło w oknie udostępniania Chrome, a nie nagrywać mikrofon. Przy takim źródle przerwa w sieci zatrzymuje też sam wykład, więc w czasie przerwy prawie nic się nie nagrywa. Zapis na dysk daje więc niewiele, a odzyskiwanie po awarii to najbardziej złożona część flow.

## Decyzja
- Źródłem nagrania jest `navigator.mediaDevices.getDisplayMedia({ video: true, audio: … })` ~~(jedynym)~~; od decyzji 026 do wyboru także mikrofon. Użytkownik wybiera kartę, okno lub ekran i zaznacza „Udostępnij też dźwięk karty”. Obraz zatrzymujemy od razu, a `MediaRecorder` dostaje nowy `MediaStream` z samymi ścieżkami audio.
- Opcje audio: `echoCancellation`, `noiseSuppression` i `autoGainControl` wyłączone, bo to czysty sygnał z karty, a nie dźwięk z sali. Opcje Chrome: `systemAudio: 'include'`, `selfBrowserSurface: 'exclude'`, `suppressLocalAudioPlayback: false` (dźwięk karty dalej słychać w głośnikach).
- Brak ścieżki audio w wybranym źródle to błąd z podpowiedzią dla użytkownika. „Zatrzymaj udostępnianie” albo zamknięcie nagrywanej karty (zdarzenie `ended` na ścieżce) kończy nagrywanie, a to, co już się nagrało, zostaje.
- Kawałki z `MediaRecorder` (co 10 s) trzymamy **tylko w pamięci**. Nie ma `chunkStore.ts`, IndexedDB ani ekranu „Dokończ wysyłanie”.
- Format bez zmian (016): `audio/webm;codecs=opus`, a gdy przeglądarka go nie ma, `audio/mp4`. Upload bez zmian (018): paczki po 256 KiB do sesji resumable w trakcie nagrywania. Uploader ponawia wysyłkę po błędach sieci, dopóki karta jest otwarta.

## Konsekwencje
- Jeśli karta z Lectorą padnie, tracimy tylko niewysłaną końcówkę (najwyżej ok. 256 KiB, czyli ok. 45 s przy 48 kbit/s). Sesja uploadu zostaje wtedy niezamknięta, a wykład zostaje w statusie `created` bez pliku. Takie wykłady trzeba umieć usunąć albo oznaczyć jako porzucone.
- Jeśli przerwa w sieci skończy się zamknięciem karty, przepada wszystko, co nagrało się w czasie przerwy.
- 90 minut przy 48 kbit/s to ok. 32 MB w pamięci karty, więc mieści się bez problemu.
- Dźwięk karty działa w Chrome i Edge. Firefox i Safari pokazują okno wyboru, ale nie oddają dźwięku karty, więc użytkownik dostaje komunikat o braku dźwięku. Na macOS Chrome zwykle udostępnia dźwięk tylko z karty, nie z całego okna ani ekranu.
- WebM z `MediaRecorder` nie ma długości w nagłówku. Odtwarzacz na stronie obchodzi to przewinięciem na koniec i z powrotem (do potwierdzenia w Chrome). Pobrany lub wysłany plik dalej nie ma długości w nagłówku. **Do sprawdzenia w fazie 3:** czy przeszkadza to `BatchRecognize`.
- IndexedDB da się dołożyć później bez przepisywania recordera, przez callback `onChunk`.

## Odrzucone alternatywy
- Mikrofon (`getUserMedia`): nie nagrywa czysto wykładu online i zbiera dźwięk z pokoju.
- IndexedDB i „Dokończ wysyłanie” (016, 018): przy nagrywaniu karty mało daje, a sporo kosztuje w implementacji i testach.
