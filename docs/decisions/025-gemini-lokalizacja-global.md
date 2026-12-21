# 025. Gemini Helium w lokalizacji `global`

Status: przyjęta, 2026-12-21. Częściowo zastępuje [024](024-podsumowanie-gemini-helium.md) (lokalizacja `us`).

## Kontekst
- Decyzja 024 wybrała Helium w `us` jako jedyną kombinację, która odpowiadała. Później `us` też zwracał 429.
- Ponowny test Helium w UE (2026-12-21, ok. 14:00 UTC):

| Lokalizacja | Endpoint | Wynik |
|---|---|---|
| `eu` | `eu-aiplatform.googleapis.com` (domyślny w SDK `@google/genai`) | 404, modelu nie ma |
| `eu` | `aiplatform.eu.rep.googleapis.com` (endpoint wieloregionowy z dokumentacji) | 404, modelu nie ma |
| `europe-west4` | `europe-west4-aiplatform.googleapis.com` | 404 |
| `us` | `aiplatform.us.rep.googleapis.com` | 429 |
| `global` | `aiplatform.googleapis.com` | 429 ok. 13:58 UTC, o 14:00 OK (2,5 s, poprawny `assessment`) |

- Dokumentacja lokalizacji Agent Platform (docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations) nie wymienia jeszcze Helium. Endpointy wieloregionowe `eu` i `us` mają adresy `aiplatform.{eu,us}.rep.googleapis.com` i trzymają przetwarzanie ML w danej jurysdykcji. Dokumentacja odradza `global`, gdy są wymagania co do miejsca przetwarzania, bo nie wiadomo, do którego regionu trafi zapytanie. W zamian `global` ma wyższą dostępność niż pojedyncze regiony.
- Decyzja użytkownika: Helium w `global`.

## Decyzja
- `GEMINI_LOCATION=global` (domyślna wartość w `env.schema.ts`, `.env.example`, `env.prod.yaml`). `GEMINI_MODEL=gemini-helium` bez zmian.
- SDK z `location: 'global'` łączy się z `https://aiplatform.googleapis.com` (bez prefiksu regionu).

## Konsekwencje
- **Miejsce przetwarzania nieznane:** Google wybiera centrum danych dla każdego zapytania, może to być poza UE. Przechowywanie bez zmian: nagranie, transkrypcja i podsumowanie w UE (`europe-west4`). Na prezentacji: świadomy wybór nowego modelu kosztem kontroli regionu.
- **429:** `global` też bywa przeciążony. Podsumowanie ma 3 próby (2 s i 8 s odstępu), potem „Spróbuj ponownie” w UI.
- **Powrót do UE** bez zmiany kodu, gdy model pojawi się w UE: `GEMINI_LOCATION=eu` (i `gemini-4-argon`, jeśli Helium nadal nie będzie dostępny).
