import { primaryCategory } from "./categories";
import type { GraphResponse } from "./types";

export type InfluenceStop = "all" | "x2" | "x7";

export interface FilterState {
  influence: InfluenceStop;
  includeWorks: boolean;
  hiddenCategories: string[];
}

const MAIN_CATEGORIES = ["ART", "FIL", "LIT", "MUS"];

export function minDegree(stop: InfluenceStop): number {
  if (stop === "x7") return 7;
  if (stop === "x2") return 2;
  return 1;
}

/** Categories present on the loaded neighborhood, main codes first. */
export function categoriesIn(data: GraphResponse): string[] {
  const seen = new Set<string>();
  for (const node of data.nodes) {
    const category = primaryCategory(node.category);
    if (category) seen.add(category);
  }
  const main = MAIN_CATEGORIES.filter((category) => seen.has(category));
  const rest = [...seen].filter((category) => !MAIN_CATEGORIES.includes(category)).sort();
  return [...main, ...rest];
}

/**
 * Hide nodes under the influence stop or in a switched-off category.
 * The focus node stays. Works stay only when included and still tied to a visible node.
 */
export function applyFilters(data: GraphResponse, state: FilterState): GraphResponse {
  const hidden = new Set(state.hiddenCategories.map((category) => category.toUpperCase()));
  const floor = minDegree(state.influence);
  const keep = new Set<string>();

  for (const node of data.nodes) {
    if (node.id === data.focus) {
      keep.add(node.id);
      continue;
    }
    if (node.kind === "work" && !state.includeWorks) continue;
    const category = primaryCategory(node.category);
    if (category && hidden.has(category)) continue;
    if (node.kind !== "work" && node.totalDegree < floor) continue;
    keep.add(node.id);
  }

  let edges = data.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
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
    edges = data.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
  }

  return {
    focus: data.focus,
    nodes: data.nodes.filter((node) => keep.has(node.id)),
    edges,
  };
}
