/** Układ bucketu (docs/flow/record.md): jeden prefiks na rodzaj danych, w nim uid i id wykładu. */
export const storagePaths = {
  recording: (uid: string, lectureId: string) => `recordings/${uid}/${lectureId}/audio`,
  /** Folder na surowy JSON z BatchRecognize (Speech zapisuje tam plik sam). */
  sttOutput: (uid: string, lectureId: string) => `stt-output/${uid}/${lectureId}/`,
  transcript: (uid: string, lectureId: string) => `transcripts/${uid}/${lectureId}.txt`,
  /** Wszystkie obiekty wykładu, do usuwania. */
  lecturePrefixes: (uid: string, lectureId: string) => [
    `recordings/${uid}/${lectureId}/`,
    `stt-output/${uid}/${lectureId}/`,
    `transcripts/${uid}/${lectureId}.txt`,
  ],
};
