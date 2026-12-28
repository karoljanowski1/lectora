/**
 * Akapity transkrypcji z czasów słów (decyzja 027). `chirp_3` zwraca całe nagranie jako jeden
 * wynik bez podziału na linie, ale z `features.enableWordTimeOffsets` każde słowo ma czas
 * początku i końca. Akapit zaczynamy w naturalnej przerwie w mowie albo na końcu zdania,
 * gdy bieżący akapit jest już długi.
 */

/** Akapit z czasem w sekundach od początku nagrania. */
export type TranscriptSegment = { start: number; end: number; text: string };

export type TimedWord = { word: string; start: number; end: number };

/** Przerwa w mowie (s), po której zaczynamy nowy akapit, jeśli bieżący ma choć MIN_WORDS słów. */
const PAUSE_SECONDS = 1.5;
const MIN_WORDS = 30;
/** Akapit dłuższy niż to (s albo słowa) kończymy na najbliższym końcu zdania. */
const SOFT_MAX_SECONDS = 60;
const SOFT_MAX_WORDS = 150;
/** Twardy limit: bez końca zdania i bez przerwy i tak dzielimy. */
const HARD_MAX_WORDS = 300;

const SENTENCE_END = /[.?!…]["”»)]*$/;

/**
 * Czas z pliku JSON BatchRecognize. W pliku w GCS Duration to tekst („1.480s”), a w
 * odpowiedzi gRPC obiekt `{ seconds, nanos }`. Brak pola = 0 (pierwsze słowo nagrania).
 */
export function durationToSeconds(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value === 'string') return Number.parseFloat(value.replace(/s$/, '')) || 0;
  if (typeof value === 'object') {
    const { seconds, nanos } = value as { seconds?: string | number; nanos?: number };
    return Number(seconds ?? 0) + Number(nanos ?? 0) / 1e9;
  }
  return 0;
}

/**
 * Łączy słowa z zachodzących na siebie części nagrania (decyzja 028). `start` to początek części
 * w nagraniu; granica wypada w połowie zakładki, więc każde słowo bierzemy z jednej części.
 */
export function mergeWords(parts: Array<{ start: number; words: TimedWord[] }>, overlapSeconds: number): TimedWord[] {
  return parts.flatMap(({ start, words }, index) => {
    const from = index === 0 ? 0 : start + overlapSeconds / 2;
    const next = parts[index + 1];
    const to = next ? next.start + overlapSeconds / 2 : Infinity;
    return words
      .map((w) => ({ word: w.word, start: w.start + start, end: w.end + start }))
      .filter((w) => w.start >= from && w.start < to);
  });
}

export function buildSegments(words: TimedWord[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let current: TimedWord[] = [];

  const flush = () => {
    if (current.length === 0) return;
    segments.push({
      start: current[0].start,
      end: current[current.length - 1].end,
      text: current.map((w) => w.word).join(' '),
    });
    current = [];
  };

  for (const word of words) {
    const previous = current[current.length - 1];
    if (previous) {
      const pause = word.start - previous.end;
      const duration = previous.end - current[0].start;
      const sentenceEnded = SENTENCE_END.test(previous.word);
      const long = duration >= SOFT_MAX_SECONDS || current.length >= SOFT_MAX_WORDS;
      if (
        (pause >= PAUSE_SECONDS && current.length >= MIN_WORDS) ||
        (sentenceEnded && long) ||
        current.length >= HARD_MAX_WORDS
      ) {
        flush();
      }
    }
    current.push(word);
  }
  flush();
  return segments;
}
