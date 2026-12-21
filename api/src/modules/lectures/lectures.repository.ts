import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CollectionReference, Firestore, UpdateData } from 'firebase-admin/firestore';

import { FIRESTORE } from '../../common/firebase/firebase.module.js';
import type { LectureDoc } from './lecture.types.js';

/** Zapytania do kolekcji `lectures` w Firestore. Reguł nie ma po co sprawdzać: Admin SDK je omija. */
@Injectable()
export class LecturesRepository {
  private readonly collection: CollectionReference<LectureDoc>;

  constructor(@Inject(FIRESTORE) private readonly db: Firestore) {
    this.collection = db.collection('lectures') as CollectionReference<LectureDoc>;
  }

  /** Nowe id bez zapisu, żeby użyć go w ścieżce obiektu przed utworzeniem dokumentu. */
  newId(): string {
    return this.collection.doc().id;
  }

  async create(id: string, doc: LectureDoc): Promise<void> {
    // create() zamiast set(): nie nadpisze istniejącego dokumentu.
    await this.collection.doc(id).create(doc);
  }

  async get(id: string): Promise<LectureDoc | null> {
    const snapshot = await this.collection.doc(id).get();
    return snapshot.exists ? (snapshot.data() ?? null) : null;
  }

  /** Najnowsze wykłady użytkownika. Wymaga indeksu ownerUid ASC + createdAt DESC (firestore.indexes.json). */
  async listByOwner(ownerUid: string, limit = 50): Promise<Array<{ id: string; doc: LectureDoc }>> {
    const snapshot = await this.collection
      .where('ownerUid', '==', ownerUid)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    return snapshot.docs.map((d) => ({ id: d.id, doc: d.data() }));
  }

  async update(id: string, data: UpdateData<LectureDoc>): Promise<void> {
    try {
      await this.collection.doc(id).update(data);
    } catch (error) {
      // Dokument usunięty między odczytem a zapisem (gRPC 5 = NOT_FOUND).
      if ((error as { code?: number }).code === 5) throw new NotFoundException('Lecture not found');
      throw error;
    }
  }

  /**
   * Odczyt i zapis w transakcji: `change` dostaje aktualny dokument i zwraca zmiany albo null
   * (nic nie zapisuj). Chroni przejścia statusów przed równoległymi żądaniami (decyzja 012).
   * `applied`: czy zmiany zapisano; `doc`: dokument sprzed zmian (null, gdy go nie ma).
   */
  async transition(
    id: string,
    change: (doc: LectureDoc) => UpdateData<LectureDoc> | null,
  ): Promise<{ doc: LectureDoc | null; applied: boolean }> {
    const ref = this.collection.doc(id);
    return this.db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      const doc = snapshot.data() ?? null;
      if (!doc) return { doc: null, applied: false };
      const changes = change(doc);
      if (changes) tx.update(ref, changes);
      return { doc, applied: changes !== null };
    });
  }

  async delete(id: string): Promise<void> {
    await this.collection.doc(id).delete();
  }
}
