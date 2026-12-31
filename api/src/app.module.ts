import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { validateEnv } from './common/config/env.schema.js';
import { FirebaseModule } from './common/firebase/firebase.module.js';
import { FirebaseAuthGuard } from './common/guards/firebase-auth.guard.js';
import { HealthModule } from './modules/health/health.module.js';
import { LecturesModule } from './modules/lectures/lectures.module.js';
import { MeModule } from './modules/me/me.module.js';

@Module({
  imports: [
    // common: infrastruktura współdzielona przez moduły
    // Zmienne z api/.env (lokalnie) albo ze środowiska Cloud Run, sprawdzane przy starcie.
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    FirebaseModule,
    // modules: funkcje aplikacji
    HealthModule,
    MeModule,
    LecturesModule,
  ],
  // Globalny guard: każdy endpoint wymaga ID tokenu Firebase, chyba że ma @Public() (decyzja 010).
  providers: [{ provide: APP_GUARD, useClass: FirebaseAuthGuard }],
})
export class AppModule {}
