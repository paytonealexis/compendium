import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import { coarsenCommunities, communityGroups, louvainCommunities } from "./community";
import { connectedComponent } from "./component";

export type Point = { x: number; y: number };
export type Box = { minX: number; maxX: number; minY: number; maxY: number };

export function hashUnit(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function connectedGroups(
  nodeIds: Iterable<string>,
  edges: { source: string; target: string }[],
): string[][] {
  const ids = [...nodeIds];
  const remaining = new Set(ids);
  const groups: string[][] = [];
  while (remaining.size > 0) {
    const start = remaining.values().next().value as string;
    const component = connectedComponent(ids, edges, start);
    const group = [...component].filter((id) => remaining.has(id));
    for (const id of group) remaining.delete(id);
    if (group.length > 0) groups.push(group);
  }
  return groups.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

function boundsOf(ids: string[], positions: Record<string, Point>): Box {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const id of ids) {
    const point = positions[id];
    if (!point) continue;
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  if (!Number.isFinite(minX)) return { minX: -1, maxX: 1, minY: -1, maxY: 1 };
  return { minX, maxX, minY, maxY };
}

function overlaps(a: Box, b: Box, padding: number): boolean {
  return a.minX - padding < b.maxX && a.maxX + padding > b.minX && a.minY - padding < b.maxY && a.maxY + padding > b.minY;
}

function centerOf(ids: string[], positions: Record<string, Point>): Point {
  let x = 0;
  let y = 0;
  let count = 0;
  for (const id of ids) {
    const point = positions[id];
    if (!point) continue;
    x += point.x;
    y += point.y;
    count += 1;
  }
  return count === 0 ? { x: 0, y: 0 } : { x: x / count, y: y / count };
}

function radiusOf(ids: string[], positions: Record<string, Point>): number {
  const center = centerOf(ids, positions);
  let radius = 2;
  for (const id of ids) {
    const point = positions[id];
    if (!point) continue;
    radius = Math.max(radius, Math.hypot(point.x - center.x, point.y - center.y));
  }
  return radius;
}

function layoutLocal(ids: string[], edges: { source: string; target: string }[], spread: number): Record<string, Point> {
  const positions: Record<string, Point> = {};
  if (ids.length === 0) return positions;
  if (ids.length === 1) {
    positions[ids[0]] = { x: 0, y: 0 };
    return positions;
  }
  const graph = new Graph({ type: "undirected", multi: false });
  ids.forEach((id, index) => {
    const angle = (Math.PI * 2 * index) / ids.length + hashUnit(`${id}:seed`) * 0.3;
    const radius = spread * (0.25 + hashUnit(`${id}:rad`) * 0.75);
    graph.addNode(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  });
  const kept = new Set(ids);
  for (const edge of edges) {
    if (!kept.has(edge.source) || !kept.has(edge.target) || edge.source === edge.target) continue;
    if (!graph.hasEdge(edge.source, edge.target)) graph.addEdge(edge.source, edge.target);
  }
  forceAtlas2.assign(graph, {
    iterations: Math.min(120, 40 + ids.length),
    settings: {
      linLogMode: true,
      outboundAttractionDistribution: true,
      adjustSizes: false,
      gravity: 0.25,
      scalingRatio: 10,
      strongGravityMode: false,
      barnesHutOptimize: ids.length > 40,
      slowDown: 2,
    },
  });
  graph.forEachNode((id, attr) => {
    positions[id] = { x: attr.x as number, y: attr.y as number };
  });
  const center = centerOf(ids, positions);
  const open = ids.length > 8 ? 1.85 : 1.35;
  for (const id of ids) {
    positions[id] = { x: (positions[id].x - center.x) * open, y: (positions[id].y - center.y) * open };
  }
  return positions;
}

function separateCenters(
  groups: string[][],
  centers: Point[],
  radii: number[],
  padding: number,
): Point[] {
  const next = centers.map((point) => ({ ...point }));
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) {
      for (let j = i + 1; j < next.length; j++) {
        const dx = next[j].x - next[i].x;
        const dy = next[j].y - next[i].y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const min = radii[i] + radii[j] + padding;
        if (dist >= min) continue;
        const push = (min - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        next[i] = { x: next[i].x - ux * push, y: next[i].y - uy * push };
        next[j] = { x: next[j].x + ux * push, y: next[j].y + uy * push };
        moved = true;
      }
    }
    if (!moved) break;
  }
  void groups;
  return next;
}

function layoutMeta(groups: string[][], edges: { source: string; target: string }[], labels: Map<string, string>): Point[] {
  if (groups.length === 0) return [];
  if (groups.length === 1) return [{ x: 0, y: 0 }];
  const graph = new Graph({ type: "undirected", multi: false });
  groups.forEach((_group, index) => {
    const angle = (Math.PI * 2 * index) / groups.length - Math.PI / 2;
    graph.addNode(String(index), {
      x: Math.cos(angle) * (40 + groups.length * 6),
      y: Math.sin(angle) * (40 + groups.length * 6),
    });
  });
  const indexOf = new Map(groups.map((group, index) => [labels.get(group[0]) ?? String(index), index]));
  const weights = new Map<string, number>();
  for (const edge of edges) {
    const a = labels.get(edge.source);
    const b = labels.get(edge.target);
    if (!a || !b || a === b) continue;
    const ia = indexOf.get(a);
    const ib = indexOf.get(b);
    if (ia == null || ib == null) continue;
    const key = ia < ib ? `${ia}|${ib}` : `${ib}|${ia}`;
    weights.set(key, (weights.get(key) ?? 0) + 1);
  }
  for (const [key, weight] of weights) {
    const [a, b] = key.split("|");
    if (!graph.hasEdge(a, b)) graph.addEdge(a, b, { weight });
  }
  forceAtlas2.assign(graph, {
    iterations: 80,
    settings: {
      linLogMode: true,
      gravity: 0.05,
      scalingRatio: 28,
      strongGravityMode: false,
      outboundAttractionDistribution: true,
      barnesHutOptimize: false,
    },
  });
  return groups.map((_, index) => {
    const attr = graph.getNodeAttributes(String(index));
    return { x: attr.x as number, y: attr.y as number };
  });
}

/** Lay out connection communities far apart, then park satellites in an open archipelago. */
export function layoutConnectionGraph(
  nodeIds: string[],
  edges: { source: string; target: string }[],
): { positions: Record<string, Point>; communities: Map<string, string> } {
  const positions: Record<string, Point> = {};
  const communities = new Map<string, string>();
  const groups = connectedGroups(nodeIds, edges);
  const main = groups[0] ?? [];
  const mainSet = new Set(main);
  const mainEdges = edges.filter((edge) => mainSet.has(edge.source) && mainSet.has(edge.target));
  const labels = coarsenCommunities(main, mainEdges, louvainCommunities(main, mainEdges));
  for (const [id, label] of labels) communities.set(id, label);
  const clusters = communityGroups(labels);

  const local = clusters.map((cluster) => layoutLocal(cluster, mainEdges, Math.max(6, Math.sqrt(cluster.length) * 2.2)));
  const radii = clusters.map((cluster, index) => radiusOf(cluster, local[index]) + 4);
  let centers = layoutMeta(clusters, mainEdges, labels);
  const scale = Math.max(4.6, 140 / Math.max(...centers.map((point) => Math.hypot(point.x, point.y)), 1));
  centers = centers.map((point) => ({ x: point.x * scale, y: point.y * scale }));
  centers = separateCenters(clusters, centers, radii, 88);

  clusters.forEach((cluster, index) => {
    for (const id of cluster) {
      const point = local[index][id] ?? { x: 0, y: 0 };
      positions[id] = { x: point.x + centers[index].x, y: point.y + centers[index].y };
    }
  });

  const mainBox = boundsOf(main, positions);
  const mainRadius = Math.max(mainBox.maxX - mainBox.minX, mainBox.maxY - mainBox.minY) / 2;
  const satellites = groups.slice(1).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
  const placed: Box[] = [mainBox];
  const golden = Math.PI * (3 - Math.sqrt(5));
  satellites.forEach((group, index) => {
    const localPos = layoutLocal(group, edges, Math.max(3, Math.sqrt(group.length) * 1.8));
    const width = Math.max(boundsOf(group, localPos).maxX - boundsOf(group, localPos).minX, 3);
    const height = Math.max(boundsOf(group, localPos).maxY - boundsOf(group, localPos).minY, 3);
    const prominent = group.length >= 10;
    const pad = prominent ? 40 : 52;
    let chosen: Point | null = null;
    for (let attempt = 0; attempt < 240 && !chosen; attempt++) {
      const angle = (index + attempt) * golden;
      const radius = mainRadius + (prominent ? 48 : 96) + Math.sqrt(index + attempt + 1) * (prominent ? 18 : 14);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      const candidate: Box = {
        minX: x - width / 2,
        maxX: x + width / 2,
        minY: y - height / 2,
        maxY: y + height / 2,
      };
      if (placed.some((other) => overlaps(candidate, other, pad))) continue;
      chosen = { x, y };
      placed.push(candidate);
    }
    const target = chosen ?? { x: mainRadius + 120 + index * 8, y: 0 };
    for (const id of group) {
      const point = localPos[id] ?? { x: 0, y: 0 };
      positions[id] = { x: point.x + target.x, y: point.y + target.y };
      communities.set(id, `sat:${group[0]}`);
    }
  });

  return { positions, communities };
}

/** Seed positions from connection communities. Category is unused. */
export function seedClusterPositions(
  nodeIds: string[],
  edges: { source: string; target: string }[],
): Record<string, Point> {
  return layoutConnectionGraph(nodeIds, edges).positions;
}

export type FocusCard = { id: string; width: number; height: number };

function cardBoxAt(point: Point, card: FocusCard): Box {
  return {
    minX: point.x - card.width / 2,
    maxX: point.x + card.width / 2,
    minY: point.y - card.height / 2,
    maxY: point.y + card.height / 2,
  };
}

function boxesOverlap(a: Box, b: Box, gap: number): boolean {
  return a.minX - gap < b.maxX && a.maxX + gap > b.minX && a.minY - gap < b.maxY && a.maxY + gap > b.minY;
}

function separateFocusCards(
  selected: string,
  ids: string[],
  cards: Map<string, FocusCard>,
  positions: Record<string, Point>,
): void {
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i];
        const b = ids[j];
        const cardA = cards.get(a);
        const cardB = cards.get(b);
        const pointA = positions[a];
        const pointB = positions[b];
        if (!cardA || !cardB || !pointA || !pointB) continue;
        const boxA = cardBoxAt(pointA, cardA);
        const boxB = cardBoxAt(pointB, cardB);
        if (!boxesOverlap(boxA, boxB, 14)) continue;
        const dx = pointB.x - pointA.x || 0.01;
        const dy = pointB.y - pointA.y || 0.01;
        const dist = Math.hypot(dx, dy) || 0.01;
        const overlapX = Math.min(boxA.maxX, boxB.maxX) - Math.max(boxA.minX, boxB.minX) + 14;
        const overlapY = Math.min(boxA.maxY, boxB.maxY) - Math.max(boxA.minY, boxB.minY) + 14;
        const push = Math.max(overlapX, overlapY) / 2 + 2;
        const ux = dx / dist;
        const uy = dy / dist;
        if (a !== selected) positions[a] = { x: pointA.x - ux * push, y: pointA.y - uy * push };
        if (b !== selected) positions[b] = { x: pointB.x + ux * push, y: pointB.y + uy * push };
        if (a === selected) positions[b] = { x: pointB.x + ux * push * 1.4, y: pointB.y + uy * push * 1.4 };
        if (b === selected) positions[a] = { x: pointA.x - ux * push * 1.4, y: pointA.y - uy * push * 1.4 };
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Place the selected node at the center and its neighbors on one or two card bands, then separate cards. */
export function layoutFocusRadial(
  selected: string,
  neighbors: FocusCard[],
  selectedCard: FocusCard,
): Record<string, Point> {
  const positions: Record<string, Point> = { [selected]: { x: 0, y: 0 } };
  const cards = new Map<string, FocusCard>([
    [selected, selectedCard],
    ...neighbors.map((card) => [card.id, card] as [string, FocusCard]),
  ]);
  const ordered = [...neighbors].sort((a, b) => a.id.localeCompare(b.id));
  const count = ordered.length;
  const widest = Math.max(selectedCard.width, ...ordered.map((card) => card.width), 72);
  const tallest = Math.max(selectedCard.height, ...ordered.map((card) => card.height), 38);
  const bandCount = count > 22 ? 3 : count > 16 ? 2 : 1;
  const bandSize = Math.ceil(Math.max(count, 1) / bandCount);
  const bands: FocusCard[][] = [];
  for (let index = 0; index < count; index += bandSize) bands.push(ordered.slice(index, index + bandSize));
  const innerSpan = (bands[0] ?? []).reduce((sum, card) => sum + card.width + 22, selectedCard.width);
  const rx = Math.max(168, innerSpan / (Math.PI * 2) * 1.22, widest * 0.72 + bandSize * 16);
  const ry = Math.max(108, rx * 0.64, tallest * 1.8 + bandSize * 10);
  const bandGap = Math.max(tallest + 52, 96);
  bands.forEach((band, bandIndex) => {
    const scale = 1 + bandIndex * (bandGap / Math.max(rx, 1));
    band.forEach((card, index) => {
      const angle = -Math.PI / 2 + (Math.PI * 2 * index) / Math.max(band.length, 1) + (bandIndex * Math.PI) / Math.max(band.length, 1);
      const wobble = 0.96 + hashUnit(`${card.id}:focus`) * 0.08;
      positions[card.id] = {
        x: Math.cos(angle) * rx * scale * wobble,
        y: Math.sin(angle) * ry * scale * wobble,
      };
    });
  });
  separateFocusCards(selected, [selected, ...ordered.map((card) => card.id)], cards, positions);
  for (const card of ordered) {
    const point = positions[card.id];
    if (!point) continue;
    const minDist = (selectedCard.width + card.width) / 2 + 32;
    const dist = Math.hypot(point.x, point.y) || 0.01;
    if (dist >= minDist) continue;
    positions[card.id] = { x: (point.x / dist) * minDist, y: (point.y / dist) * minDist };
  }
  separateFocusCards(selected, [selected, ...ordered.map((card) => card.id)], cards, positions);
  return positions;
}

function relaxRingAngles(ids: string[], parents: Map<string, string>, positions: Record<string, Point>, selected: string): number[] {
  const items = ids
    .map((id) => {
      const parent = parents.get(id) ?? selected;
      const origin = positions[parent] ?? { x: 0, y: 0 };
      const angle = Math.atan2(origin.y, origin.x);
      return { id, angle: Number.isFinite(angle) ? angle : 0 };
    })
    .sort((a, b) => a.angle - b.angle || a.id.localeCompare(b.id));
  const minGap = Math.min(0.28, ((Math.PI * 2) / Math.max(items.length, 1)) * 0.78);
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let index = 0; index < items.length; index++) {
      const current = items[index];
      const next = items[(index + 1) % items.length];
      if (!current || !next) continue;
      let gap = next.angle - current.angle;
      if (index === items.length - 1) gap += Math.PI * 2;
      if (gap >= minGap) continue;
      const push = (minGap - gap) / 2;
      current.angle -= push;
      next.angle += push;
      moved = true;
    }
    if (!moved) break;
  }
  const angles = new Map(items.map((item) => [item.id, item.angle]));
  return ids.map((id) => angles.get(id) ?? 0);
}

export function focusCardsOverlap(
  positions: Record<string, Point>,
  cards: FocusCard[],
  gap = 8,
): boolean {
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const a = positions[cards[i].id];
      const b = positions[cards[j].id];
      if (!a || !b) continue;
      if (boxesOverlap(cardBoxAt(a, cards[i]), cardBoxAt(b, cards[j]), gap)) return true;
    }
  }
  return false;
}

export function ring1OuterRadius(
  selected: string,
  positions: Record<string, Point>,
  cards: FocusCard[],
): number {
  let outer = 48;
  for (const card of cards) {
    if (card.id === selected) continue;
    const point = positions[card.id];
    if (!point) continue;
    outer = Math.max(outer, Math.hypot(point.x, point.y) + Math.max(card.width, card.height) / 2);
  }
  return outer;
}

/** Lay out the selected component in BFS rings, keeping every hop >= 2 outside Ring 1. */
export function layoutFocusComponent(
  selected: string,
  hops: Map<string, number>,
  parents: Map<string, string>,
  cards: FocusCard[],
): Record<string, Point> {
  const selectedCard = cards.find((card) => card.id === selected) ?? { id: selected, width: 120, height: 38 };
  const ring1 = cards.filter((card) => (hops.get(card.id) ?? 99) === 1);
  const positions = layoutFocusRadial(selected, ring1, selectedCard);
  const outer = ring1OuterRadius(selected, positions, [selectedCard, ...ring1]);
  const ringGap = 96;
  const byHop = new Map<number, string[]>();
  for (const [id, hop] of hops) {
    if (hop < 2) continue;
    const list = byHop.get(hop) ?? [];
    list.push(id);
    byHop.set(hop, list);
  }
  const maxHop = Math.max(1, ...hops.values());
  for (let hop = 2; hop <= maxHop; hop++) {
    const ids = (byHop.get(hop) ?? []).sort((a, b) => a.localeCompare(b));
    const children = new Map<string, string[]>();
    for (const id of ids) {
      const parent = parents.get(id) ?? selected;
      const list = children.get(parent) ?? [];
      list.push(id);
      children.set(parent, list);
    }
    const radius = outer + (hop - 1) * ringGap;
    for (const [parent, group] of children) {
      const origin = positions[parent] ?? { x: 0, y: 0 };
      const base = Math.atan2(origin.y, origin.x);
      const spread = Math.min(Math.PI * 0.72, 0.28 + group.length * 0.16);
      group.forEach((id, index) => {
        const t = group.length === 1 ? 0 : index / (group.length - 1) - 0.5;
        const angle = (Number.isFinite(base) ? base : 0) + t * spread;
        positions[id] = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      });
    }
    const angles = relaxRingAngles(ids, parents, positions, selected);
    ids.forEach((id, index) => {
      const angle = angles[index] ?? 0;
      const wobble = 0.98 + hashUnit(`${id}:ring`) * 0.04;
      positions[id] = {
        x: Math.cos(angle) * radius * wobble,
        y: Math.sin(angle) * radius * wobble,
      };
    });
  }
  const minOuter = outer + 28;
  for (const [id, hop] of hops) {
    if (hop < 2) continue;
    const point = positions[id];
    if (!point) continue;
    const dist = Math.hypot(point.x, point.y) || 0.01;
    if (dist >= minOuter) continue;
    positions[id] = { x: (point.x / dist) * minOuter, y: (point.y / dist) * minOuter };
  }
  return positions;
}

/** Re-space already laid-out communities so their disks stay apart after a short polish. */
export function spaceCommunities(
  communities: Map<string, string>,
  positions: Record<string, Point>,
  padding = 42,
): Record<string, Point> {
  const groups = communityGroups(communities).filter((group) => group.some((id) => positions[id]));
  if (groups.length < 2) return positions;
  const next = { ...positions };
  const centers = groups.map((group) => centerOf(group, next));
  const radii = groups.map((group) => radiusOf(group, next));
  const spaced = separateCenters(groups, centers, radii, Math.max(padding, 64));
  groups.forEach((group, index) => {
    const dx = spaced[index].x - centers[index].x;
    const dy = spaced[index].y - centers[index].y;
    for (const id of group) {
      const point = next[id];
      if (!point) continue;
      next[id] = { x: point.x + dx, y: point.y + dy };
    }
  });
  return next;
}

export function packSatelliteComponents(
  groups: string[][],
  positions: Record<string, Point>,
  padding = 28,
): Record<string, Point> {
  if (groups.length < 2) return positions;
  const next = { ...positions };
  const main = groups[0];
  const mainBox = boundsOf(main, next);
  const placed: Box[] = [mainBox];
  const satellites = groups.slice(1).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const mainRadius = Math.max(mainBox.maxX - mainBox.minX, mainBox.maxY - mainBox.minY) / 2;
  satellites.forEach((group, index) => {
    const box = boundsOf(group, next);
    const gx = (box.minX + box.maxX) / 2;
    const gy = (box.minY + box.maxY) / 2;
    const width = Math.max(box.maxX - box.minX, 2);
    const height = Math.max(box.maxY - box.minY, 2);
    const prominent = group.length >= 10;
    let chosen: Point | null = null;
    for (let attempt = 0; attempt < 240 && !chosen; attempt++) {
      const angle = (index + attempt) * golden;
      const radius = mainRadius + (prominent ? 52 : 108) + Math.sqrt(index + attempt + 1) * (prominent ? 18 : 15);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      const candidate: Box = {
        minX: x - width / 2,
        maxX: x + width / 2,
        minY: y - height / 2,
        maxY: y + height / 2,
      };
      if (placed.some((other) => overlaps(candidate, other, Math.max(padding, prominent ? 40 : 52)))) continue;
      chosen = { x, y };
      placed.push(candidate);
    }
    const target = chosen ?? { x: mainRadius + 140 + index * 8, y: 0 };
    for (const id of group) {
      const point = next[id] ?? { x: 0, y: 0 };
      next[id] = { x: point.x - gx + target.x, y: point.y - gy + target.y };
    }
  });
  return next;
}
