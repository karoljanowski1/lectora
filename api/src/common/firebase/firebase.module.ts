import { Global, Module } from '@nestjs/common';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

export const FIREBASE_AUTH = Symbol('FIREBASE_AUTH');
export type FirebaseAuth = Auth;

@Global()
@Module({
  providers: [
    {
      provide: FIREBASE_AUTH,
      useFactory: (): FirebaseAuth => {
        // Bez kluczy JSON: na Cloud Run poświadczenia z ADC (konto lectora-api, decyzja 006).
        // verifyIdToken potrzebuje tylko projectId i publicznych kluczy Google.
        const app =
          getApps()[0] ??
          initializeApp({ projectId: process.env.GCP_PROJECT_ID ?? 'lectora-517017' });
        return getAuth(app);
      },
    },
  ],
  exports: [FIREBASE_AUTH],
})
export class FirebaseModule {}
