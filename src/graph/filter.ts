import { categoryFamily } from "./categories";
import type { GraphNode, GraphResponse } from "./types";

export type ConnectionType = string;

export const CONNECTION_STOPS = 5;
export const DEFAULT_CONNECTION_STOP = 2;
export const CONNECTION_TYPES: ConnectionType[] = ["admiration", "influence"];

export function connectionType(value: string): string {
  return value.trim().toLowerCase();
}

/** Admiration and influence stay first. Any other sheet type is appended in name order. */
export function connectionTypesOf(types: Iterable<string>): string[] {
  const extra = new Set<string>();
  for (const value of types) {
    const kind = connectionType(value);
    if (!kind || kind === "catalog" || CONNECTION_TYPES.includes(kind)) continue;
    extra.add(kind);
  }
  return [...CONNECTION_TYPES, ...[...extra].sort()];
}

export interface FilterState {
  connectionStop: number;
  includeWorks: boolean;
  hiddenCategories: string[];
  hiddenConnections: ConnectionType[];
}

export function clampStopIndex(stop: number): number {
  if (!Number.isFinite(stop)) return DEFAULT_CONNECTION_STOP;
  return Math.min(CONNECTION_STOPS - 1, Math.max(0, Math.round(stop)));
}

function edgeAllowed(type: string, hidden: Set<string>): boolean {
  const kind = connectionType(type);
  if (!kind || kind === "catalog") return true;
  return !hidden.has(kind);
}

export function activeDegrees(edges: { source: string; target: string }[]): Map<string, number> {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    if (edge.target !== edge.source) degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  return degree;
}

function pruneOrphans(keep: Set<string>, edges: GraphResponse["edges"]): GraphResponse["edges"] {
  const connected = new Set<string>();
  for (const edge of edges) {
    connected.add(edge.source);
    connected.add(edge.target);
  }
  for (const id of [...keep]) {
    if (!connected.has(id)) keep.delete(id);
  }
  return edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
}

/**
 * Visible connected subgraph after genre, works, and connection-type filters.
 * The connections slider is applied later, against this group's active degrees.
 */
export function filterGroup(data: GraphResponse, state: FilterState): GraphResponse {
  const hidden = new Set(state.hiddenCategories.map((category) => category.toLowerCase()));
  const hiddenConnections = new Set(state.hiddenConnections.map(connectionType));
  const keep = new Set<string>();

  for (const node of data.nodes) {
    if (node.totalDegree < 1) continue;
    if (node.kind === "work" && !state.includeWorks) continue;
    const family = categoryFamily(node.category);
    if (family && hidden.has(family)) continue;
    keep.add(node.id);
  }

  const visibleEdges = () =>
    data.edges.filter(
      (edge) => keep.has(edge.source) && keep.has(edge.target) && edgeAllowed(edge.type, hiddenConnections),
    );

  let edges = visibleEdges();
  if (state.includeWorks) {
    const linked = new Set<string>();
    for (const edge of edges) {
      linked.add(edge.source);
      linked.add(edge.target);
    }
    for (const node of data.nodes) {
      if (node.kind === "work" && keep.has(node.id) && !linked.has(node.id)) keep.delete(node.id);
    }
    edges = pruneOrphans(keep, visibleEdges());
  } else {
    const byId = new Map(data.nodes.map((node) => [node.id, node]));
    const neighbors = new Map<string, string[]>();
    for (const edge of data.edges) {
      if (!edgeAllowed(edge.type, hiddenConnections)) continue;
      const source = neighbors.get(edge.source) ?? [];
      source.push(edge.target);
      neighbors.set(edge.source, source);
      const target = neighbors.get(edge.target) ?? [];
      target.push(edge.source);
      neighbors.set(edge.target, target);
    }
    const linked = new Set(edges.map((edge) => `${edge.source}|${edge.target}`));
    const bridges: GraphResponse["edges"] = [];
    for (const node of data.nodes) {
      if (node.kind !== "work") continue;
      const makers = [
        ...new Set((neighbors.get(node.id) ?? []).filter((id) => keep.has(id) && byId.get(id)?.kind !== "work")),
      ].sort();
      for (let i = 0; i < makers.length; i++) {
        for (let j = i + 1; j < makers.length; j++) {
          const source = makers[i];
          const target = makers[j];
          const key = `${source}|${target}`;
          const reverse = `${target}|${source}`;
          if (linked.has(key) || linked.has(reverse)) continue;
          linked.add(key);
          bridges.push({
            id: `bridge:${node.id}:${source}:${target}`,
            source,
            target,
            type: "relation",
            qualifier: "",
            evidence_quote: "",
            source_url: "",
            source_title: "",
            confidence: "",
          });
        }
      }
    }
    edges = pruneOrphans(keep, [...edges, ...bridges]);
  }

  return {
    focus: data.focus && keep.has(data.focus) ? data.focus : null,
    nodes: data.nodes.filter((node) => keep.has(node.id)),
    edges,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 1;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 1;
}

function medianOf(sorted: number[]): number {
  if (sorted.length === 0) return 1;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 1;
  return Math.round(((sorted[mid - 1] ?? 1) + (sorted[mid] ?? 1)) / 2);
}

function makerDegrees(group: GraphResponse): number[] {
  const degree = activeDegrees(group.edges);
  return group.nodes
    .filter((node) => node.kind !== "work")
    .map((node) => degree.get(node.id) ?? 0)
    .filter((value) => value >= 1)
    .sort((a, b) => a - b);
}

function survives(group: GraphResponse, threshold: number): boolean {
  const degree = activeDegrees(group.edges);
  const keep = new Set(
    group.nodes
      .filter((node) => node.kind === "work" || (degree.get(node.id) ?? 0) >= threshold)
      .map((node) => node.id),
  );
  const edges = group.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
  const connected = new Set<string>();
  for (const edge of edges) {
    connected.add(edge.source);
    connected.add(edge.target);
  }
  const remaining = [...keep].filter((id) => connected.has(id));
  return remaining.length >= 2 && edges.length >= 1;
}

function highestSurviving(group: GraphResponse, floor: number, ceiling: number): number {
  let threshold = Math.max(floor, ceiling);
  while (threshold > floor && !survives(group, threshold)) threshold -= 1;
  return Math.max(floor, threshold);
}

function interpolate(low: number, high: number): number {
  return Math.round((low + high) / 2);
}

function spreadStops(low: number, mid: number, high: number): [number, number, number, number, number] {
  let stop1 = interpolate(low, mid);
  let stop3 = interpolate(mid, high);
  stop1 = Math.min(mid, Math.max(low, stop1));
  stop3 = Math.min(high, Math.max(mid, stop3));
  if (mid - low >= 2 && stop1 <= low) stop1 = low + 1;
  if (mid - low >= 2 && stop1 >= mid) stop1 = mid - 1;
  if (high - mid >= 2 && stop3 <= mid) stop3 = mid + 1;
  if (high - mid >= 2 && stop3 >= high) stop3 = high - 1;
  return [low, stop1, mid, stop3, high];
}

/** Five monotonic connection thresholds for the current filter group. */
export function connectionStops(group: GraphResponse): [number, number, number, number, number] {
  const degrees = makerDegrees(group);
  if (degrees.length === 0) return [1, 1, 1, 1, 1];

  const stop0 = 1;
  const ones = degrees.filter((value) => value === 1).length;
  let stop2 = medianOf(degrees);
  if ((stop2 < 2 || ones / degrees.length > 0.5) && degrees.some((value) => value >= 2)) {
    stop2 = Math.max(2, medianOf(degrees.filter((value) => value >= 2)));
  }
  stop2 = Math.max(stop0, stop2);
  stop2 = highestSurviving(group, stop0, stop2);

  const maxDegree = degrees[degrees.length - 1] ?? 1;
  const p95 = Math.max(stop2, percentile(degrees, 0.95));
  let stop4 = highestSurviving(group, stop2, Math.min(maxDegree, p95));
  if (stop4 <= stop2) stop4 = highestSurviving(group, stop2, maxDegree);
  stop4 = Math.max(stop2, stop4);

  return spreadStops(stop0, stop2, stop4);
}

export function stopsFor(data: GraphResponse, state: FilterState): [number, number, number, number, number] {
  return connectionStops(filterGroup(data, state));
}

export function thresholdFor(data: GraphResponse, state: FilterState): number {
  const stops = stopsFor(data, state);
  return stops[clampStopIndex(state.connectionStop)] ?? 1;
}

function applyThreshold(group: GraphResponse, floor: number): GraphResponse {
  if (floor <= 1) return group;
  const degree = activeDegrees(group.edges);
  const keep = new Set(
    group.nodes
      .filter((node) => node.kind === "work" || (degree.get(node.id) ?? 0) >= floor)
      .map((node) => node.id),
  );
  const edges = pruneOrphans(
    keep,
    group.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
  );
  return {
    focus: group.focus && keep.has(group.focus) ? group.focus : null,
    nodes: group.nodes.filter((node) => keep.has(node.id)),
    edges,
  };
}

/**
 * Hide nodes in a switched-off category, apply the connections stop,
 * and drop every node that has no remaining visible edge.
 */
export function applyFilters(data: GraphResponse, state: FilterState): GraphResponse {
  const group = filterGroup(data, state);
  const floor = thresholdFor(data, state);
  return applyThreshold(group, floor);
}

export function pickRandomVisible(
  nodes: GraphNode[],
  edges: { source: string; target: string }[],
  random: () => number = Math.random,
  exceptId?: string | null,
): string | null {
  const degree = activeDegrees(edges);
  const connected = nodes.filter((node) => node.kind !== "work" && (degree.get(node.id) ?? 0) >= 1);
  if (connected.length === 0) return null;
  let pool = connected.filter((node) => (degree.get(node.id) ?? 0) > 8);
  if (pool.length === 0) {
    const highest = Math.max(...connected.map((node) => degree.get(node.id) ?? 0));
    pool = connected.filter((node) => (degree.get(node.id) ?? 0) === highest);
  }
  if (exceptId && pool.length > 1) {
    const without = pool.filter((node) => node.id !== exceptId);
    if (without.length > 0) pool = without;
  }
  return pool[Math.floor(random() * pool.length)]?.id ?? null;
}

export function searchVisible(
  nodes: GraphNode[],
  visibleIds: Set<string>,
  query: string,
  limit = 8,
): GraphNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits = nodes.filter(
    (node) => node.kind !== "work" && node.totalDegree >= 1 && node.label.toLowerCase().includes(needle),
  );
  hits.sort((a, b) => {
    const aVisible = visibleIds.has(a.id) ? 0 : 1;
    const bVisible = visibleIds.has(b.id) ? 0 : 1;
    const aPrefix = a.label.toLowerCase().startsWith(needle) ? 0 : 1;
    const bPrefix = b.label.toLowerCase().startsWith(needle) ? 0 : 1;
    return aVisible - bVisible || aPrefix - bPrefix || a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  });
  const visible = hits.filter((node) => visibleIds.has(node.id));
  return (visible.length > 0 ? visible : hits).slice(0, limit);
}
