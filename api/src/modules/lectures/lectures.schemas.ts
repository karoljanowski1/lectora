import { z } from 'zod';

/** Formaty, w których nagrywa przeglądarka: WebM/Opus, a w Safari MP4 (decyzja 016). */
const ALLOWED_AUDIO_TYPES = ['audio/webm', 'audio/mp4'] as const;

const title = z.string().trim().min(1).max(200);

export const createLectureSchema = z.object({
  title,
  // "audio/webm;codecs=opus" → "audio/webm": parametr kodeka obcinamy przed sprawdzeniem listy.
  contentType: z
    .string()
    .transform((value) => value.split(';')[0].trim().toLowerCase())
    .pipe(z.enum(ALLOWED_AUDIO_TYPES, { error: 'Nieobsługiwany format audio' })),
});
export type CreateLecture = z.infer<typeof createLectureSchema>;

/** Przedmiot (np. „Analiza matematyczna”). Pusty napis albo null czyści pole. */
const subject = z
  .string()
  .trim()
  .max(100)
  .nullable()
  .transform((value) => (value ? value : null));

/** PATCH: dowolny podzbiór pól, ale co najmniej jedno. */
export const updateLectureSchema = z
  .object({ title, subject })
  .partial()
  .refine((body) => body.title !== undefined || body.subject !== undefined, {
    error: 'Podaj title albo subject',
  });
export type UpdateLecture = z.infer<typeof updateLectureSchema>;

/** Id dokumentu Firestore: `doc()` generuje 20 znaków alfanumerycznych, przyjmujemy do 64. */
export const lectureIdSchema = z.string().regex(/^[A-Za-z0-9]{1,64}$/);
