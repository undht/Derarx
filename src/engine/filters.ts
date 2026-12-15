import type { BloodlineFilter, Person, Union, ViewFilters } from '../types/family';
import { buildGraphIndex, type GraphIndex } from './kinship';

export interface FilterCounts {
  all: number;
  blood_with_partners: number;
  blood_only: number;
  direct_with_partners: number;
}

/** Computes generation distance (signed) from focal person using O(V+E) BFS */
export function computeGenerations(
  people: Person[],
  index: GraphIndex,
  focalId: string | null
): Map<string, number> {
  const gen = new Map<string, number>();

  const bfsFrom = (startId: string, startGen: number) => {
    const qIds: string[] = [startId];
    const qGens: number[] = [startGen];
    gen.set(startId, startGen);
    let head = 0;

    while (head < qIds.length) {
      const id = qIds[head];
      const g = qGens[head];
      head++;

      for (const sid of index.partnersOf.get(id) ?? []) {
        if (!gen.has(sid)) {
          gen.set(sid, g);
          qIds.push(sid);
          qGens.push(g);
        }
      }
      for (const pid of index.parentsOf.get(id) ?? []) {
        if (!gen.has(pid)) {
          gen.set(pid, g - 1);
          qIds.push(pid);
          qGens.push(g - 1);
        }
      }
      for (const cid of index.childrenOf.get(id) ?? []) {
        if (!gen.has(cid)) {
          gen.set(cid, g + 1);
          qIds.push(cid);
          qGens.push(g + 1);
        }
      }
    }
  };

  if (focalId && index.peopleMap.has(focalId)) {
    bfsFrom(focalId, 0);
  }

  for (const p of people) {
    if (!gen.has(p.id)) {
      bfsFrom(p.id, 0);
    }
  }

  return gen;
}

function getAncestors(index: GraphIndex, startId: string): Set<string> {
  const res = new Set<string>([startId]);
  const q: string[] = [startId];
  let head = 0;
  while (head < q.length) {
    const id = q[head++];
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
  const q: string[] = [startId];
  let head = 0;
  while (head < q.length) {
    const id = q[head++];
    for (const cid of index.childrenOf.get(id) ?? []) {
      if (!res.has(cid)) {
        res.add(cid);
        q.push(cid);
      }
    }
  }
  return res;
}

function computeBloodlineSets(
  people: Person[],
  index: GraphIndex,
  effectiveFocal: string
) {
  const anc = getAncestors(index, effectiveFocal);
  const desc = getDescendants(index, effectiveFocal);

  const directWithPartners = new Set<string>([...anc, ...desc]);
  for (const id of [...directWithPartners]) {
    for (const sid of index.partnersOf.get(id) ?? []) {
      directWithPartners.add(sid);
    }
  }

  // Blood relatives = all descendants reachable from any ancestor of focal person
  const bloodOnly = new Set<string>();
  const q: string[] = [];
  for (const a of anc) {
    if (!bloodOnly.has(a)) {
      bloodOnly.add(a);
      q.push(a);
    }
  }
  let head = 0;
  while (head < q.length) {
    const curr = q[head++];
    for (const cid of index.childrenOf.get(curr) ?? []) {
      if (!bloodOnly.has(cid)) {
        bloodOnly.add(cid);
        q.push(cid);
      }
    }
  }

  const bloodWithPartners = new Set<string>(bloodOnly);
  for (const id of bloodOnly) {
    for (const sid of index.partnersOf.get(id) ?? []) {
      bloodWithPartners.add(sid);
    }
  }

  const all = new Set<string>(people.map((p) => p.id));

  return { all, bloodOnly, bloodWithPartners, directWithPartners };
}

function resolveEffectiveFocal(
  people: Person[],
  index: GraphIndex,
  focalId: string | null
): string | null {
  return (
    (focalId && index.peopleMap.has(focalId)
      ? focalId
      : people.find((p) => p.isRoot)?.id ?? people[0]?.id) ?? null
  );
}

export function getVisiblePersonIds(
  people: Person[],
  unions: Union[],
  focalId: string | null,
  bloodline: BloodlineFilter,
  maxGenerations: number,
  prebuiltIndex?: GraphIndex
): Set<string> {
  const index = prebuiltIndex ?? buildGraphIndex(people, unions);
  const effectiveFocal = resolveEffectiveFocal(people, index, focalId);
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
  } else {
    const sets = computeBloodlineSets(people, index, effectiveFocal);
    baseSet =
      bloodline === 'blood_only'
        ? sets.bloodOnly
        : bloodline === 'blood_with_partners'
          ? sets.bloodWithPartners
          : sets.directWithPartners;
  }

  const filtered = new Set<string>();
  for (const id of baseSet) {
    if (withinGen(id)) filtered.add(id);
  }
  filtered.add(effectiveFocal);
  return filtered;
}

/**
 * Computes all 4 bloodline filter counts in ONE shared graph/BFS pass.
 */
export function computeFilterCounts(
  people: Person[],
  unions: Union[],
  filters: ViewFilters,
  prebuiltIndex?: GraphIndex
): FilterCounts {
  const index = prebuiltIndex ?? buildGraphIndex(people, unions);
  const effectiveFocal = resolveEffectiveFocal(people, index, filters.focalPersonId);
  if (!effectiveFocal) {
    return { all: 0, blood_with_partners: 0, blood_only: 0, direct_with_partners: 0 };
  }

  const gens = computeGenerations(people, index, effectiveFocal);
  const sets = computeBloodlineSets(people, index, effectiveFocal);
  const countWithin = (set: Set<string>) => {
    if (filters.maxGenerations >= 7) return set.size;
    let count = 0;
    let hasFocal = false;
    for (const id of set) {
      if (id === effectiveFocal) {
        hasFocal = true;
        count++;
      } else if (Math.abs(gens.get(id) ?? 0) <= filters.maxGenerations) {
        count++;
      }
    }
    return hasFocal ? count : count + 1;
  };

  return {
    all: countWithin(sets.all),
    blood_with_partners: countWithin(sets.bloodWithPartners),
    blood_only: countWithin(sets.bloodOnly),
    direct_with_partners: countWithin(sets.directWithPartners),
  };
}
