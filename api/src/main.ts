import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  // Frontend woła Cloud Run bezpośrednio, więc potrzebny CORS (decyzja 015).
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(','),
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
