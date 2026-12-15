import Dexie, { type EntityTable } from 'dexie';
import type {
  LifeEvent,
  MediaBlobRecord,
  MediaItem,
  Person,
  TreeMeta,
  Union,
} from '../types/family';

class FamilyArchiveDB extends Dexie {
  people!: EntityTable<Person, 'id'>;
  unions!: EntityTable<Union, 'id'>;
  events!: EntityTable<LifeEvent, 'id'>;
  media!: EntityTable<MediaItem, 'id'>;
  mediaBlobs!: EntityTable<MediaBlobRecord, 'id'>;
  meta!: EntityTable<TreeMeta, 'id'>;

  constructor() {
    super('DrevoFamilyArchiveDB');

    this.version(1).stores({
      people: 'id, lastName, firstName, isRoot, updatedAt',
      unions: 'id, *partnerIds, *childIds, type',
      events: 'id, personId, category, createdAt',
      media: 'id, *personIds, kind, createdAt',
      meta: 'id',
    });

    // Version 2: Separate binary blobs & lightweight thumbnails from metadata table
    // so loading the tree keeps JS heap RAM minimal even with gigabytes of local media.
    this.version(2)
      .stores({
        people: 'id, lastName, firstName, isRoot, updatedAt',
        unions: 'id, *partnerIds, *childIds, type',
        events: 'id, personId, category, createdAt',
        media: 'id, *personIds, kind, createdAt',
        mediaBlobs: 'id',
        meta: 'id',
      })
      .upgrade(async (tx) => {
        const mediaTable = tx.table('media');
        const blobsTable = tx.table('mediaBlobs');
        const existing = await mediaTable.toArray();
        for (const item of existing as Array<MediaItem & { blob?: Blob }>) {
          if (item.blob instanceof Blob) {
            await blobsTable.put({ id: item.id, blob: item.blob });
            const { blob: _removed, ...metaOnly } = item;
            await mediaTable.put(metaOnly);
          }
        }
      });
  }
}

export const db = new FamilyArchiveDB();

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

let initialTreePromise: Promise<Person> | null = null;

export function ensureInitialTree(): Promise<Person> {
  if (!initialTreePromise) {
    initialTreePromise = db
      .transaction('rw', db.people, db.meta, async () => {
        const count = await db.people.count();
        if (count > 0) {
          const root =
            (await db.people.filter((p) => Boolean(p.isRoot)).first()) ??
            (await db.people.toCollection().first());
          if (root) return root;
        }

        const now = Date.now();
        const me: Person = {
          id: createId('p'),
          lastName: 'Фамилия',
          firstName: 'Я',
          patronymic: '',
          birthLastName: '',
          gender: 'M',
          isLiving: true,
          birthPlace: '',
          deathPlace: '',
          note: 'Главная персона древа',
          biography: '',
          isRoot: true,
          createdAt: now,
          updatedAt: now,
        };

        await db.people.add(me);
        await db.meta.put({
          id: 'main',
          title: 'Семейное древо',
          focalPersonId: me.id,
          updatedAt: now,
        });
        return me;
      })
      .finally(() => {
        initialTreePromise = null;
      });
  }
  return initialTreePromise;
}
