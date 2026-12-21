import { z } from 'zod';

/**
 * Kształt podsumowania (decyzja 024). Ten sam schemat idzie do Gemini jako `responseJsonSchema`
 * (model musi go trzymać) i waliduje odpowiedź po stronie API.
 */
export const lectureSummarySchema = z.object({
  intro: z
    .string()
    .min(1)
    .describe('Krótki wstęp, 2–4 zdania: o czym jest wykład, jaki temat i zakres omawia.'),
  concepts: z
    .array(
      z.object({
        term: z.string().min(1).describe('Pojęcie, nazwa lub termin z wykładu.'),
        explanation: z
          .string()
          .min(1)
          .describe('Wyjaśnienie w 1–3 zdaniach, tak jak przedstawił je prowadzący.'),
      }),
    )
    .describe('Najważniejsze pojęcia wykładu, od najważniejszego. Zwykle 3–12.'),
  assessment: z
    .array(
      z.object({
        kind: z
          .enum(['egzamin', 'zaliczenie', 'termin', 'inne'])
          .describe('egzamin: egzamin; zaliczenie: warunki zaliczenia, punkty, obecności; termin: data oddania lub kolokwium; inne: pozostałe sprawy organizacyjne o ocenie.'),
        text: z.string().min(1).describe('Informacja jednym-dwoma zdaniami, z datą, jeśli padła.'),
        quote: z.string().min(1).describe('Dosłowny fragment transkrypcji, z którego pochodzi informacja.'),
      }),
    )
    .describe(
      'Informacje o egzaminie, zaliczeniu i terminach, które prowadzący NAPRAWDĘ podał. Pusta lista, jeśli nic takiego nie padło.',
    ),
});

export type LectureSummary = z.infer<typeof lectureSummarySchema>;

/** JSON Schema dla `responseJsonSchema` (bez `$schema`, którego API nie przyjmuje). */
export const lectureSummaryJsonSchema = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(lectureSummarySchema) as Record<string, unknown>;
  return schema;
})();
