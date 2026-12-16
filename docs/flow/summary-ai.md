# Flow: podsumowanie AI (summary-ai)

Decyzje: [012](../decisions/012-przetwarzanie-sterowane-zadaniami.md), [013](../decisions/013-vertex-ai-gemini.md)

Zaczyna się w momencie, gdy `refresh` przestawi wykład na `summarizing` (koniec [record.md](record.md)), i kończy statusem `done`.

## Przebieg

```
POST /lectures/:id/refresh
  └─ ProcessingService.advance()
       ├─ status transcribing + STT gotowe → zapis transkrypcji → transakcja: summarizing
       └─ status summarizing
            ├─ summary.startedAt < 5 min temu → inny refresh właśnie to robi, zwróć stan
            └─ starsze (porzucone) → transakcja przejmuje: summary.startedAt = now
       SummaryService.generate(transcript, title)
         └─ Vertex AI Gemini (europe-west4), JSON wg responseSchema
       transakcja: status done, summary = {...}, summary.model, summary.finishedAt
```

Podsumowanie wykonuje to samo żądanie `refresh`, które wykryło koniec transkrypcji. Trwa to do ~1 min, a timeout Cloud Run wynosi 300 s. Frontend w tym czasie pokazuje „Tworzę podsumowanie…”.

## Wywołanie Gemini
`api/src/summary/summary.service.ts`

```ts
const ai = new GoogleGenAI({ vertexai: true, project: env.GCP_PROJECT_ID, location: env.VERTEX_LOCATION }); // europe-west4

const res = await ai.models.generateContent({
  model: env.VERTEX_MODEL,
  contents: [{ role: 'user', parts: [{ text: buildPrompt(title, transcript) }] }],
  config: {
    systemInstruction: SYSTEM_PROMPT,
    responseMimeType: 'application/json',
    responseSchema: SUMMARY_SCHEMA,
    temperature: 0.3,
    maxOutputTokens: 4096,
  },
});
const summary = parseAndValidate(res.text); // zod
```

## Prompt
`api/src/summary/summary.prompt.ts`

System (skrót):
> Jesteś asystentem studenta. Na podstawie transkrypcji wykładu przygotuj notatki po polsku. Transkrypcja pochodzi z rozpoznawania mowy i może zawierać błędy. Poprawiaj oczywiste przekłamania terminów, ale nie dodawaj informacji, których nie ma w wykładzie. Jeśli fragment jest niezrozumiały, pomiń go.

Użytkownik:
```
Tytuł wykładu: {title}

Transkrypcja:
"""
{transcript}
"""
```

## Schemat odpowiedzi (`SUMMARY_SCHEMA`)

```json
{
  "tldr": "2–3 zdania: o czym był wykład",
  "summary": "podsumowanie w 3–6 akapitach (markdown dozwolony)",
  "keyPoints": ["najważniejsze tezy, 5–10 punktów"],
  "terms": [{ "term": "pojęcie", "definition": "definicja z wykładu" }],
  "questions": [{ "question": "pytanie powtórkowe", "answer": "krótka odpowiedź" }]
}
```

Wszystkie pola są wymagane. Ten sam kształt jest zapisany w schemacie zod, a odpowiedź niezgodna ze schematem oznacza błąd.

## Zapis w Firestore
`lectures/{id}.summary`:

```ts
summary: {
  tldr: string;
  summary: string;
  keyPoints: string[];
  terms: { term: string; definition: string }[];
  questions: { question: string; answer: string }[];
  model: string;            // np. wartość VERTEX_MODEL
  startedAt: Timestamp;
  finishedAt: Timestamp;
  inputTokens?: number;     // z usageMetadata, do pokazania kosztów
  outputTokens?: number;
}
```

Podsumowanie ma kilka KB, więc zostaje w dokumencie. Transkrypcja jest w GCS.

## Błędy

| Sytuacja | Zachowanie |
|---|---|
| `429 RESOURCE_EXHAUSTED` / `503` | 2 ponowienia z odstępem 2 s i 8 s w ramach żądania, potem `failed` |
| JSON niezgodny ze schematem | 1 ponowienie, potem `failed` |
| `finishReason: SAFETY` / pusta odpowiedź | `failed` z komunikatem „Model odmówił podsumowania” |
| Pusta transkrypcja (cisza, zły plik) | bez wołania Gemini: `failed`, `stage: transcription`, „Nie rozpoznano mowy” |
| `PERMISSION_DENIED` | brak `roles/aiplatform.user` albo wyłączone API. Widać w logach |

`failed` z `stage: summary` można ponowić przez `POST /lectures/:id/retry`. Transkrypcja się nie powtarza.

## Bardzo długie transkrypcje
Do ~3 godzin nagrania transkrypcja mieści się w kontekście modelu z dużym zapasem i idzie w jednym zapytaniu (decyzja 013). Powyżej limitu `MAX_TRANSCRIPT_CHARS` (domyślnie 400 000 znaków) wykład dostaje `failed`, `stage: summary`, „Transkrypcja za długa do podsumowania”, ale transkrypcja zostaje dostępna.

Możliwa rozbudowa (wymaga nowej decyzji): podział tekstu na części, krótkie podsumowanie każdej i końcowe wywołanie łączące je w schemat powyżej.

## Frontend
`web/src/features/summary/components/SummaryPanel.tsx`: zakładki „Notatki” (tldr, summary, keyPoints), „Pojęcia” (terms), „Powtórka” (questions z odpowiedziami ukrytymi do kliknięcia) i „Transkrypcja” (`GET /lectures/:id/transcript`). Do tego przycisk „Kopiuj jako Markdown”.

## Uprawnienia (faza 4)
```bash
gcloud services enable aiplatform.googleapis.com --project lectora-517017
gcloud projects add-iam-policy-binding lectora-517017 \
  --member=serviceAccount:lectora-api@lectora-517017.iam.gserviceaccount.com \
  --role=roles/aiplatform.user
```
