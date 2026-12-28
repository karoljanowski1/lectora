import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { Injectable, Logger } from '@nestjs/common';

import { StorageService } from '../storage/storage.service.js';

const run = promisify(execFile);

/**
 * `chirp_3` z czasami słów przyjmuje pliki do 20 minut (bez nich do godziny), więc dłuższe
 * nagranie dzielimy na części po 18 minut (decyzja 028). Każda poza ostatnią zachodzi na następną
 * o PART_OVERLAP_SECONDS, żeby słowo na granicy było w całości w obu; łączy je `mergeWords`.
 */
const PART_SECONDS = 18 * 60;
export const PART_OVERLAP_SECONDS = 10;
const SINGLE_FILE_MAX_SECONDS = 19 * 60;
/** Pliki tymczasowe na Cloud Run leżą w pamięci (512 MiB): nagranie i części to 2× rozmiar. */
const MAX_SPLIT_BYTES = 120 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 90_000;

/** Kontener części taki jak nagrania: ffmpeg kopiuje strumień bez dekodowania. */
const EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

/** Część nagrania w buckecie i jej początek (s) w całym nagraniu. */
export type AudioPart = { path: string; start: number };

/** Początki części dla nagrania o danej długości; jedna część = bez dzielenia. */
export function partStarts(durationSeconds: number): number[] {
  if (durationSeconds <= SINGLE_FILE_MAX_SECONDS) return [0];
  const starts = [0];
  // Końcówkę krótszą niż zakładka ma już w całości poprzednia część.
  for (let start = PART_SECONDS; start + PART_OVERLAP_SECONDS < durationSeconds; start += PART_SECONDS) {
    starts.push(start);
  }
  return starts;
}

@Injectable()
export class AudioSplitterService {
  private readonly logger = new Logger(AudioSplitterService.name);

  constructor(private readonly storage: StorageService) {}

  /**
   * Dzieli nagranie i zapisuje części pod `outputPrefix`. `null`: nagranie mieści się w limicie,
   * wystarczy oryginalny plik.
   */
  async split(audio: { path: string; contentType: string }, outputPrefix: string): Promise<AudioPart[] | null> {
    const extension = EXTENSIONS[audio.contentType];
    if (!extension) throw new Error(`Nie umiem podzielić formatu ${audio.contentType}`);
    const info = await this.storage.getObjectInfo(audio.path);
    if (!info) throw new Error('Brak pliku nagrania');
    if (info.sizeBytes > MAX_SPLIT_BYTES) throw new Error(`Plik za duży do podziału: ${info.sizeBytes} B`);

    const dir = await mkdtemp(join(tmpdir(), 'lectora-'));
    try {
      const input = join(dir, `input.${extension}`);
      await this.storage.downloadFile(audio.path, input);
      const duration = await this.duration(input);
      const starts = partStarts(duration);
      if (starts.length === 1) return null;

      const file = (index: number) => join(dir, `${index}.${extension}`);
      const length = PART_SECONDS + PART_OVERLAP_SECONDS;
      await run(
        'ffmpeg',
        [
          ...['-v', 'error', '-nostdin', '-y', '-i', input],
          // -ss po stronie wyjścia: dokładne także dla WebM bez indeksu (z MediaRecorder).
          ...starts.flatMap((start, index) => [
            ...['-map', '0:a:0', '-c', 'copy', '-ss', String(start), '-t', String(length), file(index)],
          ]),
        ],
        { timeout: FFMPEG_TIMEOUT_MS },
      );
      const parts = await Promise.all(
        starts.map(async (start, index) => {
          const path = `${outputPrefix}${index}.${extension}`;
          await this.storage.uploadFile(file(index), path, audio.contentType);
          return { path, start };
        }),
      );
      this.logger.log('Nagranie podzielone', { durationSeconds: Math.round(duration), parts: parts.length });
      return parts;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** Długość z przejścia przez pakiety: WebM z MediaRecorder nie ma jej w nagłówku. */
  private async duration(input: string): Promise<number> {
    const { stdout } = await run(
      'ffmpeg',
      ['-v', 'error', '-nostdin', '-i', input, '-map', '0:a:0', '-c', 'copy', '-progress', 'pipe:1', '-f', 'null', '-'],
      { timeout: FFMPEG_TIMEOUT_MS },
    );
    const last = [...stdout.matchAll(/^out_time_us=(\d+)$/gm)].at(-1);
    if (!last) throw new Error('ffmpeg nie podał długości nagrania');
    return Number(last[1]) / 1e6;
  }
}
