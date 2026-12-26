import { connectedComponent } from "./component";
import { labelCommunities } from "./community";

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

/** Seed the giant component by community, and keep satellites in compact local webs. */
export function seedClusterPositions(
  nodeIds: string[],
  edges: { source: string; target: string }[],
  familyOf: (id: string) => string = () => "",
): Record<string, Point> {
  const positions: Record<string, Point> = {};
  const groups = connectedGroups(nodeIds, edges);
  const main = groups[0] ?? [];
  const communities = labelCommunities(main, edges);
  const buckets = new Map<string, string[]>();
  for (const id of main) {
    const family = familyOf(id);
    const label = family || communities.get(id) || id;
    const list = buckets.get(label) ?? [];
    list.push(id);
    buckets.set(label, list);
  }
  const ordered = [...buckets.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const ring = Math.max(28, Math.sqrt(main.length) * 6.5);
  ordered.forEach(([label, members], index) => {
    const angle = (Math.PI * 2 * index) / Math.max(ordered.length, 1) - Math.PI / 2;
    const cx = Math.cos(angle) * ring;
    const cy = Math.sin(angle) * ring;
    const spread = Math.max(4.5, Math.sqrt(members.length) * 2.4);
    members.forEach((id) => {
      const jitterA = hashUnit(`${id}:a`) * Math.PI * 2;
      const jitterR = spread * (0.18 + hashUnit(`${id}:r`) * 0.82);
      positions[id] = { x: cx + Math.cos(jitterA) * jitterR, y: cy + Math.sin(jitterA) * jitterR };
    });
    void label;
  });

  groups.slice(1).forEach((group, groupIndex) => {
    const spread = Math.max(2.2, Math.sqrt(group.length) * 1.6);
    group.forEach((id, index) => {
      const angle = (Math.PI * 2 * index) / Math.max(group.length, 1) + hashUnit(`${id}:sat`) * 0.2;
      const radius = group.length === 1 ? 0 : spread * (0.55 + hashUnit(`${id}:sr`) * 0.45);
      positions[id] = {
        x: Math.cos(angle) * radius + groupIndex * 0.01,
        y: Math.sin(angle) * radius,
      };
    });
  });
  return positions;
}

/** Place the giant web at the center and pack every satellite on spaced outer rings. */
export function packSatelliteComponents(
  groups: string[][],
  positions: Record<string, Point>,
  padding = 18,
): Record<string, Point> {
  if (groups.length < 2) return positions;
  const next = { ...positions };
  const main = groups[0];
  const mainBox = boundsOf(main, next);
  const cx = (mainBox.minX + mainBox.maxX) / 2;
  const cy = (mainBox.minY + mainBox.maxY) / 2;
  for (const id of main) {
    const point = next[id];
    if (!point) continue;
    next[id] = { x: point.x - cx, y: point.y - cy };
  }
  const placed: Box[] = [boundsOf(main, next)];
  const satellites = groups.slice(1).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));

  satellites.forEach((group, index) => {
    const box = boundsOf(group, next);
    const gx = (box.minX + box.maxX) / 2;
    const gy = (box.minY + box.maxY) / 2;
    const width = Math.max(box.maxX - box.minX, 2);
    const height = Math.max(box.maxY - box.minY, 2);
    let radius = Math.max(mainBox.maxX - mainBox.minX, mainBox.maxY - mainBox.minY) * 0.62 + padding + Math.max(width, height);
    let chosen: Point | null = null;
    for (let ring = 0; ring < 48 && !chosen; ring++) {
      const steps = Math.max(10, Math.round((Math.PI * 2 * radius) / Math.max(width, height, 8)));
      for (let step = 0; step < steps; step++) {
        const angle = (Math.PI * 2 * (step + (index % 3) * 0.17)) / steps - Math.PI / 2;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        const candidate: Box = {
          minX: x - width / 2,
          maxX: x + width / 2,
          minY: y - height / 2,
          maxY: y + height / 2,
        };
        if (placed.some((other) => overlaps(candidate, other, padding))) continue;
        chosen = { x, y };
        placed.push(candidate);
        break;
      }
      radius += Math.max(width, height) + padding;
    }
    const target = chosen ?? { x: radius, y: 0 };
    for (const id of group) {
      const point = next[id] ?? { x: 0, y: 0 };
      next[id] = { x: point.x - gx + target.x, y: point.y - gy + target.y };
    }
  });
  return next;
}
