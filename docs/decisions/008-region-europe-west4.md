# 008. Region `europe-west4` dla Cloud Run, Firestore i Storage

Status: przyjęta (decyzja z wcześniejszych notatek; kontekst i konsekwencje odtworzone)

## Kontekst
Usługi powinny działać blisko użytkowników z Polski, w UE i najlepiej w jednym regionie, żeby uniknąć opłat za transfer między regionami.

## Decyzja
Cloud Run, baza Firestore i bucket Cloud Storage są w `europe-west4` (Holandia). Wyjątek: Speech-to-Text działa w `eu` (decyzja 005).

## Konsekwencje
- Gemini wołamy też z `europe-west4` (decyzja 013).
- Lokalizacji bazy Firestore nie da się zmienić po utworzeniu.
