# 015. Frontend na Firebase Hosting, API bezpośrednio na Cloud Run

Status: przyjęta, 2026-12-16

## Kontekst
Firebase Hosting może przekierowywać `/api/**` do Cloud Run (rewrite), co daje jedną domenę i brak CORS. Takie przekierowanie ma jednak limit 60 s na żądanie, a `refresh` z podsumowaniem Gemini może trwać dłużej (decyzja 012).

## Decyzja
- Zbudowany frontend (`web/dist`) hostujemy na Firebase Hosting (`lectora-517017.web.app`).
- Frontend woła API pod adresem Cloud Run (`VITE_API_URL`) bezpośrednio.
- Nest włącza CORS dla `https://lectora-517017.web.app`, `https://lectora-517017.firebaseapp.com` i `http://localhost:5173` (zmienna `CORS_ORIGINS`).
- Usługa Cloud Run dopuszcza wywołania bez uwierzytelnienia IAM (`--allow-unauthenticated`). Dostęp kontroluje guard Firebase w Nest (decyzja 010).

## Konsekwencje
- Brak limitu 60 s. Obowiązuje timeout Cloud Run (300 s).
- Dwie domeny, więc trzeba utrzymać listę `CORS_ORIGINS` i CORS na buckecie (decyzja 011).
