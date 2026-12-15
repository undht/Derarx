import Dexie, { type EntityTable } from 'dexie';
import type {
  LifeEvent,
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
  }
}

export const db = new FamilyArchiveDB();

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function ensureInitialTree(): Promise<Person> {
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

  await db.transaction('rw', db.people, db.meta, async () => {
    await db.people.add(me);
    await db.meta.put({
      id: 'main',
      title: 'Семейное древо',
      focalPersonId: me.id,
      updatedAt: now,
    });
  });

  return me;
}
