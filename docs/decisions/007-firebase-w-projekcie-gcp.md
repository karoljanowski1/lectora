# 007. Firebase w tym samym projekcie co GCP

Status: przyjęta (decyzja z wcześniejszych notatek; kontekst i konsekwencje odtworzone)

## Kontekst
Firebase można dodać do istniejącego projektu GCP albo utworzyć osobny projekt.

## Decyzja
Firebase (Auth, Hosting, reguły) jest włączony w projekcie `lectora-517017`, tym samym co Cloud Run, Firestore, Storage i Speech-to-Text.

## Konsekwencje
- ID tokeny Firebase mają `aud = lectora-517017`, więc backend weryfikuje je bez dodatkowej konfiguracji.
- Firestore jest jedną bazą, widoczną z Firebase i z GCP.
- Jedno rozliczenie (plan Blaze) i jeden budżet z alertami.
- Jedne uprawnienia IAM dla całości.
