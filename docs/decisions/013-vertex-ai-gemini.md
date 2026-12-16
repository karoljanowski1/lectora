# 013. Podsumowanie przez Gemini w Vertex AI (`europe-west4`)

Status: przyjęta, 2026-12-16

## Kontekst
Po transkrypcji chcemy podsumowanie, kluczowe punkty, pojęcia i pytania powtórkowe. Projekt dotyczy usług Google Cloud, a dane powinny zostać w UE.

## Decyzja
- Włączamy `aiplatform.googleapis.com` (dziś nie jest włączone).
- Kontu `lectora-api` nadajemy `roles/aiplatform.user`.
- Nest woła Gemini przez SDK `@google/genai` w trybie Vertex (`vertexai: true`, `location: 'europe-west4'`).
- Model ustawiamy zmienną `VERTEX_MODEL` (aktualny Gemini Flash). **Do sprawdzenia przed fazą 4:** czy wybrany model jest dostępny w `europe-west4`.
- Odpowiedź w formacie JSON wymuszonym przez `responseSchema` (pola w [flow/summary-ai.md](../flow/summary-ai.md)).
- Cała transkrypcja idzie w jednym zapytaniu. 90 minut to około 20–25 tys. tokenów, co mieści się w kontekście, więc nie dzielimy jej na fragmenty.

## Konsekwencje
- Uwierzytelnianie przez ADC (konto `lectora-api`), bez kluczy API i bez Secret Managera.
- Koszt podsumowania jest mały w porównaniu z transkrypcją. Budżet z alertami już działa.

## Odrzucone alternatywy
- Zewnętrzny dostawca LLM (np. Claude, OpenAI): wymaga klucza API w Secret Managerze, dane wychodzą poza GCP, a dla przedmiotu o GCP Vertex AI jest bardziej na temat.
