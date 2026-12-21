# 014. Dane tylko przez backend, reguły blokują klienta

Status: przyjęta, 2026-12-16

## Kontekst
Frontend mógłby czytać Firestore i pisać do Storage bezpośrednio, chroniony regułami, albo wszystko mogłoby iść przez Nest.

## Decyzja
- Frontend używa Firebase tylko do logowania. Wykłady, statusy i wyniki pobiera z API Nest.
- `firestore.rules` odrzucają każde żądanie klienta (`allow read, write: if false`).
- Bucket nagrań to zwykły bucket GCS (decyzja 017), niepodpięty pod Firebase Storage, więc klient nie ma do niego żadnej drogi poza adresem sesji uploadu, który wydaje backend (decyzja 018).
- Backend (Admin SDK, konto `lectora-api`) nie podlega regułom i sam sprawdza `ownerUid == uid` przy każdym odczycie i zapisie.

## Konsekwencje
- Cała logika dostępu jest w jednym miejscu (`LecturesService`) i łatwo ją przejrzeć.
- Status odświeżamy pollingiem (`POST /lectures/:id/refresh`), który i tak jest potrzebny do posuwania przetwarzania (decyzja 012). Nasłuch Firestore niczego by nie dał.
- Reguły Firestore i tak wdrażamy (`make deploy-rules`), żeby baza nie została z regułami domyślnymi.
