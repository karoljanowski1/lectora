import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

import type { Env } from '../config/env.schema.js';

export const FIREBASE_APP = Symbol('FIREBASE_APP');
export const FIREBASE_AUTH = Symbol('FIREBASE_AUTH');
export const FIRESTORE = Symbol('FIRESTORE');
export type FirebaseAuth = Auth;

@Global()
@Module({
  providers: [
    {
      provide: FIREBASE_APP,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): App =>
        // Bez kluczy JSON: na Cloud Run poświadczenia z ADC (konto lectora-api, decyzja 006),
        // lokalnie z `gcloud auth application-default login`.
        getApps()[0] ?? initializeApp({ projectId: config.get('GCP_PROJECT_ID', { infer: true }) }),
    },
    {
      // verifyIdToken potrzebuje tylko projectId i publicznych kluczy Google.
      provide: FIREBASE_AUTH,
      inject: [FIREBASE_APP],
      useFactory: (app: App): FirebaseAuth => getAuth(app),
    },
    {
      // Firestore w trybie natywnym, baza (default) w europe-west4 (decyzja 008).
      provide: FIRESTORE,
      inject: [FIREBASE_APP],
      useFactory: (app: App): Firestore => {
        const db = getFirestore(app);
        db.settings({ ignoreUndefinedProperties: true });
        return db;
      },
    },
  ],
  exports: [FIREBASE_APP, FIREBASE_AUTH, FIRESTORE],
})
export class FirebaseModule {}
