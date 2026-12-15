import { db, createId } from './database';
import type { Gender, Person, Union, UnionType } from '../types/family';

export type RelationKind = 'parent' | 'spouse' | 'child' | 'sibling';

export interface NewPersonDraft {
  firstName: string;
  lastName: string;
  patronymic?: string;
  birthLastName?: string;
  gender: Gender;
  isLiving?: boolean;
  birthYear?: number;
  birthPlace?: string;
  note?: string;
}

export interface RelationOptions {
  unionId?: string;
  unionType?: UnionType;
  addToExistingUnionId?: string;
  /** For relation === 'parent': existing parent union ID to join as 2nd (or 3rd) partner, or 'new' */
  parentUnionId?: string;
  /** For relation === 'parent': sibling IDs who should ALSO share this parent */
  sharedSiblingIds?: string[];
}

function buildPersonRecord(draft: NewPersonDraft): Person {
  const now = Date.now();
  return {
    id: createId('p'),
    firstName: draft.firstName.trim() || 'Имя',
    lastName: draft.lastName.trim(),
    patronymic: (draft.patronymic ?? '').trim(),
    birthLastName: (draft.birthLastName ?? '').trim(),
    gender: draft.gender,
    isLiving: draft.isLiving ?? true,
    birthDate: draft.birthYear ? { qualifier: 'exact', year: draft.birthYear } : undefined,
    birthPlace: (draft.birthPlace ?? '').trim(),
    deathPlace: '',
    note: (draft.note ?? '').trim(),
    biography: '',
    createdAt: now,
    updatedAt: now,
  };
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

/**
 * Adds a brand-new person linked to targetPersonId.
 * Smartly handles shared parents across siblings, single-parent union merging,
 * multiple spouses/wives, and separate marriages.
 */
export async function addNewRelative(
  targetPersonId: string,
  relation: RelationKind,
  draft: NewPersonDraft,
  options?: RelationOptions
): Promise<Person> {
  const newPerson = buildPersonRecord(draft);
  const now = Date.now();

  await db.transaction('rw', db.people, db.unions, async () => {
    await db.people.add(newPerson);

    if (relation === 'spouse') {
      if (options?.addToExistingUnionId) {
        const existing = await db.unions.get(options.addToExistingUnionId);
        if (existing && !existing.partnerIds.includes(newPerson.id)) {
          await db.unions.update(existing.id, {
            partnerIds: [...existing.partnerIds, newPerson.id],
            type:
              existing.partnerIds.length === 1 && existing.type === 'other'
                ? options.unionType ?? 'marriage'
                : existing.type,
            updatedAt: now,
          });
          return;
        }
      }

      // Auto-merge into a single-parent union if user didn't explicitly ask for a separate one
      const union: Union = {
        id: createId('u'),
        partnerIds: [targetPersonId, newPerson.id],
        childIds: [],
        type: options?.unionType ?? 'marriage',
        place: '',
        notes: '',
        createdAt: now,
        updatedAt: now,
      };
      await db.unions.add(union);
    } else if (relation === 'child') {
      if (options?.unionId) {
        const union = await db.unions.get(options.unionId);
        if (union) {
          await db.unions.update(union.id, {
            childIds: uniqueIds([...union.childIds, newPerson.id]),
            updatedAt: now,
          });
          return;
        }
      }
      const existingUnions = await db.unions.where('partnerIds').equals(targetPersonId).toArray();
      if (existingUnions.length === 1) {
        await db.unions.update(existingUnions[0].id, {
          childIds: uniqueIds([...existingUnions[0].childIds, newPerson.id]),
          updatedAt: now,
        });
      } else {
        await db.unions.add({
          id: createId('u'),
          partnerIds: [targetPersonId],
          childIds: [newPerson.id],
          type: 'other',
          place: '',
          notes: '',
          createdAt: now,
          updatedAt: now,
        });
      }
    } else if (relation === 'parent') {
      const childSet = uniqueIds([targetPersonId, ...(options?.sharedSiblingIds ?? [])]);
      const parentUnions = await db.unions.where('childIds').equals(targetPersonId).toArray();

      // 1. Explicit target union chosen (e.g. joining existing single parent [Адриан] -> [Кристиан, Вова])
      if (options?.parentUnionId && options.parentUnionId !== 'new') {
        const u = await db.unions.get(options.parentUnionId);
        if (u) {
          await db.unions.update(u.id, {
            partnerIds: uniqueIds([...u.partnerIds, newPerson.id]),
            childIds: uniqueIds([...u.childIds, ...childSet]),
            type: u.type === 'other' ? options.unionType ?? 'marriage' : u.type,
            updatedAt: now,
          });
          return;
        }
      }

      // 2. Default smart behavior if no explicit 'new' was forced: join any 1-partner parent union
      if (options?.parentUnionId !== 'new') {
        const singleParentUnion = parentUnions.find((u) => u.partnerIds.length === 1);
        if (singleParentUnion) {
          await db.unions.update(singleParentUnion.id, {
            partnerIds: uniqueIds([...singleParentUnion.partnerIds, newPerson.id]),
            childIds: uniqueIds([...singleParentUnion.childIds, ...childSet]),
            type: singleParentUnion.type === 'other' ? 'marriage' : singleParentUnion.type,
            updatedAt: now,
          });
          return;
        }
      }

      // 3. Otherwise create a new parent union including target AND all selected siblings!
      await db.unions.add({
        id: createId('u'),
        partnerIds: [newPerson.id],
        childIds: childSet,
        type: 'marriage',
        place: '',
        notes: '',
        createdAt: now,
        updatedAt: now,
      });
    } else if (relation === 'sibling') {
      const parentUnions = await db.unions.where('childIds').equals(targetPersonId).toArray();
      if (parentUnions.length > 0) {
        const u = parentUnions[0];
        await db.unions.update(u.id, {
          childIds: uniqueIds([...u.childIds, newPerson.id]),
          updatedAt: now,
        });
      } else {
        const placeholderParent: Person = {
          id: createId('p'),
          firstName: 'Неизвестный',
          lastName: draft.lastName.trim(),
          patronymic: '',
          birthLastName: '',
          gender: 'U',
          isLiving: false,
          birthPlace: '',
          deathPlace: '',
          note: 'Автоматически создан для связи братьев/сестёр (можно переименовать)',
          biography: '',
          createdAt: now,
          updatedAt: now,
        };
        await db.people.add(placeholderParent);
        await db.unions.add({
          id: createId('u'),
          partnerIds: [placeholderParent.id],
          childIds: [targetPersonId, newPerson.id],
          type: 'other',
          place: '',
          notes: '',
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  });

  return newPerson;
}

/**
 * Links two ALREADY-EXISTING people in the tree:
 * - As spouses (including merging into a single-parent union with children!)
 * - As parent (including sharing across selected siblings!)
 * - As child of a person or specific union
 */
export async function linkExistingPeople(
  sourceId: string,
  targetExistingId: string,
  relation: 'spouse' | 'child' | 'parent',
  options?: RelationOptions
): Promise<void> {
  if (sourceId === targetExistingId) return;
  const now = Date.now();

  await db.transaction('rw', db.unions, async () => {
    if (relation === 'spouse') {
      if (options?.addToExistingUnionId) {
        const u = await db.unions.get(options.addToExistingUnionId);
        if (u && !u.partnerIds.includes(targetExistingId)) {
          await db.unions.update(u.id, {
            partnerIds: [...u.partnerIds, targetExistingId],
            type:
              u.partnerIds.length === 1 && u.type === 'other'
                ? options.unionType ?? 'marriage'
                : u.type,
            updatedAt: now,
          });
          return;
        }
      }

      const existing = await db.unions.where('partnerIds').equals(sourceId).toArray();
      const dup = existing.find(
        (u) => u.partnerIds.length === 2 && u.partnerIds.includes(targetExistingId)
      );
      if (dup) {
        await db.unions.update(dup.id, {
          type: options?.unionType ?? dup.type,
          updatedAt: now,
        });
        return;
      }

      await db.unions.add({
        id: createId('u'),
        partnerIds: [sourceId, targetExistingId],
        childIds: [],
        type: options?.unionType ?? 'marriage',
        place: '',
        notes: '',
        createdAt: now,
        updatedAt: now,
      });
    } else if (relation === 'child') {
      if (options?.unionId) {
        const u = await db.unions.get(options.unionId);
        if (u && !u.childIds.includes(targetExistingId)) {
          await db.unions.update(u.id, {
            childIds: [...u.childIds, targetExistingId],
            updatedAt: now,
          });
          return;
        }
      }
      const partnerUnions = await db.unions.where('partnerIds').equals(sourceId).toArray();
      if (partnerUnions.length > 0) {
        const u = partnerUnions[0];
        if (!u.childIds.includes(targetExistingId)) {
          await db.unions.update(u.id, {
            childIds: [...u.childIds, targetExistingId],
            updatedAt: now,
          });
        }
      } else {
        await db.unions.add({
          id: createId('u'),
          partnerIds: [sourceId],
          childIds: [targetExistingId],
          type: 'other',
          place: '',
          notes: '',
          createdAt: now,
          updatedAt: now,
        });
      }
    } else if (relation === 'parent') {
      const childSet = uniqueIds([sourceId, ...(options?.sharedSiblingIds ?? [])]);
      const childUnions = await db.unions.where('childIds').equals(sourceId).toArray();

      if (options?.parentUnionId && options.parentUnionId !== 'new') {
        const u = await db.unions.get(options.parentUnionId);
        if (u) {
          await db.unions.update(u.id, {
            partnerIds: uniqueIds([...u.partnerIds, targetExistingId]),
            childIds: uniqueIds([...u.childIds, ...childSet]),
            type: u.type === 'other' ? 'marriage' : u.type,
            updatedAt: now,
          });
          return;
        }
      }

      if (options?.parentUnionId !== 'new') {
        const singleParentUnion = childUnions.find((u) => u.partnerIds.length === 1);
        if (singleParentUnion) {
          // If the two parents ALSO have an empty childless marriage union, merge and remove the empty duplicate!
          const existingParentId = singleParentUnion.partnerIds[0];
          const allTargetUnions = await db.unions.where('partnerIds').equals(targetExistingId).toArray();
          const emptyPairUnion = allTargetUnions.find(
            (u) =>
              u.id !== singleParentUnion.id &&
              u.childIds.length === 0 &&
              u.partnerIds.length === 2 &&
              u.partnerIds.includes(existingParentId)
          );
          await db.unions.update(singleParentUnion.id, {
            partnerIds: uniqueIds([...singleParentUnion.partnerIds, targetExistingId]),
            childIds: uniqueIds([...singleParentUnion.childIds, ...childSet]),
            type: emptyPairUnion?.type ?? (singleParentUnion.type === 'other' ? 'marriage' : singleParentUnion.type),
            updatedAt: now,
          });
          if (emptyPairUnion) {
            await db.unions.delete(emptyPairUnion.id);
          }
          return;
        }
      }

      // Check if targetExistingId already has a union with one of sourceId's parents
      const existingParents = new Set(childUnions.flatMap((u) => u.partnerIds));
      const candidateUnions = await db.unions.where('partnerIds').equals(targetExistingId).toArray();
      const matchingPair = candidateUnions.find((u) =>
        u.partnerIds.some((pid) => existingParents.has(pid))
      );
      if (matchingPair && options?.parentUnionId !== 'new') {
        await db.unions.update(matchingPair.id, {
          childIds: uniqueIds([...matchingPair.childIds, ...childSet]),
          updatedAt: now,
        });
        return;
      }

      await db.unions.add({
        id: createId('u'),
        partnerIds: [targetExistingId],
        childIds: childSet,
        type: 'marriage',
        place: '',
        notes: '',
        createdAt: now,
        updatedAt: now,
      });
    }
  });
}

/** Attaches an existing person as a child of a specific union */
export async function attachChildToUnion(unionId: string, childId: string): Promise<void> {
  const u = await db.unions.get(unionId);
  if (!u || u.partnerIds.includes(childId) || u.childIds.includes(childId)) return;
  await db.unions.update(unionId, {
    childIds: [...u.childIds, childId],
    updatedAt: Date.now(),
  });
}

/** Detaches a child from a specific union (cleans up empty single-parent unions) */
export async function detachChildFromUnion(unionId: string, childId: string): Promise<void> {
  const u = await db.unions.get(unionId);
  if (!u) return;
  const nextChildren = u.childIds.filter((id) => id !== childId);
  if (u.partnerIds.length <= 1 && nextChildren.length === 0) {
    await db.unions.delete(unionId);
  } else {
    await db.unions.update(unionId, {
      childIds: nextChildren,
      updatedAt: Date.now(),
    });
  }
}

/** Removes a partner from a union (or deletes the union if empty) */
export async function removePartnerFromUnion(unionId: string, partnerId: string): Promise<void> {
  const u = await db.unions.get(unionId);
  if (!u) return;
  const nextPartners = u.partnerIds.filter((id) => id !== partnerId);
  if (nextPartners.length === 0 || (nextPartners.length === 1 && u.childIds.length === 0)) {
    await db.unions.delete(unionId);
  } else {
    await db.unions.update(unionId, {
      partnerIds: nextPartners,
      updatedAt: Date.now(),
    });
  }
}

export async function deletePersonAndCleanUnions(personId: string): Promise<void> {
  await db.transaction('rw', db.people, db.unions, db.events, db.media, async () => {
    await db.people.delete(personId);

    const allUnions = await db.unions.toArray();
    for (const u of allUnions) {
      const nextPartners = u.partnerIds.filter((id) => id !== personId);
      const nextChildren = u.childIds.filter((id) => id !== personId);
      if (nextPartners.length === 0 || (nextPartners.length === 1 && nextChildren.length === 0)) {
        await db.unions.delete(u.id);
      } else if (
        nextPartners.length !== u.partnerIds.length ||
        nextChildren.length !== u.childIds.length
      ) {
        await db.unions.update(u.id, {
          partnerIds: nextPartners,
          childIds: nextChildren,
          updatedAt: Date.now(),
        });
      }
    }

    await db.events.where('personId').equals(personId).delete();

    const taggedMedia = await db.media.where('personIds').equals(personId).toArray();
    for (const m of taggedMedia) {
      const nextIds = m.personIds.filter((id) => id !== personId);
      if (nextIds.length === 0) {
        await db.media.delete(m.id);
      } else {
        await db.media.update(m.id, { personIds: nextIds });
      }
    }
  });
}

export async function setFocalPerson(personId: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.people, db.meta, async () => {
    const all = await db.people.toArray();
    for (const p of all) {
      if (p.isRoot && p.id !== personId) {
        await db.people.update(p.id, { isRoot: false });
      }
    }
    await db.people.update(personId, { isRoot: true, updatedAt: now });
    await db.meta.put({
      id: 'main',
      title: 'Семейное древо',
      focalPersonId: personId,
      updatedAt: now,
    });
  });
}

export async function loadDemoFamily(): Promise<string> {
  const now = Date.now();
  const mk = (
    id: string,
    lastName: string,
    firstName: string,
    patronymic: string,
    gender: Gender,
    year: number,
    isLiving: boolean,
    birthPlace: string,
    note = '',
    birthLastName = '',
    isRoot = false
  ): Person => ({
    id,
    lastName,
    firstName,
    patronymic,
    birthLastName: birthLastName || lastName,
    gender,
    isLiving,
    birthDate: { qualifier: 'exact', year },
    deathDate: isLiving ? undefined : { qualifier: 'exact', year: year + 74 },
    birthPlace,
    deathPlace: '',
    note,
    biography: '',
    isRoot,
    createdAt: now,
    updatedAt: now,
  });

  const people: Person[] = [
    mk('p_gf', 'Соколов', 'Александр', 'Петрович', 'M', 1948, true, 'Воронеж', 'Родной дедушка'),
    mk('p_gm1', 'Соколова', 'Мария', 'Ивановна', 'F', 1950, false, 'Курск', 'Первая супруга', 'Морозова'),
    mk('p_gm2', 'Соколова', 'Елена', 'Сергеевна', 'F', 1955, true, 'Воронеж', 'Вторая супруга', 'Орлова'),
    mk('p_dad', 'Соколов', 'Дмитрий', 'Александрович', 'M', 1974, true, 'Воронеж', 'Отец'),
    mk('p_mom', 'Соколова', 'Ольга', 'Викторовна', 'F', 1976, true, 'Самара', 'Мать', 'Волкова'),
    mk('p_uncle', 'Соколов', 'Игорь', 'Александрович', 'M', 1982, true, 'Воронеж', 'Дядя (от второго брака)'),
    mk('p_me', 'Соколов', 'Алексей', 'Дмитриевич', 'M', 2002, true, 'Москва', 'Главная персона', '', true),
    mk('p_sis', 'Соколова', 'Анна', 'Дмитриевна', 'F', 2005, true, 'Москва', 'Сестра'),
  ];

  const unions: Union[] = [
    {
      id: 'u_1',
      partnerIds: ['p_gf', 'p_gm1'],
      childIds: ['p_dad'],
      type: 'widowed',
      startDate: { qualifier: 'exact', year: 1972 },
      place: 'Воронеж',
      notes: '',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'u_2',
      partnerIds: ['p_gf', 'p_gm2'],
      childIds: ['p_uncle'],
      type: 'marriage',
      startDate: { qualifier: 'exact', year: 1980 },
      place: 'Воронеж',
      notes: 'Второй брак',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'u_3',
      partnerIds: ['p_dad', 'p_mom'],
      childIds: ['p_me', 'p_sis'],
      type: 'marriage',
      startDate: { qualifier: 'exact', year: 2000 },
      place: 'Москва',
      notes: '',
      createdAt: now,
      updatedAt: now,
    },
  ];

  await db.transaction('rw', db.people, db.unions, db.events, db.media, db.meta, async () => {
    await db.people.clear();
    await db.unions.clear();
    await db.events.clear();
    await db.media.clear();
    await db.people.bulkAdd(people);
    await db.unions.bulkAdd(unions);
    await db.meta.put({
      id: 'main',
      title: 'Древо семьи Соколовых',
      focalPersonId: 'p_me',
      updatedAt: now,
    });
  });

  return 'p_me';
}
