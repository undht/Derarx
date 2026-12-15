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
      for (const other of validPartners) {
        if (other !== pid) {
          partnersOf.get(pid)!.add(other);
        }
      }
      for (const cid of validChildren) {
        childrenOf.get(pid)!.add(cid);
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

type Step = 'U' | 'D' | 'P';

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

export function getKinshipLabel(
  index: GraphIndex,
  focalId: string | null,
  targetId: string
): string {
  if (!focalId || !index.peopleMap.has(focalId) || !index.peopleMap.has(targetId)) return '';
  if (focalId === targetId) return 'Я / Центр';

  const target = index.peopleMap.get(targetId)!;
  const visited = new Set<string>([focalId]);
  const queue: Array<{ id: string; path: Step[] }> = [{ id: focalId, path: [] }];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.path.length > 8) continue;

    const neighbors: Array<{ id: string; step: Step }> = [];
    for (const pid of index.parentsOf.get(curr.id) ?? []) neighbors.push({ id: pid, step: 'U' });
    for (const cid of index.childrenOf.get(curr.id) ?? []) neighbors.push({ id: cid, step: 'D' });
    for (const sid of index.partnersOf.get(curr.id) ?? []) neighbors.push({ id: sid, step: 'P' });

    for (const n of neighbors) {
      if (visited.has(n.id)) continue;
      const nextPath = [...curr.path, n.step];
      if (n.id === targetId) {
        return interpretPath(nextPath, target.gender);
      }
      visited.add(n.id);
      queue.push({ id: n.id, path: nextPath });
    }
  }

  return '';
}

function interpretPath(path: Step[], gender: Gender): string {
  const s = path.join('');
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
    const up = (s.match(/U/g) ?? []).length;
    const down = (s.match(/D/g) ?? []).length;
    return describeBloodPath(up, down, gender);
  }

  if (/^U*D*P$/.test(s)) {
    const base = s.slice(0, -1);
    const up = (base.match(/U/g) ?? []).length;
    const down = (base.match(/D/g) ?? []).length;
    if (up === 2 && down === 1) return isF ? 'Тётя (по браку)' : isM ? 'Дядя (по браку)' : 'Партнёр родственника';
    return isF ? 'Супруга родственника' : isM ? 'Супруг родственника' : 'Свойственник';
  }

  return 'Родственник (свойство)';
}
