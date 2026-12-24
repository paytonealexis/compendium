import { categoryFamily } from "./categories";
import type { GraphResponse } from "./types";

export type InfluenceStop = "all" | "x2" | "x3" | "x5" | "x7";
export type ConnectionType = "admiration" | "influence";

export const INFLUENCE_STOPS: InfluenceStop[] = ["all", "x2", "x3", "x5", "x7"];
export const CONNECTION_TYPES: ConnectionType[] = ["admiration", "influence"];

export interface FilterState {
  influence: InfluenceStop;
  includeWorks: boolean;
  hiddenCategories: string[];
  hiddenConnections: ConnectionType[];
}

export function minDegree(stop: InfluenceStop): number {
  if (stop === "x7") return 7;
  if (stop === "x5") return 5;
  if (stop === "x3") return 3;
  if (stop === "x2") return 2;
  return 1;
}

function edgeAllowed(type: string, hidden: Set<string>): boolean {
  const kind = type.trim().toLowerCase();
  if (kind === "admiration" || kind === "influence") return !hidden.has(kind);
  return true;
}

/**
 * Hide nodes under the influence stop or in a switched-off category.
 * The focus node stays. Works stay only when included and still tied to a visible node.
 * Admiration and influence edges can be switched off independently.
 */
export function applyFilters(data: GraphResponse, state: FilterState): GraphResponse {
  const hidden = new Set(state.hiddenCategories.map((category) => category.toLowerCase()));
  const hiddenConnections = new Set(state.hiddenConnections);
  const floor = minDegree(state.influence);
  const keep = new Set<string>();

  for (const node of data.nodes) {
    if (node.id === data.focus) {
      keep.add(node.id);
      continue;
    }
    if (node.kind === "work" && !state.includeWorks) continue;
    const family = categoryFamily(node.category);
    if (family && hidden.has(family)) continue;
    if (node.kind !== "work" && node.totalDegree < floor) continue;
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
      if (node.kind === "work" && node.id !== data.focus && keep.has(node.id) && !linked.has(node.id)) {
        keep.delete(node.id);
      }
    }
    edges = visibleEdges();
  }

  return {
    focus: data.focus,
    nodes: data.nodes.filter((node) => keep.has(node.id)),
    edges,
  };
}
