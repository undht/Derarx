import type { Person, Union, UnionType } from '../types/family';
import { buildGraphIndex } from './kinship';
import { computeGenerations } from './filters';

export const CARD_WIDTH = 224;
export const CARD_HEIGHT = 96;
export const H_GAP = 42;
export const SPOUSE_GAP = 32;
export const V_GAP = 104;

export interface LayoutCard {
  person: Person;
  x: number;
  y: number;
  width: number;
  height: number;
  generation: number;
}

export interface LayoutUnionNode {
  union: Union;
  x: number;
  y: number;
  type: UnionType;
  partnerIds: string[];
  childIds: string[];
  isCrossGeneration: boolean;
  isLongDistance: boolean;
}

export interface LayoutResult {
  cards: LayoutCard[];
  cardMap: Map<string, LayoutCard>;
  unions: LayoutUnionNode[];
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
}

/**
 * Computes a clean, overlap-free hierarchical layout for any bipartite Person-Union graph.
 */
export function computeTreeLayout(
  allPeople: Person[],
  allUnions: Union[],
  visibleIds: Set<string>,
  focalPersonId: string | null
): LayoutResult {
  const people = allPeople.filter((p) => visibleIds.has(p.id));
  if (people.length === 0) {
    return {
      cards: [],
      cardMap: new Map(),
      unions: [],
      bounds: { minX: 0, minY: 0, maxX: 400, maxY: 300, width: 400, height: 300 },
    };
  }

  const unions = allUnions
    .map((u) => ({
      ...u,
      partnerIds: u.partnerIds.filter((id) => visibleIds.has(id)),
      childIds: u.childIds.filter((id) => visibleIds.has(id)),
    }))
    .filter((u) => u.partnerIds.length > 0 && (u.partnerIds.length >= 2 || u.childIds.length > 0));

  const index = buildGraphIndex(people, unions);
  const gens = computeGenerations(people, index, focalPersonId);

  let minGen = Infinity;
  for (const p of people) {
    const g = gens.get(p.id) ?? 0;
    if (g < minGen) minGen = g;
  }

  const rows = new Map<number, string[]>();
  for (const p of people) {
    const rowIdx = (gens.get(p.id) ?? 0) - minGen;
    let arr = rows.get(rowIdx);
    if (!arr) {
      arr = [];
      rows.set(rowIdx, arr);
    }
    arr.push(p.id);
  }

  const sortedRowKeys = [...rows.keys()].sort((a, b) => a - b);

  interface RowCluster {
    members: string[];
    width: number;
    targetX: number;
    x: number;
  }

  const buildRowClusters = (rowIds: string[]): RowCluster[] => {
    const inRow = new Set(rowIds);
    const visited = new Set<string>();
    const clusters: RowCluster[] = [];

    const orderedSeeds = [...rowIds].sort((a, b) => {
      let degA = 0;
      for (const id of index.partnersOf.get(a) ?? []) if (inRow.has(id)) degA++;
      let degB = 0;
      for (const id of index.partnersOf.get(b) ?? []) if (inRow.has(id)) degB++;
      return degB - degA;
    });

    for (const seed of orderedSeeds) {
      if (visited.has(seed)) continue;
      const comp: string[] = [];
      const q = [seed];
      visited.add(seed);
      let head = 0;
      while (head < q.length) {
        const curr = q[head++];
        comp.push(curr);
        for (const partnerId of index.partnersOf.get(curr) ?? []) {
          if (inRow.has(partnerId) && !visited.has(partnerId)) {
            visited.add(partnerId);
            q.push(partnerId);
          }
        }
      }

      let arranged = comp;
      if (comp.length >= 3) {
        const hub = comp[0];
        const others = comp.slice(1);
        const mid = Math.floor(others.length / 2);
        arranged = [...others.slice(0, mid), hub, ...others.slice(mid)];
      }

      const width = arranged.length * CARD_WIDTH + Math.max(0, arranged.length - 1) * SPOUSE_GAP;
      clusters.push({ members: arranged, width, targetX: 0, x: 0 });
    }

    return clusters;
  };

  const rowClustersMap = new Map<number, RowCluster[]>();
  const xPos = new Map<string, number>();

  for (const r of sortedRowKeys) {
    const clusters = buildRowClusters(rows.get(r)!);
    rowClustersMap.set(r, clusters);

    const totalWidth =
      clusters.reduce((sum, c) => sum + c.width, 0) + Math.max(0, clusters.length - 1) * H_GAP;
    let cursor = -totalWidth / 2;
    for (const c of clusters) {
      c.x = cursor;
      c.targetX = cursor + c.width / 2;
      for (let idx = 0; idx < c.members.length; idx++) {
        xPos.set(c.members[idx], c.x + idx * (CARD_WIDTH + SPOUSE_GAP));
      }
      cursor += c.width + H_GAP;
    }
  }

  const packRow = (clusters: RowCluster[]) => {
    clusters.sort((a, b) => a.targetX - b.targetX);
    for (const c of clusters) {
      c.x = c.targetX - c.width / 2;
    }
    for (let i = 1; i < clusters.length; i++) {
      const prev = clusters[i - 1];
      const minX = prev.x + prev.width + H_GAP;
      if (clusters[i].x < minX) {
        clusters[i].x = minX;
      }
    }
    if (clusters.length > 0) {
      const actualCenter =
        (clusters[0].x + (clusters[clusters.length - 1].x + clusters[clusters.length - 1].width)) / 2;
      const desiredCenter =
        clusters.reduce((sum, c) => sum + c.targetX, 0) / clusters.length;
      const shift = desiredCenter - actualCenter;
      for (const c of clusters) {
        c.x += shift;
        for (let idx = 0; idx < c.members.length; idx++) {
          xPos.set(c.members[idx], c.x + idx * (CARD_WIDTH + SPOUSE_GAP));
        }
      }
    }
  };

  for (let iter = 0; iter < 4; iter++) {
    for (const r of sortedRowKeys) {
      const clusters = rowClustersMap.get(r)!;
      for (const c of clusters) {
        let sum = 0;
        let count = 0;
        for (const memberId of c.members) {
          for (const pid of index.parentsOf.get(memberId) ?? []) {
            const px = xPos.get(pid);
            if (px !== undefined) {
              sum += px + CARD_WIDTH / 2;
              count++;
            }
          }
        }
        if (count > 0) c.targetX = sum / count;
      }
      packRow(clusters);
    }

    for (let i = sortedRowKeys.length - 1; i >= 0; i--) {
      const r = sortedRowKeys[i];
      const clusters = rowClustersMap.get(r)!;
      for (const c of clusters) {
        let sum = 0;
        let count = 0;
        for (const memberId of c.members) {
          for (const cid of index.childrenOf.get(memberId) ?? []) {
            const cx = xPos.get(cid);
            if (cx !== undefined) {
              sum += cx + CARD_WIDTH / 2;
              count++;
            }
          }
        }
        if (count > 0) c.targetX = sum / count;
      }
      packRow(clusters);
    }
  }

  const cards: LayoutCard[] = [];
  const cardMap = new Map<string, LayoutCard>();

  for (const r of sortedRowKeys) {
    const y = r * (CARD_HEIGHT + V_GAP);
    for (const c of rowClustersMap.get(r)!) {
      for (const id of c.members) {
        const person = index.peopleMap.get(id)!;
        const card: LayoutCard = {
          person,
          x: xPos.get(id) ?? 0,
          y,
          width: CARD_WIDTH,
          height: CARD_HEIGHT,
          generation: r,
        };
        cards.push(card);
        cardMap.set(id, card);
      }
    }
  }

  const layoutUnions: LayoutUnionNode[] = [];
  const usedJunctionSlot = new Map<string, number>();

  for (const u of unions) {
    const partnerCards = u.partnerIds
      .map((id) => cardMap.get(id))
      .filter((c): c is LayoutCard => Boolean(c));
    if (partnerCards.length === 0) continue;

    const genSet = new Set(partnerCards.map((c) => c.generation));
    const isCrossGeneration = genSet.size > 1;

    const sortedPartners = [...partnerCards].sort((a, b) => a.x - b.x);
    const leftmost = sortedPartners[0];
    const rightmost = sortedPartners[sortedPartners.length - 1];
    const spanX = rightmost.x - (leftmost.x + CARD_WIDTH);
    const isLongDistance = isCrossGeneration || spanX > SPOUSE_GAP + CARD_WIDTH * 0.6;

    let ux: number;
    let uy: number;

    if (partnerCards.length === 1) {
      ux = leftmost.x + CARD_WIDTH / 2;
      uy = leftmost.y + CARD_HEIGHT + 22;
    } else if (!isLongDistance && partnerCards.length === 2) {
      ux = (leftmost.x + CARD_WIDTH + rightmost.x) / 2;
      uy = leftmost.y + CARD_HEIGHT / 2;
    } else {
      const avgPartnerX =
        partnerCards.reduce((sum, c) => sum + c.x + CARD_WIDTH / 2, 0) / partnerCards.length;
      const maxPartnerY = Math.max(...partnerCards.map((c) => c.y));
      const slotKey = `${Math.round(avgPartnerX / 30)}_${maxPartnerY}`;
      const offsetIdx = usedJunctionSlot.get(slotKey) ?? 0;
      usedJunctionSlot.set(slotKey, offsetIdx + 1);

      ux = avgPartnerX + (offsetIdx % 2 === 0 ? 1 : -1) * Math.ceil(offsetIdx / 2) * 18;
      uy = maxPartnerY + CARD_HEIGHT + 24 + (offsetIdx % 2) * 10;
    }

    layoutUnions.push({
      union: u,
      x: ux,
      y: uy,
      type: u.type,
      partnerIds: u.partnerIds,
      childIds: u.childIds,
      isCrossGeneration,
      isLongDistance,
    });
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of cards) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x + c.width > maxX) maxX = c.x + c.width;
    if (c.y + c.height > maxY) maxY = c.y + c.height;
  }

  const pad = 80;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  return {
    cards,
    cardMap,
    unions: layoutUnions,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(400, maxX - minX),
      height: Math.max(300, maxY - minY),
    },
  };
}
