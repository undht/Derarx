import type { Person, Union, UnionType } from '../types/family';
import { buildGraphIndex } from './kinship';
import { computeGenerations } from './filters';

export const CARD_WIDTH = 216;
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
 * - Handles unlimited spouses/wives per person (sequential or simultaneous).
 * - Handles marriages between already-existing people anywhere in the tree (pedigree collapse / cross-links).
 * - Uses barycenter ordering across generations to minimize edge crossings.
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

  // Normalize generations so minimum generation is 0 (top row)
  let minGen = Infinity;
  let maxGen = -Infinity;
  for (const p of people) {
    const g = gens.get(p.id) ?? 0;
    if (g < minGen) minGen = g;
    if (g > maxGen) maxGen = g;
  }

  const rows = new Map<number, string[]>();
  for (const p of people) {
    const rowIdx = (gens.get(p.id) ?? 0) - minGen;
    if (!rows.has(rowIdx)) rows.set(rowIdx, []);
    rows.get(rowIdx)!.push(p.id);
  }

  const sortedRowKeys = [...rows.keys()].sort((a, b) => a - b);

  // Build spouse-clusters within each generation so partners sit next to each other.
  // Supports chains of multiple spouses (e.g. Wife1 — Husband — Wife2 — Wife3).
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

    // Prefer starting clusters with people who have the most partners (keeps central hub in the middle)
    const orderedSeeds = [...rowIds].sort((a, b) => {
      const degA = [...(index.partnersOf.get(a) ?? [])].filter((id) => inRow.has(id)).length;
      const degB = [...(index.partnersOf.get(b) ?? [])].filter((id) => inRow.has(id)).length;
      return degB - degA;
    });

    for (const seed of orderedSeeds) {
      if (visited.has(seed)) continue;
      // BFS within same generation via partner edges
      const comp: string[] = [];
      const q = [seed];
      visited.add(seed);
      while (q.length > 0) {
        const curr = q.shift()!;
        comp.push(curr);
        for (const partnerId of index.partnersOf.get(curr) ?? []) {
          if (inRow.has(partnerId) && !visited.has(partnerId)) {
            visited.add(partnerId);
            q.push(partnerId);
          }
        }
      }

      // If a hub has 2+ partners in this component, place the hub near the center:
      // e.g. [partner1, hub, partner2, partner3]
      let arranged = comp;
      if (comp.length >= 3) {
        const hub = comp[0];
        const others = comp.slice(1);
        const left = others.slice(0, Math.floor(others.length / 2));
        const right = others.slice(Math.floor(others.length / 2));
        arranged = [...left, hub, ...right];
      }

      const width = arranged.length * CARD_WIDTH + Math.max(0, arranged.length - 1) * SPOUSE_GAP;
      clusters.push({ members: arranged, width, targetX: 0, x: 0 });
    }

    return clusters;
  };

  const rowClustersMap = new Map<number, RowCluster[]>();
  const xPos = new Map<string, number>();

  // Initial pass: place each row centered at x = 0
  for (const r of sortedRowKeys) {
    const clusters = buildRowClusters(rows.get(r)!);
    rowClustersMap.set(r, clusters);

    const totalWidth =
      clusters.reduce((sum, c) => sum + c.width, 0) + Math.max(0, clusters.length - 1) * H_GAP;
    let cursor = -totalWidth / 2;
    for (const c of clusters) {
      c.x = cursor;
      c.targetX = cursor + c.width / 2;
      c.members.forEach((id, idx) => {
        xPos.set(id, c.x + idx * (CARD_WIDTH + SPOUSE_GAP));
      });
      cursor += c.width + H_GAP;
    }
  }

  // Helper to pack clusters around their desired targetX without any overlaps
  const packRow = (clusters: RowCluster[]) => {
    clusters.sort((a, b) => a.targetX - b.targetX);
    // Desired left edges
    for (const c of clusters) {
      c.x = c.targetX - c.width / 2;
    }
    // Sweep left-to-right to resolve overlaps
    for (let i = 1; i < clusters.length; i++) {
      const prev = clusters[i - 1];
      const minX = prev.x + prev.width + H_GAP;
      if (clusters[i].x < minX) {
        clusters[i].x = minX;
      }
    }
    // Re-center row around average targetX so tree doesn't drift right
    if (clusters.length > 0) {
      const actualCenter =
        (clusters[0].x + (clusters[clusters.length - 1].x + clusters[clusters.length - 1].width)) / 2;
      const desiredCenter =
        clusters.reduce((sum, c) => sum + c.targetX, 0) / clusters.length;
      const shift = desiredCenter - actualCenter;
      for (const c of clusters) {
        c.x += shift;
        c.members.forEach((id, idx) => {
          xPos.set(id, c.x + idx * (CARD_WIDTH + SPOUSE_GAP));
        });
      }
    }
  };

  // 4 iterations of top-down + bottom-up barycenter relaxation
  for (let iter = 0; iter < 4; iter++) {
    // Top-down: align children under parents
    for (const r of sortedRowKeys) {
      const clusters = rowClustersMap.get(r)!;
      for (const c of clusters) {
        const parentXs: number[] = [];
        for (const memberId of c.members) {
          for (const pid of index.parentsOf.get(memberId) ?? []) {
            const px = xPos.get(pid);
            if (px !== undefined) parentXs.push(px + CARD_WIDTH / 2);
          }
        }
        if (parentXs.length > 0) {
          c.targetX = parentXs.reduce((a, b) => a + b, 0) / parentXs.length;
        }
      }
      packRow(clusters);
    }

    // Bottom-up: align parents above children
    for (let i = sortedRowKeys.length - 1; i >= 0; i--) {
      const r = sortedRowKeys[i];
      const clusters = rowClustersMap.get(r)!;
      for (const c of clusters) {
        const childXs: number[] = [];
        for (const memberId of c.members) {
          for (const cid of index.childrenOf.get(memberId) ?? []) {
            const cx = xPos.get(cid);
            if (cx !== undefined) childXs.push(cx + CARD_WIDTH / 2);
          }
        }
        if (childXs.length > 0) {
          c.targetX = childXs.reduce((a, b) => a + b, 0) / childXs.length;
        }
      }
      packRow(clusters);
    }
  }

  // Construct final LayoutCards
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

  // Construct LayoutUnionNodes (handles multiple marriages per person without stacking junction dots)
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
      // Classic side-by-side couple: junction dot sits neatly between the two cards
      ux = (leftmost.x + CARD_WIDTH + rightmost.x) / 2;
      uy = leftmost.y + CARD_HEIGHT / 2;
    } else {
      // Multi-spouse (3+) or cross-tree marriage of existing relatives:
      // Place union hub slightly below the average X of partners (or above children)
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

  // Compute bounding box with generous padding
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
