import { categoryFamily } from "./categories";
import type { GraphResponse } from "./types";

export type InfluenceStop = "all" | "x2" | "x3" | "x5" | "x7";
export type ConnectionType = string;

export const INFLUENCE_STOPS: InfluenceStop[] = ["all", "x2", "x3", "x5", "x7"];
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
  const kind = connectionType(type);
  if (!kind || kind === "catalog") return true;
  return !hidden.has(kind);
}

/**
 * Hide nodes under the influence stop or in a switched-off category.
 * The focus node stays. Works stay only when included and still tied to a visible node.
 * Admiration and influence edges can be switched off independently.
 */
export function applyFilters(data: GraphResponse, state: FilterState): GraphResponse {
  const hidden = new Set(state.hiddenCategories.map((category) => category.toLowerCase()));
  const hiddenConnections = new Set(state.hiddenConnections.map(connectionType));
  const floor = minDegree(state.influence);
  const keep = new Set<string>();

  for (const node of data.nodes) {
    if (node.totalDegree < 1) continue;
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
      const makers = [...new Set((neighbors.get(node.id) ?? []).filter((id) => keep.has(id) && byId.get(id)?.kind !== "work"))].sort();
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
    edges = [...edges, ...bridges];
    const connected = new Set<string>();
    for (const edge of edges) {
      connected.add(edge.source);
      connected.add(edge.target);
    }
    for (const id of [...keep]) {
      if (id === data.focus) continue;
      if (!connected.has(id)) keep.delete(id);
    }
    edges = edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
  }

  return {
    focus: data.focus,
    nodes: data.nodes.filter((node) => keep.has(node.id)),
    edges,
  };
}
