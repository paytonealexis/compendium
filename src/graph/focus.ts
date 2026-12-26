import { filterGroup, type FilterState } from "./filter";
import type { GraphResponse } from "./types";

/**
 * Selected node plus its direct connections after genre, works, and type filters.
 * The overview connections slider does not drop a direct neighbor.
 */
export function directNeighborhood(data: GraphResponse, state: FilterState, selected: string): GraphResponse {
  const group = filterGroup({ ...data, focus: selected }, state);
  const byId = new Map(group.nodes.map((node) => [node.id, node]));
  if (!byId.has(selected)) return { focus: null, nodes: [], edges: [] };

  const neighbors = new Map<string, string[]>();
  for (const edge of group.edges) {
    const source = neighbors.get(edge.source) ?? [];
    source.push(edge.target);
    neighbors.set(edge.source, source);
    const target = neighbors.get(edge.target) ?? [];
    target.push(edge.source);
    neighbors.set(edge.target, target);
  }

  const keep = new Set<string>([selected]);
  for (const next of neighbors.get(selected) ?? []) {
    keep.add(next);
    if (byId.get(next)?.kind === "work") {
      for (const maker of neighbors.get(next) ?? []) {
        if (byId.get(maker)?.kind !== "work") keep.add(maker);
      }
    }
  }

  const edges = group.edges.filter((edge) => {
    if (!keep.has(edge.source) || !keep.has(edge.target)) return false;
    if (edge.source === selected || edge.target === selected) return true;
    const sourceWork = byId.get(edge.source)?.kind === "work";
    const targetWork = byId.get(edge.target)?.kind === "work";
    return sourceWork || targetWork;
  });

  const linked = new Set<string>();
  for (const edge of edges) {
    linked.add(edge.source);
    linked.add(edge.target);
  }
  for (const id of [...keep]) {
    if (id !== selected && !linked.has(id)) keep.delete(id);
  }

  return {
    focus: selected,
    nodes: group.nodes.filter((node) => keep.has(node.id)),
    edges: edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
  };
}

export function directNeighborIds(data: GraphResponse, selected: string): string[] {
  const ids = new Set<string>();
  for (const edge of data.edges) {
    if (edge.source === selected && edge.target !== selected) ids.add(edge.target);
    if (edge.target === selected && edge.source !== selected) ids.add(edge.source);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}
