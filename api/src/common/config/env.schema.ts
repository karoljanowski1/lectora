import { z } from 'zod';

/**
 * Zmienne środowiskowe API, sprawdzane przy starcie (zła wartość = aplikacja nie wstaje; każda ma domyślną).
 * Lokalnie z api/.env, na Cloud Run z api/env.prod.yaml. Bez sekretów: dostęp do usług Google
 * daje ADC (konto lectora-api, decyzja 006).
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  GCP_PROJECT_ID: z.string().min(1).default('lectora-517017'),
  /** Bucket na nagrania, wyniki STT i transkrypcje (decyzja 017). */
  BUCKET: z.string().min(1).default('lectora-517017-recordings'),
  /** Originy frontendu: CORS API i `origin` sesji resumable w GCS. */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  /** Limit rozmiaru nagrania (500 MB). */
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(524_288_000),
  /** Lokalizacja Speech-to-Text v2: wieloregion UE, endpoint `eu-speech.googleapis.com` (decyzja 005). */
  STT_LOCATION: z.string().min(1).default('eu'),
  /** Model STT dla pl-PL w `eu` (decyzja 023). */
  STT_MODEL: z.string().min(1).default('chirp_3'),
  /** Model Gemini do podsumowań (decyzja 024). */
  GEMINI_MODEL: z.string().min(1).default('gemini-helium'),
  /**
   * Lokalizacja Agent Platform (decyzje 024 i 025). Helium jest tylko w `global` i `us`; `global`
   * (endpoint aiplatform.googleapis.com) kieruje zapytanie do dowolnego centrum danych Google.
   */
  GEMINI_LOCATION: z.string().min(1).default('global'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Niepoprawne zmienne środowiskowe:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
