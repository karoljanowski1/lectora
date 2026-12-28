# 009. Aplikacja web: React (Vite) + NestJS

Status: przyjęta, 2026-12-16

## Kontekst
Projekt na przedmiot o usługach Google Cloud. Oceniana jest głównie architektura i użycie usług GCP, a demo musi być czytelne dla prowadzącego bez instalowania czegokolwiek. Rozważaliśmy web, desktop (React Native macOS/Windows) i CLI (Python + FastAPI).

## Decyzja
- Frontend: React + TypeScript (Vite), hostowany na Firebase Hosting.
- Backend: NestJS (TypeScript) jako jedna usługa `lectora-api` na Cloud Run.
- Monorepo: `web/`, `api/`, `docs/`, konfiguracja Firebase w katalogu głównym.

## Konsekwencje
- Nagrywanie w przeglądarce przez `MediaRecorder` (decyzja 016). Karta musi być otwarta w trakcie nagrywania.
- Wspólny język (TypeScript) po obu stronach. Typy odpowiedzi API są w modułach Nest (np. `lecture.types.ts`), a kopiujemy je do `api.ts` danego feature'a w `web/src/features/*/`. Wspólny pakiet byłby przesadą przy tym rozmiarze projektu.

## Odrzucone alternatywy
- React Native macOS + Windows: dwa osobne ekosystemy i natywne nagrywanie na każdą platformę. Za dużo pracy jak na zaliczenie.
- CLI: słabe demo i brak interfejsu do czytania notatek.
- Bez backendu (tylko Firebase SDK): Speech-to-Text i Gemini i tak wymagają kodu po stronie serwera.
