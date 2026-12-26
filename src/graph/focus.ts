import { connectedComponent } from "./component";
import { filterGroup, type FilterState } from "./filter";
import type { GraphResponse } from "./types";

/**
 * The selected node's full connected component after genre, works, and type filters.
 * The overview connections slider does not drop a direct neighbor.
 */
export function connectedNeighborhood(data: GraphResponse, state: FilterState, selected: string): GraphResponse {
  const group = filterGroup({ ...data, focus: selected }, state);
  if (!group.nodes.some((node) => node.id === selected)) return { focus: null, nodes: [], edges: [] };
  const keep = connectedComponent(
    group.nodes.map((node) => node.id),
    group.edges,
    selected,
  );
  return {
    focus: selected,
    nodes: group.nodes.filter((node) => keep.has(node.id)),
    edges: group.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
  };
}

/** @deprecated Use connectedNeighborhood. Kept for older imports during the focus-view switch. */
export function directNeighborhood(data: GraphResponse, state: FilterState, selected: string): GraphResponse {
  return connectedNeighborhood(data, state, selected);
}

export function directNeighborIds(data: GraphResponse, selected: string): string[] {
  const ids = new Set<string>();
  for (const edge of data.edges) {
    if (edge.source === selected && edge.target !== selected) ids.add(edge.target);
    if (edge.target === selected && edge.source !== selected) ids.add(edge.source);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}
