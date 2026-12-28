/** Układ bucketu (docs/architecture/google-cloud.md): jeden prefiks na rodzaj danych, w nim uid i id wykładu. */
export const storagePaths = {
  recording: (uid: string, lectureId: string) => `recordings/${uid}/${lectureId}/audio`,
  /** Folder na surowy JSON z BatchRecognize (Speech zapisuje tam plik sam). */
  sttOutput: (uid: string, lectureId: string) => `stt-output/${uid}/${lectureId}/`,
  /** Części nagrania dla jednego uruchomienia STT (decyzja 028); usuwane po jego zakończeniu. */
  sttInput: (uid: string, lectureId: string, run: number) => `stt-input/${uid}/${lectureId}/${run}/`,
  transcript: (uid: string, lectureId: string) => `transcripts/${uid}/${lectureId}.txt`,
  /** Akapity z czasem `[{ start, end, text }]` (decyzja 027). */
  transcriptSegments: (uid: string, lectureId: string) => `transcripts/${uid}/${lectureId}.segments.json`,
  /** Wszystkie obiekty wykładu, do usuwania. */
  lecturePrefixes: (uid: string, lectureId: string) => [
    `recordings/${uid}/${lectureId}/`,
    `stt-output/${uid}/${lectureId}/`,
    `stt-input/${uid}/${lectureId}/`,
    `transcripts/${uid}/${lectureId}.`,
  ],
};
