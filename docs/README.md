# Lectora: dokumentacja

Lectora nagrywa wykład w przeglądarce, zamienia go na tekst i robi z niego notatkę. Działa na Google Cloud: https://lectora-517017.web.app

```
nagranie w przeglądarce → Cloud Storage → Speech-to-Text (chirp_3) → Gemini Helium → notatka
```

## Flow: jak działa każda funkcja

1. [Logowanie](flow/auth.md)
2. [Nagrywanie w przeglądarce](flow/record.md)
3. [Upload nagrania](flow/upload.md)
4. [Transkrypcja](flow/transcript.md)
5. [Podsumowanie](flow/summary.md)
6. [Odsłuch](flow/listen.md)

## Architektura

- [Google Cloud](architecture/google-cloud.md): usługi, konfiguracja, uprawnienia, pliki konfiguracyjne
- [Backend](architecture/backend.md): NestJS na Cloud Run
- [Frontend](architecture/frontend.md): React na Firebase Hosting

## Pozostałe

- [Decyzje](decisions/README.md): dlaczego jest tak, a nie inaczej
- [TODO](TODO.md): co zostało do zrobienia

## Repozytorium

```
api/      backend (NestJS)
web/      frontend (React)
infra/    CORS bucketu nagrań
docs/     dokumentacja
Makefile, firebase.json, .firebaserc, firestore.*    wdrożenie i konfiguracja Firebase
```
