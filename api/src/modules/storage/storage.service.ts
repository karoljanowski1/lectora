import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { App } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';

import type { Env } from '../../common/config/env.schema.js';
import { FIREBASE_APP } from '../../common/firebase/firebase.module.js';

export type ObjectInfo = { sizeBytes: number; contentType: string | null };

/**
 * Cloud Storage przez klienta @google-cloud/storage z firebase-admin (to samo ADC co Firestore).
 * Bucket nie jest podpięty pod Firebase Storage, dostęp daje wyłącznie IAM (decyzja 017).
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucket;

  constructor(@Inject(FIREBASE_APP) app: App, config: ConfigService<Env, true>) {
    this.bucket = getStorage(app).bucket(config.get('BUCKET', { infer: true }));
  }

  /**
   * Otwiera sesję wznawialnego uploadu (resumable upload) dla jednego obiektu (decyzja 018).
   * Zwrócony adres pozwala zapisać tylko ten obiekt i jest ważny 7 dni, więc nie logujemy go
   * ani nie zapisujemy w Firestore. `origin` sprawia, że GCS odpowiada na PUT-y z przeglądarki
   * z nagłówkami CORS dla tego originu.
   */
  async createUploadSession(path: string, contentType: string, origin?: string): Promise<string> {
    const [sessionUrl] = await this.bucket.file(path).createResumableUpload({
      origin,
      metadata: { contentType },
    });
    return sessionUrl;
  }

  /** Metadane obiektu albo null, gdy go nie ma (np. sesja uploadu niezamknięta). */
  async getObjectInfo(path: string): Promise<ObjectInfo | null> {
    const file = this.bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [metadata] = await file.getMetadata();
    return { sizeBytes: Number(metadata.size ?? 0), contentType: metadata.contentType ?? null };
  }

  /**
   * Podpisany URL V4 (GET) do jednego obiektu. Konto usługi nie ma klucza, więc biblioteka
   * podpisuje przez IAM Credentials API (`signBlob`): na Cloud Run jako lectora-api, lokalnie
   * przez ADC z impersonacją lectora-api (decyzja 022). Adresu nie logujemy.
   */
  async createReadUrl(path: string, expires: number): Promise<string> {
    try {
      const [url] = await this.bucket.file(path).getSignedUrl({ version: 'v4', action: 'read', expires });
      return url;
    } catch (error) {
      // Np. lokalne ADC zwykłego użytkownika ("Cannot sign data without client_email") albo
      // brak iam.serviceAccounts.signBlob dla konta usługi.
      this.logger.error('Nie udało się podpisać adresu do odczytu', error instanceof Error ? error.stack : error);
      throw new ServiceUnavailableException('Serwer nie może teraz podpisać adresu nagrania');
    }
  }

  /** `gs://bucket/ścieżka` dla obiektu w naszym buckecie (wejście i wyjście Speech-to-Text). */
  gsUri(path: string): string {
    return `gs://${this.bucket.name}/${path}`;
  }

  /** Ścieżka obiektu z `gs://` URI; null, gdy URI wskazuje inny bucket. */
  pathFromGsUri(uri: string): string | null {
    const prefix = `gs://${this.bucket.name}/`;
    return uri.startsWith(prefix) ? uri.slice(prefix.length) : null;
  }

  async readText(path: string): Promise<string> {
    const [buffer] = await this.bucket.file(path).download();
    return buffer.toString('utf8');
  }

  async writeText(path: string, text: string): Promise<void> {
    await this.bucket.file(path).save(text, { contentType: 'text/plain; charset=utf-8', resumable: false });
  }

  async writeJson(path: string, value: unknown): Promise<void> {
    await this.bucket.file(path).save(JSON.stringify(value), {
      contentType: 'application/json; charset=utf-8',
      resumable: false,
    });
  }

  /** Pobiera obiekt do pliku lokalnego (podział nagrania, decyzja 028). */
  async downloadFile(path: string, destination: string): Promise<void> {
    await this.bucket.file(path).download({ destination });
  }

  async uploadFile(source: string, path: string, contentType: string): Promise<void> {
    await this.bucket.upload(source, { destination: path, contentType, resumable: false });
  }

  async deleteObject(path: string): Promise<void> {
    await this.bucket.file(path).delete({ ignoreNotFound: true });
  }

  /** Usuwa wszystkie obiekty pod prefiksem (albo pojedynczy obiekt o tej nazwie). */
  async deletePrefix(prefix: string): Promise<void> {
    await this.bucket.deleteFiles({ prefix, force: true });
    this.logger.log('Usunięto obiekty', { prefix });
  }
}
