import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Timestamp } from 'firebase-admin/firestore';

import type { Env } from '../../common/config/env.schema.js';
import { StorageService } from '../storage/storage.service.js';
import { storagePaths } from '../storage/storage.paths.js';
import { toLectureResponse, type LectureDoc, type LectureResponse } from './lecture.types.js';
import type { LectureSummary } from '../summary/summary.schema.js';
import type { TranscriptSegment } from '../transcription/transcript-segments.js';
import {
  canStartSummary,
  canStartTranscription,
  LectureProcessingService,
} from './lecture-processing.service.js';
import { LecturesRepository } from './lectures.repository.js';
import type { CreateLecture, UpdateLecture } from './lectures.schemas.js';

export type CreatedLecture = { lecture: LectureResponse; upload: { sessionUrl: string } };
export type AudioUrl = { url: string; expiresAt: string };

/** Jak długo działa adres do odsłuchu (decyzja 022). */
const AUDIO_URL_TTL_MS = 30 * 60 * 1000;

@Injectable()
export class LecturesService {
  private readonly logger = new Logger(LecturesService.name);
  private readonly maxUploadBytes: number;
  private readonly allowedOrigins: string[];

  constructor(
    private readonly lectures: LecturesRepository,
    private readonly storage: StorageService,
    private readonly processing: LectureProcessingService,
    config: ConfigService<Env, true>,
  ) {
    this.maxUploadBytes = config.get('MAX_UPLOAD_BYTES', { infer: true });
    this.allowedOrigins = config.get('CORS_ORIGINS', { infer: true });
  }

  /**
   * Początek uploadu (docs/flow/upload.md): dokument wykładu + sesja resumable w Cloud Storage.
   * Przeglądarka wysyła potem audio prosto do GCS, z pominięciem API (decyzja 018).
   */
  async create(ownerUid: string, input: CreateLecture, requestOrigin?: string): Promise<CreatedLecture> {
    const id = this.lectures.newId();
    const path = storagePaths.recording(ownerUid, id);
    // Origin tylko z listy CORS_ORIGINS: GCS zwróci nagłówki CORS dokładnie dla niego.
    const origin = requestOrigin && this.allowedOrigins.includes(requestOrigin) ? requestOrigin : undefined;
    // Najpierw sesja: gdy GCS odmówi, nie zostaje dokument bez sesji.
    const sessionUrl = await this.storage.createUploadSession(path, input.contentType, origin);

    const now = Timestamp.now();
    const doc: LectureDoc = {
      ownerUid,
      title: input.title,
      status: 'created',
      audio: { path, contentType: input.contentType },
      createdAt: now,
      updatedAt: now,
    };
    await this.lectures.create(id, doc);
    this.logger.log('Utworzono wykład i sesję uploadu', { lectureId: id, contentType: input.contentType });

    return { lecture: toLectureResponse(id, doc), upload: { sessionUrl } };
  }

  async list(ownerUid: string): Promise<LectureResponse[]> {
    const rows = await this.lectures.listByOwner(ownerUid);
    return rows.map(({ id, doc }) => toLectureResponse(id, doc));
  }

  async get(ownerUid: string, id: string): Promise<LectureResponse> {
    return toLectureResponse(id, await this.getOwned(ownerUid, id));
  }

  async update(ownerUid: string, id: string, input: UpdateLecture): Promise<LectureResponse> {
    const doc = await this.getOwned(ownerUid, id);
    const changes: Partial<Pick<LectureDoc, 'title' | 'subject'>> & { updatedAt: Timestamp } = {
      updatedAt: Timestamp.now(),
    };
    if (input.title !== undefined) changes.title = input.title;
    if (input.subject !== undefined) changes.subject = input.subject;
    await this.lectures.update(id, changes);
    return toLectureResponse(id, { ...doc, ...changes });
  }

  /**
   * Podpisany URL V4 do odczytu nagrania prosto z GCS (decyzja 022). Krótko ważny,
   * nie trafia do logów ani do Firestore. Przeglądarka odtwarza go zwykłym <audio src>.
   */
  async getAudioUrl(ownerUid: string, id: string): Promise<AudioUrl> {
    const doc = await this.getOwned(ownerUid, id);
    if (!doc.audio.uploadedAt) throw new ConflictException('Nagranie nie zostało jeszcze wysłane');
    const expires = Date.now() + AUDIO_URL_TTL_MS;
    const url = await this.storage.createReadUrl(doc.audio.path, expires);
    return { url, expiresAt: new Date(expires).toISOString() };
  }

  /**
   * Przeglądarka zamknęła sesję resumable, więc obiekt powinien być w buckecie.
   * Potwierdzamy plik i od razu uruchamiamy transkrypcję. Idempotentne: front ponawia to
   * wywołanie, więc gdy transkrypcja już trwa, zwracamy aktualny stan zamiast 409.
   */
  async completeUpload(ownerUid: string, id: string): Promise<LectureResponse> {
    const doc = await this.getOwned(ownerUid, id);
    if (doc.audio.uploadedAt && doc.status !== 'created') return toLectureResponse(id, doc);
    if (doc.status !== 'created') {
      throw new ConflictException('Nagranie tego wykładu jest już przetwarzane');
    }

    const info = await this.storage.getObjectInfo(doc.audio.path);
    if (!info) throw new BadRequestException('Upload not finished');
    if (info.sizeBytes > this.maxUploadBytes) {
      await this.storage.deleteObject(doc.audio.path);
      throw new PayloadTooLargeException(`Plik większy niż ${this.maxUploadBytes} bajtów`);
    }

    const now = Timestamp.now();
    await this.lectures.update(id, {
      'audio.sizeBytes': info.sizeBytes,
      'audio.uploadedAt': now,
      updatedAt: now,
    });
    this.logger.log('Nagranie w buckecie', { lectureId: id, sizeBytes: info.sizeBytes });
    const started = await this.processing.startTranscription(id);
    if (!started) throw new NotFoundException('Lecture not found');
    return toLectureResponse(id, started);
  }

  /** Polling (docs/flow/transcript.md): front woła co kilka sekund, dopóki status to `transcribing` albo `summarizing` (decyzja 012). */
  async refresh(ownerUid: string, id: string): Promise<LectureResponse> {
    const doc = await this.getOwned(ownerUid, id);
    return toLectureResponse(id, await this.processing.advance(id, doc));
  }

  /**
   * Ponowienie etapu, który się nie udał albo nie ruszył:
   * - transkrypcja: po błędzie, gdy upload jest potwierdzony, a start się nie odbył, albo gdy wisi
   *   w `transcribing` ponad godzinę;
   * - podsumowanie: po błędzie albo gdy utknęło.
   * Podsumowanie liczy się w tym żądaniu, więc odpowiedź może przyjść po kilkunastu sekundach.
   */
  async retry(ownerUid: string, id: string): Promise<LectureResponse> {
    const doc = await this.getOwned(ownerUid, id);
    let result: LectureDoc | null;
    if (canStartTranscription(doc)) result = await this.processing.startTranscription(id);
    else if (canStartSummary(doc)) result = await this.processing.startSummary(id);
    else throw new ConflictException('Tego wykładu nie da się teraz przetworzyć ponownie');
    if (!result) throw new NotFoundException('Lecture not found');
    return toLectureResponse(id, result);
  }

  /** Treść podsumowania Gemini (decyzja 024). */
  async getSummary(ownerUid: string, id: string): Promise<LectureSummary> {
    const doc = await this.getOwned(ownerUid, id);
    if (!doc.summary?.content) throw new ConflictException('Podsumowanie nie jest jeszcze gotowe');
    return doc.summary.content;
  }

  /**
   * Tekst transkrypcji z `transcripts/{uid}/{id}.txt` i akapity z czasem z `.segments.json`
   * (decyzja 027; `null`, gdy ich nie ma). Nie trzymamy ich w Firestore.
   */
  async getTranscript(
    ownerUid: string,
    id: string,
  ): Promise<{ text: string; segments: TranscriptSegment[] | null }> {
    const doc = await this.getOwned(ownerUid, id);
    const path = doc.transcription?.transcriptPath;
    if (!path) throw new ConflictException('Transkrypcja nie jest jeszcze gotowa');
    const segmentsPath = doc.transcription?.segmentsPath;
    const [text, segments] = await Promise.all([
      this.storage.readText(path),
      segmentsPath ? this.readSegments(id, segmentsPath) : null,
    ]);
    return { text, segments };
  }

  /** Nieczytelny plik z akapitami nie może zablokować samego tekstu. */
  private async readSegments(id: string, path: string): Promise<TranscriptSegment[] | null> {
    try {
      return JSON.parse(await this.storage.readText(path)) as TranscriptSegment[];
    } catch (error) {
      this.logger.error('Nie udało się odczytać akapitów', { lectureId: id, error: String(error) });
      return null;
    }
  }

  /** Usuwa obiekty wykładu z bucketu, potem dokument (także porzucone w `created`, decyzja 019). */
  async remove(ownerUid: string, id: string): Promise<void> {
    await this.getOwned(ownerUid, id);
    for (const prefix of storagePaths.lecturePrefixes(ownerUid, id)) {
      await this.storage.deletePrefix(prefix);
    }
    await this.lectures.delete(id);
  }

  /** Brak albo cudzy wykład to 404, nie 403, żeby nie zdradzać, że istnieje. */
  private async getOwned(ownerUid: string, id: string): Promise<LectureDoc> {
    const doc = await this.lectures.get(id);
    if (!doc || doc.ownerUid !== ownerUid) throw new NotFoundException('Lecture not found');
    return doc;
  }
}
