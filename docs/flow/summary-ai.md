# Flow: podsumowanie AI (summary-ai)

Decyzje: [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [013](../decisions/013-vertex-ai-gemini.md), [024](../decisions/024-podsumowanie-gemini-helium.md), [025](../decisions/025-gemini-lokalizacja-global.md)

Zaczyna się, gdy `refresh` zapisze transkrypcję (koniec [record.md](record.md)), a kończy statusem `done`.

## Przebieg

```
POST /lectures/:id/refresh
  └─ LectureProcessingService.advance()
       ├─ status transcribing + STT gotowe
       │    → zapis transcripts/{uid}/{id}.txt
       │    → transakcja: status summarizing, summary.startedAt = now   (pusta transkrypcja: od razu done)
       │    → runSummary() w tym samym żądaniu (tekst jest już w pamięci)
       └─ status summarizing
            ├─ summary.startedAt < 5 min temu → inne żądanie liczy podsumowanie, zwróć stan
            └─ starsze (żądanie przerwane) → transakcja przejmuje: nowe summary.startedAt, runSummary()

runSummary()
  SummaryService.summarize(title, subject, transcript)
    └─ Agent Platform API, gemini-helium w global, JSON wg responseJsonSchema, walidacja zod
  transakcja (tylko gdy nadal summarizing z tym samym startedAt):
    status done, summary.content, summary.model, summary.finishedAt, tokeny
  błąd → failed, error.stage: summary
```

Podsumowanie liczy się synchronicznie w żądaniu `refresh`, które zauważyło koniec transkrypcji. Trwa kilka sekund, a timeout Cloud Run to 300 s. Frontend w tym czasie dalej odpytuje `refresh` co 10 s, a tab „Podsumowanie” pokazuje „Tworzę podsumowanie”.

## Wywołanie Gemini
`api/src/modules/summary/summary.service.ts`

```ts
const ai = new GoogleGenAI({ vertexai: true, project: GCP_PROJECT_ID, location: GEMINI_LOCATION }); // global

const response = await ai.models.generateContent({
  model: GEMINI_MODEL, // gemini-helium
  contents: buildSummaryPrompt(title, subject, transcript),
  config: {
    systemInstruction: SUMMARY_SYSTEM_PROMPT,
    responseMimeType: 'application/json',
    responseJsonSchema: lectureSummaryJsonSchema, // z.toJSONSchema(lectureSummarySchema)
    temperature: 0.2,
    maxOutputTokens: 16_384,
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
  },
});
const summary = lectureSummarySchema.parse(JSON.parse(response.text));
```

## Prompt
`api/src/modules/summary/summary.prompt.ts`

Instrukcja systemowa (skrót):
- notatka po polsku, rzeczowo;
- transkrypcja z rozpoznawania mowy ma błędy: poprawiać oczywiście przekręcone terminy, nic nie dopisywać spoza wykładu;
- pojęcia tylko te, które prowadzący omawia;
- egzamin i zaliczenie **wyłącznie**, gdy prowadzący je podał, bez zgadywania; inaczej pusta lista; do każdej informacji dosłowny cytat.

Wiadomość: tytuł nagrania, przedmiot (gdy wpisany) i transkrypcja w `"""`.

## Schemat odpowiedzi
`api/src/modules/summary/summary.schema.ts`, jeden obiekt zod dla modelu i dla walidacji:

```json
{
  "intro": "2–4 zdania: o czym jest wykład",
  "concepts": [{ "term": "pojęcie", "explanation": "wyjaśnienie z wykładu, 1–3 zdania" }],
  "assessment": [{ "kind": "egzamin | zaliczenie | termin | inne", "text": "informacja z datą, jeśli padła", "quote": "dosłowny fragment transkrypcji" }]
}
```

## Zapis w Firestore
`lectures/{id}.summary`:

```ts
summary: {
  startedAt: Timestamp;
  finishedAt?: Timestamp;
  model?: string;               // modelVersion z odpowiedzi, np. gemini-helium
  content?: LectureSummary;     // intro, concepts, assessment
  inputTokens?: number | null;  // usageMetadata.promptTokenCount
  outputTokens?: number | null; // usageMetadata.candidatesTokenCount
}
```

Podsumowanie ma kilka KB, więc zostaje w dokumencie. Lista wykładów zwraca tylko stan (`startedAt`, `finishedAt`, `model`), a treść daje `GET /lectures/:id/summary` (`409`, gdy jeszcze nie ma).

## Błędy

| Sytuacja | Zachowanie |
|---|---|
| `429`, `500`, `503`, `504` | 2 ponowienia w tym samym żądaniu (po 2 s i 8 s), potem `failed`: „Gemini chwilowo niedostępne (HTTP 429), spróbuj ponownie” |
| pusta odpowiedź (np. `finishReason: SAFETY`) albo JSON niezgodny ze schematem | `failed` z opisem |
| pusta transkrypcja (cisza, sam ton) | bez wołania Gemini, od razu `done`; UI: „W nagraniu nie rozpoznano mowy” |
| `403 PERMISSION_DENIED` | brak `roles/aiplatform.user` albo propagacja IAM (1–2 min po nadaniu) |
| `404` modelu | model nie istnieje w tej lokalizacji (decyzja 024) |

`POST /lectures/:id/retry` ponawia etap, który się nie udał:
- `failed` z `stage: summary` → samo podsumowanie, transkrypcja zostaje;
- `done` bez podsumowania (wykłady sprzed fazy 4) → „Utwórz podsumowanie” w UI;
- `summarizing` starsze niż 5 min → przejęcie.

Podsumowanie liczy się w odpowiedzi na `retry`, więc przycisk czeka kilka sekund i od razu pokazuje wynik.

## Frontend
`web/src/features/lectures/components/SummaryTab.tsx`, tab „Podsumowanie” na `/lectures/:id`:
- sekcje „O czym jest wykład”, „Najważniejsze pojęcia” i „Egzamin i zaliczenie” (tylko gdy lista niepusta; przy każdej pozycji etykieta i cytat);
- wyszukiwarka `SearchableText` (ta sama co w transkrypcji, tu z blokami: nagłówki, pojęcia, cytaty);
- „Kopiuj jako Markdown”;
- stany: czeka na transkrypcję, „Tworzę podsumowanie”, błąd z „Spróbuj ponownie”, brak mowy, „Utwórz podsumowanie”.

## Długie wykłady
Helium ma kontekst 1M tokenów, a 90 minut wykładu to ok. 25 tys. tokenów, więc cała transkrypcja idzie w jednym zapytaniu. Do sprawdzenia na prawdziwym 90-minutowym nagraniu: czas, tokeny, koszt.
