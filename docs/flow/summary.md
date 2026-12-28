# Flow: podsumowanie

Podsumowanie pisze **Gemini Helium** (`gemini-helium`) przez **Agent Platform API** (`aiplatform.googleapis.com`, dawniej Vertex AI). Powstaje samo, zaraz po transkrypcji.

Decyzje: [024](../decisions/024-podsumowanie-gemini-helium.md), [025](../decisions/025-gemini-lokalizacja-global.md)

## Przebieg

```
POST /lectures/:id/refresh   (transkrypcja właśnie gotowa)
  └─ status: summarizing
  └─ generateContent(instrukcja, tytuł + przedmiot + transkrypcja) ──> Gemini Helium (global)
                                                                   <── JSON
  └─ sprawdzenie JSON-a (zod) → zapis w Firestore → status: done
```

Dzieje się to w tym samym żądaniu, które zauważyło koniec transkrypcji. Trwa zwykle kilka sekund, a limit czasu żądania na Cloud Run to 300 s.

## Wywołanie modelu

`api/src/modules/summary/summary.service.ts`

```ts
const ai = new GoogleGenAI({ vertexai: true, project: 'lectora-517017', location: 'global' });

ai.models.generateContent({
  model: 'gemini-helium',
  contents: buildSummaryPrompt(title, subject, transcript),
  config: {
    systemInstruction: SUMMARY_SYSTEM_PROMPT,
    responseMimeType: 'application/json',
    responseJsonSchema: lectureSummaryJsonSchema,
    temperature: 0.2,
    maxOutputTokens: 16_384,
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  },
});
```

- **Dostęp:** konto `lectora-api@` z rolą `roles/aiplatform.user`. Klucza API nie ma.
- **Lokalizacja `global`:** Helium nie jest dostępny w regionach UE. Google sam wybiera centrum danych, więc tekst może być przetwarzany poza UE. Nagranie, transkrypcja i podsumowanie są **przechowywane** w UE.
- **Niska temperatura (0,2):** model ma trzymać się treści, a nie wymyślać.

## Co wchodzi do promptu

Tytuł nagrania, przedmiot (jeśli wpisany) i **cała transkrypcja** jako zwykły tekst, bez znaczników czasu. 90 minut wykładu to ok. 25 tys. tokenów, a model przyjmuje 1 mln, więc niczego nie dzielimy.

```
Tytuł nagrania: …
Przedmiot: …

Transkrypcja:
"""
…
"""
```

## Co jest w instrukcji

Pełna treść jest w `api/src/modules/summary/summary.prompt.ts`. Zasady:

- pisz po polsku i rzeczowo;
- transkrypcja ma błędy rozpoznawania mowy: popraw oczywiście przekręcone terminy, ale **niczego nie dopisuj spoza wykładu**;
- pojęcia tylko te, które prowadzący naprawdę omawia, wyjaśnione jego słowami;
- egzamin i zaliczenie tylko wtedy, gdy prowadzący podał je wprost, **z dosłownym cytatem**; w przeciwnym razie pusta lista, bez zgadywania;
- fragmenty niezrozumiałe pomiń.

## Kształt odpowiedzi

Model musi zwrócić JSON zgodny ze schematem. Ten sam schemat zod (`summary.schema.ts`) idzie do modelu i sprawdza jego odpowiedź.

```json
{
  "intro": "2–4 zdania: o czym jest wykład",
  "concepts": [{ "term": "pojęcie", "explanation": "wyjaśnienie z wykładu" }],
  "assessment": [{ "kind": "egzamin | zaliczenie | termin | inne", "text": "informacja", "quote": "dosłowny cytat" }]
}
```

Cytat jest po to, żeby student mógł sprawdzić datę egzaminu w słowach prowadzącego, a nie wierzyć modelowi na słowo.

## Gdzie jest zapisywane

W Firestore, w dokumencie wykładu: `lectures/{id}.summary`. Obok treści są nazwa modelu, liczba tokenów i czasy. Podsumowanie ma kilka KB, więc mieści się w dokumencie, inaczej niż transkrypcja.

## Jak jest wyświetlane

Tab „Podsumowanie” na `/lectures/:id` (`SummaryTab.tsx`) pobiera `GET /lectures/:id/summary` i pokazuje:

1. **O czym jest wykład**
2. **Najważniejsze pojęcia**
3. **Egzamin i zaliczenie**, tylko gdy coś o tym padło, z cytatem

Do tego wyszukiwarka i „Kopiuj jako Markdown”. Zanim podsumowanie powstanie, tab mówi, na co czeka.

## Błędy

| Sytuacja | Co się dzieje |
|---|---|
| Google przeciążony (`429`, `500`, `503`, `504`) albo brak połączenia | dwa ponowienia, po 2 s i 8 s, potem status `failed` i przycisk „Spróbuj ponownie” |
| pusta, ucięta albo niezgodna ze schematem odpowiedź | `failed` |
| cisza w nagraniu | Gemini nie jest wołany, od razu `done` |
| przerwane żądanie | po 5 minutach przejmuje je następny `refresh` |

„Spróbuj ponownie” (`POST /lectures/:id/retry`) powtarza samo podsumowanie. Transkrypcja zostaje.

`429` znaczy, że brakuje wolnej mocy we wspólnej puli Google dla tego modelu. W dniu wdrożenia zdarzało się to często.

## Zmierzone

| Wejście | Wynik |
|---|---|
| wykład 50 min | 9,8 s, 11 pojęć, wszystkie obecne w transkrypcji; o egzaminie nic nie padło, więc sekcja pusta |
| sztuczny wykład, 1 301 tokenów | 8,9 s, 6 pojęć, 4 informacje o zaliczeniu z dosłownymi cytatami |
| krótka rozmowa, 443 znaki | 3,5 s; model napisał, że to rozmowa, a nie wykład |
