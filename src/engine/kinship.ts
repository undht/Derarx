import type { Gender, Person, Union } from '../types/family';

export interface GraphIndex {
  peopleMap: Map<string, Person>;
  parentsOf: Map<string, Set<string>>;
  childrenOf: Map<string, Set<string>>;
  partnersOf: Map<string, Set<string>>;
  unionsOfPartner: Map<string, Union[]>;
  unionsOfChild: Map<string, Union[]>;
}

export function buildGraphIndex(people: Person[], unions: Union[]): GraphIndex {
  const peopleMap = new Map<string, Person>();
  const parentsOf = new Map<string, Set<string>>();
  const childrenOf = new Map<string, Set<string>>();
  const partnersOf = new Map<string, Set<string>>();
  const unionsOfPartner = new Map<string, Union[]>();
  const unionsOfChild = new Map<string, Union[]>();

  for (const p of people) {
    peopleMap.set(p.id, p);
    parentsOf.set(p.id, new Set());
    childrenOf.set(p.id, new Set());
    partnersOf.set(p.id, new Set());
    unionsOfPartner.set(p.id, []);
    unionsOfChild.set(p.id, []);
  }

  for (const u of unions) {
    const validPartners = u.partnerIds.filter((id) => peopleMap.has(id));
    const validChildren = u.childIds.filter((id) => peopleMap.has(id));

    for (const pid of validPartners) {
      unionsOfPartner.get(pid)!.push(u);
      const partnerSet = partnersOf.get(pid)!;
      const childSet = childrenOf.get(pid)!;
      for (const other of validPartners) {
        if (other !== pid) partnerSet.add(other);
      }
      for (const cid of validChildren) {
        childSet.add(cid);
        parentsOf.get(cid)!.add(pid);
      }
    }

    for (const cid of validChildren) {
      unionsOfChild.get(cid)!.push(u);
    }
  }

  return {
    peopleMap,
    parentsOf,
    childrenOf,
    partnersOf,
    unionsOfPartner,
    unionsOfChild,
  };
}

function describeBloodPath(up: number, down: number, gender: Gender): string {
  const isF = gender === 'F';
  const isM = gender === 'M';

  if (up === 0 && down === 0) return 'Главная персона';
  if (up === 1 && down === 0) return isF ? 'Мать' : isM ? 'Отец' : 'Родитель';
  if (up === 2 && down === 0) return isF ? 'Бабушка' : isM ? 'Дедушка' : 'Прародитель';
  if (up >= 3 && down === 0) {
    const prefix = 'Пра'.repeat(up - 2);
    return isF ? `${prefix}бабушка` : isM ? `${prefix}дедушка` : `${prefix}прародитель`;
  }
  if (up === 0 && down === 1) return isF ? 'Дочь' : isM ? 'Сын' : 'Ребёнок';
  if (up === 0 && down === 2) return isF ? 'Внучка' : isM ? 'Внук' : 'Внук/внучка';
  if (up === 0 && down >= 3) {
    const prefix = 'Пра'.repeat(down - 2);
    return isF ? `${prefix}внучка` : isM ? `${prefix}внук` : `${prefix}внук/внучка`;
  }
  if (up === 1 && down === 1) return isF ? 'Сестра' : isM ? 'Брат' : 'Брат/сестра';
  if (up === 2 && down === 1) return isF ? 'Тётя' : isM ? 'Дядя' : 'Дядя/тётя';
  if (up === 1 && down === 2) return isF ? 'Племянница' : isM ? 'Племянник' : 'Племянник(ца)';
  if (up === 2 && down === 2) return isF ? 'Двоюродная сестра' : isM ? 'Двоюродный брат' : 'Двоюродный(ая)';
  if (up === 3 && down === 3) return isF ? 'Троюродная сестра' : isM ? 'Троюродный брат' : 'Троюродный(ая)';
  if (up === 3 && down === 1) return isF ? 'Двоюродная бабушка' : isM ? 'Двоюродный дедушка' : 'Двоюродный предок';
  if (up === 1 && down === 3) return isF ? 'Внучатая племянница' : isM ? 'Внучатый племянник' : 'Внучатый племянник';
  if (up === 3 && down === 2) return isF ? 'Двоюродная тётя' : isM ? 'Двоюродный дядя' : 'Двоюродный дядя/тётя';
  if (up === 2 && down === 3) return isF ? 'Двоюродная племянница' : isM ? 'Двоюродный племянник' : 'Двоюродный племянник';

  return `Родственник (${up}↑ ${down}↓)`;
}

function interpretPathStr(s: string, gender: Gender): string {
  const isF = gender === 'F';
  const isM = gender === 'M';

  if (s === 'P') return isF ? 'Супруга' : isM ? 'Супруг' : 'Партнёр';
  if (s === 'UP') return isF ? 'Мачеха' : isM ? 'Отчим' : 'Партнёр родителя';
  if (s === 'UDU') return isF ? 'Мать брата/сестры' : isM ? 'Отец брата/сестры' : 'Родитель сиблинга';
  if (s === 'PU') return isF ? 'Тёща / Свекровь' : isM ? 'Тесть / Свёкор' : 'Родитель супруга';
  if (s === 'DP') return isF ? 'Невестка' : isM ? 'Зять' : 'Партнёр ребёнка';
  if (s === 'UDP') return isF ? 'Жена брата' : isM ? 'Муж сестры' : 'Свойственник';
  if (s === 'PUD') return isF ? 'Свояченица / Золовка' : isM ? 'Шурин / Деверь' : 'Брат/сестра супруга';

  if (/^U*D*$/.test(s)) {
    let up = 0;
    let down = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === 'U') up++;
      else down++;
    }
    return describeBloodPath(up, down, gender);
  }

  if (/^U*D*P$/.test(s)) {
    let up = 0;
    let down = 0;
    for (let i = 0; i < s.length - 1; i++) {
      if (s[i] === 'U') up++;
      else down++;
    }
    if (up === 2 && down === 1) return isF ? 'Тётя (по браку)' : isM ? 'Дядя (по браку)' : 'Партнёр родственника';
    return isF ? 'Супруга родственника' : isM ? 'Супруг родственника' : 'Свойственник';
  }

  return 'Родственник (свойство)';
}

/**
 * Computes kinship labels for EVERY reachable person in a single O(V + E) BFS pass.
 * Eliminates running N separate BFS traversals on every canvas render.
 */
export function computeAllKinshipLabels(
  index: GraphIndex,
  focalId: string | null
): Map<string, string> {
  const labels = new Map<string, string>();
  if (!focalId || !index.peopleMap.has(focalId)) return labels;

  labels.set(focalId, 'Центр древа');
  const visited = new Set<string>([focalId]);
  const queueIds: string[] = [focalId];
  const queuePaths: string[] = [''];
  let head = 0;

  while (head < queueIds.length) {
    const currId = queueIds[head];
    const currPath = queuePaths[head];
    head++;

    if (currPath.length >= 8) continue;

    const parents = index.parentsOf.get(currId);
    if (parents) {
      for (const pid of parents) {
        if (!visited.has(pid)) {
          visited.add(pid);
          const nextPath = `${currPath}U`;
          const p = index.peopleMap.get(pid);
          if (p) labels.set(pid, interpretPathStr(nextPath, p.gender));
          queueIds.push(pid);
          queuePaths.push(nextPath);
        }
      }
    }

    const children = index.childrenOf.get(currId);
    if (children) {
      for (const cid of children) {
        if (!visited.has(cid)) {
          visited.add(cid);
          const nextPath = `${currPath}D`;
          const p = index.peopleMap.get(cid);
          if (p) labels.set(cid, interpretPathStr(nextPath, p.gender));
          queueIds.push(cid);
          queuePaths.push(nextPath);
        }
      }
    }

    const partners = index.partnersOf.get(currId);
    if (partners) {
      for (const sid of partners) {
        if (!visited.has(sid)) {
          visited.add(sid);
          const nextPath = `${currPath}P`;
          const p = index.peopleMap.get(sid);
          if (p) labels.set(sid, interpretPathStr(nextPath, p.gender));
          queueIds.push(sid);
          queuePaths.push(nextPath);
        }
      }
    }
  }

  return labels;
}

export function getKinshipLabel(
  index: GraphIndex,
  focalId: string | null,
  targetId: string
): string {
  if (!focalId || !index.peopleMap.has(focalId) || !index.peopleMap.has(targetId)) return '';
  if (focalId === targetId) return 'Центр древа';

  const target = index.peopleMap.get(targetId)!;
  const visited = new Set<string>([focalId]);
  const queueIds: string[] = [focalId];
  const queuePaths: string[] = [''];
  let head = 0;

  while (head < queueIds.length) {
    const currId = queueIds[head];
    const currPath = queuePaths[head];
    head++;

    if (currPath.length >= 8) continue;

    const tryStep = (nextId: string, step: 'U' | 'D' | 'P'): string | null => {
      if (visited.has(nextId)) return null;
      const nextPath = `${currPath}${step}`;
      if (nextId === targetId) {
        return interpretPathStr(nextPath, target.gender);
      }
      visited.add(nextId);
      queueIds.push(nextId);
      queuePaths.push(nextPath);
      return null;
    };

    for (const pid of index.parentsOf.get(currId) ?? []) {
      const hit = tryStep(pid, 'U');
      if (hit) return hit;
    }
    for (const cid of index.childrenOf.get(currId) ?? []) {
      const hit = tryStep(cid, 'D');
      if (hit) return hit;
    }
    for (const sid of index.partnersOf.get(currId) ?? []) {
      const hit = tryStep(sid, 'P');
      if (hit) return hit;
    }
  }

  return '';
}
