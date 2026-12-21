# 024. Podsumowanie: Gemini Helium przez Agent Platform API, lokalizacja `us`

Status: przyjęta, 2026-12-21; częściowo zastąpiona przez [025](025-gemini-lokalizacja-global.md) (lokalizacja `global` zamiast `us`). Częściowo zastępuje [013](013-vertex-ai-gemini.md) (model, region, kształt odpowiedzi).

## Kontekst
- Decyzja 013 zakładała Gemini w `europe-west4`, „do sprawdzenia przed fazą 4”.
- `aiplatform.googleapis.com` nazywa się teraz **Agent Platform API**. Vertex AI to dawna nazwa tej samej usługi; SDK `@google/genai` nadal włącza ją flagą `vertexai: true`.
- Użytkownik chciał **Gemini Helium** (wydany 2026-12-18) i podsumowanie z trzech części: krótki wstęp, najważniejsze pojęcia, a egzamin i warunki zaliczenia jako osobna sekcja, tylko gdy padły na wykładzie.
- 2026-12-21 włączyliśmy API i nadaliśmy `lectora-api@` rolę `roles/aiplatform.user`. Pierwsze wywołania przez ok. 1–2 min dawały `403 Permission 'aiplatform.endpoints.predict' denied` (propagacja IAM, jak przy Speech).

## Test dostępności modeli (2026-12-21, konto `lectora-api@`, SDK `@google/genai` 3.12)
Krótkie `generateContent` w każdej lokalizacji:

| Model | `europe-west4`, `europe-west1/3/9`, `europe-central2` | `eu` | `global` | `us` | `us-central1` |
|---|---|---|---|---|---|
| `gemini-helium` | 404 | 404 | OK raz, potem **429** | **OK** (1,3–2,3 s) | 404 |
| `gemini-4-argon` | 404 | **429** | OK raz, potem 429 | 429 | 404 |
| `gemini-4-hydrogen` | 404 | – | 429 | – | – |
| `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-3-*` | 404 | – | 404 | – | – |

- **404** „Publisher model … was not found”: modelu nie ma w tej lokalizacji (albo w projekcie).
- **429** `RESOURCE_EXHAUSTED` „Resource exhausted. Please try again later”: treść typowa dla braku wolnej mocy we wspólnej puli Google (dynamic shared quota); limit projektu na liczbę żądań nie jest potwierdzony (niżej). Powtarzało się przy każdej próbie przez ok. 1 godz. (13:00–13:40 UTC); jedynym stałym wyjątkiem był Helium w `us`.
- Ok. 13:44 UTC 429 zaczął zwracać także Helium w `us` (dwie próby po minucie przerwy, za każdym razem 3 wywołania z ponowieniami). O 13:48 UTC 429 dawały i Helium w `us`, i Argon w `eu`. Service Usage API pokazuje limity tokenów projektu jako `effectiveLimit: -1` (bez limitu), a limity liczby żądań (`us_multi_region_online_prediction_requests_per_base_model` i podobne) bez wartości, więc ich nie potwierdziliśmy. Treść błędu („Resource exhausted. Please try again later”) odpowiada przeciążeniu wspólnej puli Google. Dlatego podsumowanie ma ponowienia i przycisk „Spróbuj ponownie”.
- Katalog modeli dla `europe-west4` (`publishers/google/models`) wypisuje tylko modele 2.5, ale ich wywołanie też daje 404.
- Nowe modele (Helium, Argon) mają tylko lokalizacje wieloregionowe: `global`, `us`, a Argon także `eu`. Regionów pojedynczych (`europe-west4`, `us-central1`) nie mają.

## Decyzja
- Model `gemini-helium`, ~~lokalizacja **`us`** (endpoint `us-aiplatform.googleapis.com`)~~ lokalizacja `global` (decyzja 025). Zmienne `GEMINI_MODEL` i `GEMINI_LOCATION` (domyślnie te wartości), więc zmiana regionu nie wymaga kodu.
- Wywołanie: `@google/genai`, `new GoogleGenAI({ vertexai: true, project, location })`, uwierzytelnienie przez ADC (konto `lectora-api@`), bez kluczy API.
- Cała transkrypcja w jednym zapytaniu (kontekst 1M tokenów). Instrukcja systemowa po polsku: nie dopisywać niczego spoza wykładu, a egzamin i zaliczenie tylko wtedy, gdy prowadzący je podał, z dosłownym cytatem.
- Odpowiedź w JSON wymuszonym przez `responseMimeType: 'application/json'` i `responseJsonSchema`. Schemat to jeden obiekt zod (`summary.schema.ts`), z którego `z.toJSONSchema()` robi schemat dla modelu, a ten sam zod waliduje odpowiedź:

```json
{
  "intro": "2–4 zdania: o czym jest wykład",
  "concepts": [{ "term": "pojęcie", "explanation": "wyjaśnienie z wykładu" }],
  "assessment": [{ "kind": "egzamin | zaliczenie | termin | inne", "text": "informacja", "quote": "dosłowny cytat z transkrypcji" }]
}
```

- `assessment` to pusta lista, gdy na wykładzie nic o tym nie padło. UI wtedy nie pokazuje sekcji.
- Pole `quote` jest po to, żeby student mógł sprawdzić datę egzaminu w słowach prowadzącego, a nie wierzyć modelowi na słowo.
- Parametry: `temperature: 0.2`, `maxOutputTokens: 16384`, `thinkingConfig.thinkingLevel: LOW`.
- 429, 500, 503, 504: dwa ponowienia w tym samym żądaniu (po 2 s i 8 s), potem `failed` z `error.stage: summary` i przyciskiem „Spróbuj ponownie”.
- Status: po transkrypcji `summarizing`, po podsumowaniu `done` (koniec statusu tymczasowego z decyzji 023). Pusta transkrypcja (cisza, sam ton) od razu `done`, bez wołania modelu.
- Podsumowanie (kilka KB) w dokumencie Firestore `lectures/{id}.summary` razem z `model` (`modelVersion` z odpowiedzi) i liczbą tokenów.

## Konsekwencje
- **Dane poza UE.** Tekst transkrypcji jest przetwarzany przez model w USA. Nagranie, transkrypcja i podsumowanie są **przechowywane** dalej w UE (bucket i Firestore w `europe-west4`). Agent Platform nie używa danych klientów do trenowania modeli. Na prezentacji to świadomy kompromis: nowy model teraz kontra przetwarzanie w UE.
- **Powrót do UE** to zmiana zmiennej, bez kodu: `GEMINI_MODEL=gemini-4-argon`, `GEMINI_LOCATION=eu`, gdy w `eu` zniknie 429.
- `global` nie daje gwarancji regionu (Google wybiera centrum danych), a w testach i tak był przeciążony, więc go nie używamy.
- Czas: podsumowanie trwało 3,5 s (krótka transkrypcja) i 8,9 s (sztuczny wykład, 1 301 tokenów wejścia, 759 wyjścia).
- Koszt według cennika pośredników: ok. 1,50 USD za 1M tokenów wejścia i 7,50 USD za 1M wyjścia. Wykład 90 min to ok. 25 tys. tokenów wejścia, czyli kilka centów.

## Odrzucone alternatywy
- **Gemini API** (`generativelanguage.googleapis.com`): bez wyboru regionu; ta sama rodzina modeli. Agent Platform daje region, IAM i rozliczenie w projekcie GCP.
- **Argon w `eu`**: zgodny z założeniem „wszystko w UE”, ale w dniu testów odrzucał każde zapytanie (429).
- **Kolejka lokalizacji (`eu`, potem `us`)**: różne modele w zależności od chwili, trudniej to wyjaśnić i powtórzyć. Lepiej jedna jawna zmienna.
- **Provisioned Throughput** (zarezerwowana moc, bez 429): stała opłata miesięczna, za drogo na projekt studencki.
