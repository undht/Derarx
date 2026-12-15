import type { BloodlineFilter, Person, Union, ViewFilters } from '../types/family';
import { buildGraphIndex, type GraphIndex } from './kinship';

export interface FilterCounts {
  all: number;
  blood_with_partners: number;
  blood_only: number;
  direct_with_partners: number;
}

/** Computes generation distance (signed) from focal person using BFS */
export function computeGenerations(
  people: Person[],
  index: GraphIndex,
  focalId: string | null
): Map<string, number> {
  const gen = new Map<string, number>();

  const bfsFrom = (startId: string, startGen: number) => {
    const queue: Array<{ id: string; g: number }> = [{ id: startId, g: startGen }];
    gen.set(startId, startGen);

    while (queue.length > 0) {
      const { id, g } = queue.shift()!;

      // Partners first (same generation)
      for (const sid of index.partnersOf.get(id) ?? []) {
        if (!gen.has(sid)) {
          gen.set(sid, g);
          queue.push({ id: sid, g });
        }
      }
      // Parents (generation - 1)
      for (const pid of index.parentsOf.get(id) ?? []) {
        if (!gen.has(pid)) {
          gen.set(pid, g - 1);
          queue.push({ id: pid, g: g - 1 });
        }
      }
      // Children (generation + 1)
      for (const cid of index.childrenOf.get(id) ?? []) {
        if (!gen.has(cid)) {
          gen.set(cid, g + 1);
          queue.push({ id: cid, g: g + 1 });
        }
      }
    }
  };

  if (focalId && index.peopleMap.has(focalId)) {
    bfsFrom(focalId, 0);
  }

  // Handle disconnected islands
  for (const p of people) {
    if (!gen.has(p.id)) {
      bfsFrom(p.id, 0);
    }
  }

  return gen;
}

function getAncestors(index: GraphIndex, startId: string): Set<string> {
  const res = new Set<string>([startId]);
  const q = [startId];
  while (q.length > 0) {
    const id = q.shift()!;
    for (const pid of index.parentsOf.get(id) ?? []) {
      if (!res.has(pid)) {
        res.add(pid);
        q.push(pid);
      }
    }
  }
  return res;
}

function getDescendants(index: GraphIndex, startId: string): Set<string> {
  const res = new Set<string>([startId]);
  const q = [startId];
  while (q.length > 0) {
    const id = q.shift()!;
    for (const cid of index.childrenOf.get(id) ?? []) {
      if (!res.has(cid)) {
        res.add(cid);
        q.push(cid);
      }
    }
  }
  return res;
}

export function getVisiblePersonIds(
  people: Person[],
  unions: Union[],
  focalId: string | null,
  bloodline: BloodlineFilter,
  maxGenerations: number
): Set<string> {
  const index = buildGraphIndex(people, unions);
  const effectiveFocal =
    (focalId && index.peopleMap.has(focalId) ? focalId : people.find((p) => p.isRoot)?.id ?? people[0]?.id) ??
    null;

  if (!effectiveFocal) return new Set();

  const gens = computeGenerations(people, index, effectiveFocal);
  const withinGen = (id: string) => {
    if (maxGenerations >= 7) return true;
    const g = gens.get(id) ?? 0;
    return Math.abs(g) <= maxGenerations;
  };

  let baseSet: Set<string>;

  if (bloodline === 'all') {
    baseSet = new Set(people.map((p) => p.id));
  } else if (bloodline === 'direct_with_partners') {
    const anc = getAncestors(index, effectiveFocal);
    const desc = getDescendants(index, effectiveFocal);
    baseSet = new Set<string>([...anc, ...desc]);
    for (const id of [...baseSet]) {
      for (const sid of index.partnersOf.get(id) ?? []) {
        baseSet.add(sid);
      }
    }
  } else {
    // Blood relatives = all descendants of all ancestors of focal person
    const anc = getAncestors(index, effectiveFocal);
    const blood = new Set<string>();
    for (const a of anc) {
      for (const d of getDescendants(index, a)) {
        blood.add(d);
      }
    }
    baseSet = new Set(blood);
    if (bloodline === 'blood_with_partners') {
      for (const id of [...blood]) {
        for (const sid of index.partnersOf.get(id) ?? []) {
          baseSet.add(sid);
        }
      }
    }
  }

  const filtered = new Set<string>();
  for (const id of baseSet) {
    if (withinGen(id)) filtered.add(id);
  }
  filtered.add(effectiveFocal);
  return filtered;
}

export function computeFilterCounts(
  people: Person[],
  unions: Union[],
  filters: ViewFilters
): FilterCounts {
  return {
    all: getVisiblePersonIds(people, unions, filters.focalPersonId, 'all', filters.maxGenerations).size,
    blood_with_partners: getVisiblePersonIds(
      people,
      unions,
      filters.focalPersonId,
      'blood_with_partners',
      filters.maxGenerations
    ).size,
    blood_only: getVisiblePersonIds(
      people,
      unions,
      filters.focalPersonId,
      'blood_only',
      filters.maxGenerations
    ).size,
    direct_with_partners: getVisiblePersonIds(
      people,
      unions,
      filters.focalPersonId,
      'direct_with_partners',
      filters.maxGenerations
    ).size,
  };
}
