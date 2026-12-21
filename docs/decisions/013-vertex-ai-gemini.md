# 013. Podsumowanie przez Gemini w Vertex AI (`europe-west4`)

Status: przyjęta, 2026-12-16; częściowo zastąpiona przez [024](024-podsumowanie-gemini-helium.md) (model, region, kształt odpowiedzi)

## Kontekst
Po transkrypcji chcemy podsumowanie, kluczowe punkty, pojęcia i pytania powtórkowe. Projekt dotyczy usług Google Cloud, a dane powinny zostać w UE.

## Decyzja
- Włączamy `aiplatform.googleapis.com` (dziś nie jest włączone).
- Kontu `lectora-api` nadajemy `roles/aiplatform.user`.
- Nest woła Gemini przez SDK `@google/genai` w trybie Vertex (`vertexai: true`, ~~`location: 'europe-west4'`~~ lokalizacja `us`, decyzja 024).
- ~~Model ustawiamy zmienną `VERTEX_MODEL` (aktualny Gemini Flash). **Do sprawdzenia przed fazą 4:** czy wybrany model jest dostępny w `europe-west4`.~~ Sprawdzone 2026-12-21: żaden model Gemini nie odpowiada w `europe-west4`; `GEMINI_MODEL=gemini-helium`, `GEMINI_LOCATION=us` (decyzja 024).
- Odpowiedź w formacie JSON wymuszonym przez ~~`responseSchema`~~ `responseJsonSchema` (pola w [flow/summary-ai.md](../flow/summary-ai.md), kształt z decyzji 024).
- Cała transkrypcja idzie w jednym zapytaniu. 90 minut to około 20–25 tys. tokenów, co mieści się w kontekście, więc nie dzielimy jej na fragmenty.

## Konsekwencje
- Uwierzytelnianie przez ADC (konto `lectora-api`), bez kluczy API i bez Secret Managera.
- Koszt podsumowania jest mały w porównaniu z transkrypcją. Budżet z alertami już działa.

## Odrzucone alternatywy
- Zewnętrzny dostawca LLM (np. Claude, OpenAI): wymaga klucza API w Secret Managerze, dane wychodzą poza GCP, a dla przedmiotu o GCP Vertex AI jest bardziej na temat.
