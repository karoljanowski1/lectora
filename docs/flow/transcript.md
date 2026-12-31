# Flow: transkrypcja

Transkrypcję robi **Google Speech-to-Text v2**, model **`chirp_3`**, w lokalizacji `eu`. Startuje sama po zakończeniu nagrania. Wynikiem jest tekst podzielony na akapity, a każdy akapit ma znacznik czasu.

Decyzje: [005](../decisions/005-speech-to-text-eu.md), [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [023](../decisions/023-transkrypcja-chirp3-status-done.md), [027](../decisions/027-akapity-i-znaczniki-czasu.md), [028](../decisions/028-podzial-nagrania-ffmpeg.md)

## Przebieg

```
POST /lectures/:id/upload-complete
  └─ nagranie ponad 19 min? ffmpeg dzieli je na części
  └─ BatchRecognize(gs://…) ─────────────> Speech-to-Text (eu)
     status: transcribing                    czyta audio z bucketu
                                             zapisuje wynik JSON do bucketu
POST /lectures/:id/refresh   (frontend co 10 s)
  └─ operacja skończona?
     ├─ nie → bez zmian
     └─ tak → JSON → akapity → zapis w buckecie → status: summarizing → podsumowanie → done
```

## Trzy sposoby rozpoznawania i nasz wybór

Speech-to-Text ma trzy metody:

| Metoda | Jak działa | Limit | Źródło audio |
|---|---|---|---|
| `StreamingRecognize` (strumieniowe) | tekst powstaje na żywo, w trakcie mówienia | 5 minut na strumień, 25 KB na żądanie | tylko dane w żądaniu |
| `Recognize` (synchroniczne) | wysyłamy plik i czekamy na odpowiedź | 1 minuta albo 10 MB | dane w żądaniu albo `gs://` |
| **`BatchRecognize` (wsadowe)** | zlecamy zadanie i odbieramy wynik później | dla `chirp_3` od 1 minuty do 1 godziny, z czasami słów do 20 minut | tylko `gs://` |

Źródło: [limity](https://docs.cloud.google.com/speech-to-text/docs/quotas), [`chirp_3`](https://docs.cloud.google.com/speech-to-text/docs/models/chirp-3).

**Wybraliśmy `BatchRecognize`, bo:**
- wykład trwa 45–90 minut, a pozostałe metody kończą się na 1 i 5 minutach;
- nagranie i tak jest już w Cloud Storage, więc Speech czyta je prosto stamtąd;
- zadanie działa po stronie Google. Backend zapisuje tylko jego nazwę i później pyta o wynik, więc Cloud Run nie musi na nic czekać;
- `chirp_3` daje w nim czasy słów, a w trybie strumieniowym nie.

Ceną jest brak tekstu na żywo: wynik przychodzi po nagraniu, zwykle po 1–3 minutach.

## Co wysyłamy

`api/src/modules/transcription/transcription.service.ts`

```ts
speech.batchRecognize({
  recognizer: 'projects/lectora-517017/locations/eu/recognizers/_',
  config: {
    autoDecodingConfig: {},              // Speech sam rozpoznaje format (WebM/Opus)
    languageCodes: ['pl-PL'],
    model: 'chirp_3',
    features: {
      enableAutomaticPunctuation: true,
      enableWordTimeOffsets: true,       // znaczniki czasu
    },
  },
  files: [{ uri: 'gs://lectora-517017-recordings/recordings/{uid}/{id}/audio' }],
  recognitionOutputConfig: { gcsOutputConfig: { uri: 'gs://…/stt-output/{uid}/{id}/' } },
})
```

- `_` to domyślny recognizer: całą konfigurację podajemy w żądaniu, więc nic nie trzeba tworzyć w konsoli.
- Klient łączy się z `eu-speech.googleapis.com`. Endpoint globalny nie obsługuje lokalizacji `eu` ani `chirp_3`.
- Speech czyta plik i zapisuje wynik z uprawnieniami `lectora-api@`, więc osobna rola dla agenta Speech nie jest potrzebna.

**Dlaczego `chirp_3`:** w teście modeli w `eu` dla `pl-PL` tylko on działał. `chirp_2` nie istnieje w tej lokalizacji, a `long` odrzucił naszą konfigurację.

## Znaczniki czasu

Włącza je jedna opcja: **`features.enableWordTimeOffsets: true`**. Przy każdym słowie Speech zwraca wtedy początek i koniec, np. `"startOffset": "1.120s"`.

Bez tego `chirp_3` oddaje cały wykład jako jeden ciągły tekst (50 minut to prawie 58 tys. znaków bez akapitu). Z czasów słów sami budujemy akapity (`transcript-segments.ts`). Nowy akapit zaczyna się:
- po ciszy co najmniej 1,5 s, jeśli akapit ma już co najmniej 30 słów;
- na końcu zdania, gdy akapit trwa co najmniej 60 s albo ma co najmniej 150 słów;
- najpóźniej po 300 słowach.

## Dlaczego dzielimy długie nagrania

Z włączonymi czasami słów `chirp_3` przyjmuje pliki **najwyżej 20-minutowe**. Dłuższy odrzuca: `Only audio files up to 20 minutes long are supported`. Wykład jest dłuższy, więc przed wysłaniem dzielimy go w kontenerze Cloud Run programem **ffmpeg** (`audio-splitter.service.ts`):

1. Backend pobiera nagranie z bucketu na chwilę do katalogu tymczasowego i mierzy jego długość.
2. Nagranie do 19 minut idzie do Speech w całości. Dłuższe dzielimy na części po **18 minut plus 10 sekund zakładki**. Zapas chroni przed przekroczeniem limitu, a zakładka przed ucięciem słowa na granicy.
3. Cięcie jest bez ponownego kodowania (`-c copy`), więc trwa ułamek sekundy i nie psuje jakości.
4. Części trafiają do `stt-input/` w buckecie. Jedno żądanie przyjmuje najwyżej **5 plików**, więc powyżej ok. 90 minut powstaje kilka operacji.
5. Wyniki sklejamy: czas słowa = początek części + jego `startOffset`. Granica wypada w połowie zakładki, więc słowa się nie powtarzają. Potem części usuwamy.

**Największe nagranie:** 120 MiB, czyli przy 48 kbit/s ok. 5 h 50 min. To nasz limit, nie Google: pliki tymczasowe na Cloud Run zajmują pamięć kontenera (512 MiB), a leżą w niej naraz nagranie i jego części.

Gdy podział się nie uda, nagranie idzie do Speech w całości, bez znaczników czasu. Działa to tylko do **1 godziny**, bo taki jest limit `chirp_3` na plik. Dłuższe kończy się statusem `failed` i można je ponowić.

## Podział na osoby (diaryzacja)

**`chirp_3` nie obsługuje diaryzacji dla języka polskiego (`pl-PL`).** Żądanie z `diarizationConfig` kończy się błędem `INVALID_ARGUMENT: Config contains unsupported fields`, sprawdzone w `eu` i `us`. W [tabeli języków](https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages) Polski nie ma tej funkcji, mają ją m.in. angielski, niemiecki i francuski.

W teście zadziałało obejście z automatycznym wykrywaniem języka (`languageCodes: ['auto']`): 9 z 9 wypowiedzi w sztucznym dialogu trzech osób przypisane poprawnie. Google nie wspiera tego oficjalnie dla polskiego, więc aplikacja z tego nie korzysta.

## Gdzie jest tekst

| Co | Gdzie |
|---|---|
| Surowy wynik Speech | `stt-output/{uid}/{id}/….json`, kasowany po 30 dniach |
| Tekst | `transcripts/{uid}/{id}.txt` |
| Akapity z czasem | `transcripts/{uid}/{id}.segments.json`: `[{ "start": 125.0, "end": 176.9, "text": "…" }]` |
| Nazwa operacji, ścieżki, liczba znaków | Firestore, `lectures/{id}.transcription` |
| Status wykładu | Firestore, `lectures/{id}.status` |

Tekst jest w Cloud Storage, a nie w Firestore, bo dokument Firestore ma limit 1 MiB, a lista wykładów wczytywałaby go niepotrzebnie.

## Jak trafia na stronę

1. Strona wykładu, dashboard i lista nagrań (hook `useLecturePolling`) co 10 s wołają `POST /lectures/:id/refresh`, dopóki status to `transcribing` albo `summarizing`. Po błędzie sieci pytają rzadziej (najwyżej co minutę).
2. Po zakończeniu tab „Transkrypcja” pobiera `GET /lectures/:id/transcript` → `{ text, segments }`. Backend sprawdza właściciela i czyta oba pliki z bucketu.
3. Każdy akapit ma znacznik czasu `m:ss`, a po godzinie `h:mm:ss`. Klik przewija nagranie, a odtwarzany akapit jest podświetlony.
4. Wyszukiwarka nie zwraca uwagi na wielkość liter i polskie znaki, a przy trafieniu pokazuje jego czas.

**Przetwarzanie posuwa się tylko wtedy, gdy ktoś ma otwartą stronę wykładu albo listę nagrań.** Zadanie w Google i tak się skończy, a wynik poczeka w buckecie do następnego wejścia, najwyżej 30 dni (potem kasuje go reguła cyklu życia).

## Błędy i ponawianie

- `POST /lectures/:id/retry` uruchamia transkrypcję ponownie po błędzie albo gdy wisi ponad godzinę.
- Start jest rezerwowany transakcją Firestore, więc dwa równoległe żądania uruchomią jedną operację.
- Pusty wynik (cisza): status `done` bez podsumowania.

## Zmierzone

| Nagranie | Wynik |
|---|---|
| 50 min, produkcja, z czasami słów | 3 części w jednej operacji, 2 min 57 s, 58 060 znaków, 56 akapitów |
| to samo w całości, bez czasów słów | 2 min 49 s, 57 894 znaki, brak akapitów |
| 6 min, z czasami słów | 54 s, 7 akapitów |
| 7 plików po 30 s | 2 operacje, 22 s |

Terminy są rozpoznawane dobrze, gorzej wychodzą nazwiska (np. „Szer, Idvir” zamiast Shenhar, Dvir). Czas oczekiwania bywa różny: jeden z pierwszych testów czekał 6 minut na 31 sekund audio.
