# 008. Region `europe-west4` dla Cloud Run, Firestore i Storage

Status: przyjęta

## Kontekst
Usługi powinny działać blisko użytkowników z Polski, w UE i najlepiej w jednym regionie, żeby uniknąć opłat za transfer między regionami.

## Decyzja
Cloud Run, baza Firestore i bucket Cloud Storage są w `europe-west4` (Holandia). Wyjątki: Speech-to-Text działa w `eu` (decyzja 005), a Gemini w `global` (decyzja 025).

## Konsekwencje
- Lokalizacji bazy Firestore nie da się zmienić po utworzeniu.
