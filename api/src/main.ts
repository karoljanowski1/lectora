import { ConsoleLogger, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { AppModule, ObserveInstrument } from './app.module.js';
import type { Env } from './common/config/env.schema.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    // Na Cloud Run JSON w stdout: Cloud Logging zapisze go jako jsonPayload (message, context, params).
    // Pole poziomu nazywa się `level`, nie `severity`, więc wszystkie wpisy mają poziom DEFAULT (docs/TODO.md).
    // Lokalnie czytelny tekst.
    logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }),
  });
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  // Walidacja parametrów ze schematem zod (@Body({ schema }), @Param(..., { schema })).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Frontend woła Cloud Run bezpośrednio, więc potrzebny CORS (decyzja 015).
  app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }) });
  // Cloud Run wysyła SIGTERM przed zatrzymaniem instancji.
  app.enableShutdownHooks();

  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
