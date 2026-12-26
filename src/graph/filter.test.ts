import { describe, expect, it } from "vitest";
import {
  applyFilters,
  connectionStops,
  connectionTypesOf,
  filterGroup,
  pickRandomVisible,
  searchVisible,
  stopsFor,
} from "./filter";
import { layoutConnectionGraph } from "./layout";
import type { GraphResponse } from "./types";

const graph: GraphResponse = {
  focus: "Q1",
  nodes: [
    { id: "Q1", kind: "maker", label: "Priya", category: "ART", totalDegree: 16 },
    { id: "Q2", kind: "maker", label: "Once", category: "ART", totalDegree: 1 },
    { id: "Q3", kind: "maker", label: "Twice", category: "LIT", totalDegree: 2 },
    { id: "Q4", kind: "maker", label: "Five", category: "ART", totalDegree: 5 },
    { id: "Q5", kind: "maker", label: "Seven", category: "PHO", totalDegree: 7 },
    { id: "W1", kind: "work", label: "Poster", category: "FIL", totalDegree: 1 },
    { id: "W0", kind: "work", label: "Unlinked", category: "FIL", totalDegree: 0 },
  ],
  edges: [
    edge("E1", "Q2", "Q1", "admiration"),
    edge("E2", "Q3", "Q1", "influence"),
    edge("E3", "Q4", "Q1", "admiration"),
    edge("E4", "Q5", "Q1", "influence"),
    edge("C:W1:Q1", "W1", "Q1", "catalog"),
    edge("E5", "Q2", "Q1", "Collaboration"),
  ],
};

function edge(id: string, source: string, target: string, type: string) {
  return {
    id,
    source,
    target,
    type,
    qualifier: "",
    evidence_quote: "",
    source_url: "",
    source_title: "",
    confidence: "",
  };
}

const base = { connectionStop: 0, includeWorks: false, hiddenCategories: [], hiddenConnections: [] };

function degreesOf(data: GraphResponse): Map<string, number> {
  const degree = new Map<string, number>();
  for (const item of data.edges) {
    degree.set(item.source, (degree.get(item.source) ?? 0) + 1);
    degree.set(item.target, (degree.get(item.target) ?? 0) + 1);
  }
  return degree;
}

describe("applyFilters", () => {
  it("hides creators under the connections stop", () => {
    const all = applyFilters(graph, base);
    expect(all.nodes.map((node) => node.id)).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5"]);
    const stops = stopsFor(graph, base);
    expect(stops[0]).toBe(1);
    expect(stops[2]).toBeGreaterThanOrEqual(1);
    const tight = applyFilters(graph, { ...base, connectionStop: 4 });
    expect(tight.nodes.every((node) => (degreesOf(tight).get(node.id) ?? 0) >= 1)).toBe(true);
    expect(tight.edges.length === 0 || tight.nodes.length >= 2).toBe(true);
  });

  it("hides a category family and a connection type", () => {
    const noArt = applyFilters(graph, { ...base, hiddenCategories: ["art"] });
    expect(noArt.nodes.map((node) => node.id)).toEqual([]);
    const noInfluence = applyFilters(graph, { ...base, hiddenConnections: ["influence"] });
    expect(noInfluence.edges.map((item) => item.id)).toEqual(["E1", "E3", "E5"]);
    const noCollaboration = applyFilters(graph, { ...base, hiddenConnections: ["collaboration"] });
    expect(noCollaboration.edges.map((item) => item.id)).toEqual(["E1", "E2", "E3", "E4"]);
    expect(connectionTypesOf(graph.edges.map((item) => item.type))).toEqual([
      "admiration",
      "influence",
      "collaboration",
    ]);
  });

  it("shows a work only when included and its maker is still visible", () => {
    const shown = applyFilters(graph, { ...base, includeWorks: true });
    expect(shown.nodes.map((node) => node.id)).toContain("W1");
    expect(shown.nodes.map((node) => node.id)).not.toContain("W0");
    const hiddenCategory = applyFilters(graph, { ...base, includeWorks: true, hiddenCategories: ["film"] });
    expect(hiddenCategory.nodes.map((node) => node.id)).not.toContain("W1");
  });

  it("bridges makers that share a work and hides the work in creators-only mode", () => {
    const bridged: GraphResponse = {
      focus: null,
      nodes: [
        { id: "Q8", kind: "maker", label: "Ada", category: "ART", totalDegree: 1 },
        { id: "Q9", kind: "maker", label: "Bea", category: "FIL", totalDegree: 1 },
        { id: "W2", kind: "work", label: "Shared", category: "FIL", totalDegree: 2 },
      ],
      edges: [edge("C1", "Q8", "W2", "catalog"), edge("C2", "Q9", "W2", "catalog")],
    };
    const makersOnly = applyFilters(bridged, { ...base, includeWorks: false });
    expect(makersOnly.nodes.map((node) => node.id).sort()).toEqual(["Q8", "Q9"]);
    expect(makersOnly.nodes.every((node) => node.kind !== "work")).toBe(true);
    expect(makersOnly.edges).toHaveLength(1);
    expect([makersOnly.edges[0].source, makersOnly.edges[0].target].sort()).toEqual(["Q8", "Q9"]);
    const withWorks = applyFilters(bridged, { ...base, includeWorks: true });
    expect(withWorks.nodes.map((node) => node.id)).toContain("W2");
  });

  it("hides a genre and prunes other-genre nodes that lose every visible connection", () => {
    const mixed: GraphResponse = {
      focus: "F1",
      nodes: [
        { id: "F1", kind: "maker", label: "Film Hub", category: "FIL", totalDegree: 2 },
        { id: "A1", kind: "maker", label: "Art Only Film", category: "ART", totalDegree: 1 },
        { id: "A2", kind: "maker", label: "Art Pair", category: "ART", totalDegree: 1 },
        { id: "M1", kind: "maker", label: "Music Pair", category: "MUS", totalDegree: 1 },
      ],
      edges: [
        edge("E10", "A1", "F1", "influence"),
        edge("E11", "F1", "M1", "admiration"),
        edge("E12", "A2", "M1", "influence"),
      ],
    };
    const hiddenFilm = applyFilters(mixed, { ...base, hiddenCategories: ["film"] });
    expect(hiddenFilm.nodes.map((node) => node.id).sort()).toEqual(["A2", "M1"]);
    expect(hiddenFilm.nodes.every((node) => node.category !== "FIL")).toBe(true);
    const degree = degreesOf(hiddenFilm);
    expect(hiddenFilm.nodes.every((node) => (degree.get(node.id) ?? 0) >= 1)).toBe(true);
    expect(hiddenFilm.focus).toBeNull();
  });
});

describe("connectionStops", () => {
  it("raises the middle stop when most nodes have degree 1", () => {
    const nodes = [
      { id: "H", kind: "maker" as const, label: "Hub", category: "ART", totalDegree: 8 },
      ...Array.from({ length: 7 }, (_, index) => ({
        id: `L${index}`,
        kind: "maker" as const,
        label: `Leaf ${index}`,
        category: "ART",
        totalDegree: 1,
      })),
      { id: "A", kind: "maker" as const, label: "Pair A", category: "LIT", totalDegree: 2 },
      { id: "B", kind: "maker" as const, label: "Pair B", category: "LIT", totalDegree: 2 },
    ];
    const edges = [
      ...Array.from({ length: 7 }, (_, index) => edge(`E${index}`, "H", `L${index}`, "influence")),
      edge("EA", "A", "B", "admiration"),
      edge("EH", "H", "A", "influence"),
    ];
    const group = { focus: null, nodes, edges };
    const stops = connectionStops(group);
    expect(stops[0]).toBe(1);
    expect(stops[2]).toBeGreaterThanOrEqual(2);
    expect(stops).toEqual([...stops].sort((a, b) => a - b));
    const high = applyFilters(group, { ...base, connectionStop: 4 });
    expect(high.nodes.length).toBeGreaterThanOrEqual(2);
    expect(high.edges.length).toBeGreaterThanOrEqual(1);
    expect(high.nodes.every((node) => (degreesOf(high).get(node.id) ?? 0) >= 1)).toBe(true);
  });

  it("clamps a degree-1 pair so every stop stays usable", () => {
    const pair: GraphResponse = {
      focus: null,
      nodes: [
        { id: "Q8", kind: "maker", label: "Ada", category: "ART", totalDegree: 1 },
        { id: "Q9", kind: "maker", label: "Bea", category: "FIL", totalDegree: 1 },
      ],
      edges: [edge("E1", "Q8", "Q9", "influence")],
    };
    expect(connectionStops(pair)).toEqual([1, 1, 1, 1, 1]);
    const high = applyFilters(pair, { ...base, connectionStop: 4 });
    expect(high.nodes.map((node) => node.id).sort()).toEqual(["Q8", "Q9"]);
  });

  it("keeps the high end from blanking a graph that still has connected hubs", () => {
    const nodes = [
      { id: "H1", kind: "maker" as const, label: "Hub One", category: "FIL", totalDegree: 12 },
      { id: "H2", kind: "maker" as const, label: "Hub Two", category: "FIL", totalDegree: 11 },
      ...Array.from({ length: 10 }, (_, index) => ({
        id: `L${index}`,
        kind: "maker" as const,
        label: `Leaf ${index}`,
        category: "ART",
        totalDegree: 1,
      })),
    ];
    const edges = [
      edge("HH", "H1", "H2", "influence"),
      ...Array.from({ length: 10 }, (_, index) =>
        edge(`E${index}`, index < 5 ? "H1" : "H2", `L${index}`, "admiration"),
      ),
    ];
    const group = { focus: null, nodes, edges };
    const stops = connectionStops(group);
    expect(stops[4]).toBeGreaterThanOrEqual(stops[2]);
    const high = applyFilters(group, { ...base, connectionStop: 4 });
    expect(high.nodes.length).toBeGreaterThanOrEqual(2);
    expect(high.edges.length).toBeGreaterThanOrEqual(1);
    expect(high.nodes.some((node) => node.id === "H1" || node.id === "H2")).toBe(true);
  });
});

describe("filtered layout", () => {
  it("relayouts the remaining connected subgraph with no orphans", () => {
    const mixed: GraphResponse = {
      focus: null,
      nodes: [
        { id: "F1", kind: "maker", label: "Film Hub", category: "FIL", totalDegree: 3 },
        { id: "F2", kind: "maker", label: "Film Pair", category: "FIL", totalDegree: 1 },
        { id: "A1", kind: "maker", label: "Art Only Film", category: "ART", totalDegree: 1 },
        { id: "A2", kind: "maker", label: "Art A", category: "ART", totalDegree: 2 },
        { id: "A3", kind: "maker", label: "Art B", category: "ART", totalDegree: 2 },
        { id: "M1", kind: "maker", label: "Music A", category: "MUS", totalDegree: 2 },
        { id: "M2", kind: "maker", label: "Music B", category: "MUS", totalDegree: 1 },
      ],
      edges: [
        edge("E1", "F1", "F2", "influence"),
        edge("E2", "A1", "F1", "admiration"),
        edge("E3", "A2", "A3", "influence"),
        edge("E4", "A2", "M1", "admiration"),
        edge("E5", "M1", "M2", "influence"),
        edge("E6", "F1", "A3", "influence"),
      ],
    };
    const full = applyFilters(mixed, base);
    const hiddenFilm = applyFilters(mixed, { ...base, hiddenCategories: ["film"] });
    expect(hiddenFilm.nodes.every((node) => node.category !== "FIL")).toBe(true);
    expect(hiddenFilm.nodes.map((node) => node.id).sort()).toEqual(["A2", "A3", "M1", "M2"]);
    const degree = degreesOf(hiddenFilm);
    expect(hiddenFilm.nodes.every((node) => (degree.get(node.id) ?? 0) >= 1)).toBe(true);

    const laid = layoutConnectionGraph(
      hiddenFilm.nodes.map((node) => node.id),
      hiddenFilm.edges,
    );
    expect(Object.keys(laid.positions).sort()).toEqual(hiddenFilm.nodes.map((node) => node.id).sort());
    for (const id of hiddenFilm.nodes.map((node) => node.id)) {
      expect(Number.isFinite(laid.positions[id]?.x)).toBe(true);
      expect(Number.isFinite(laid.positions[id]?.y)).toBe(true);
    }
    const fullLaid = layoutConnectionGraph(
      full.nodes.map((node) => node.id),
      full.edges,
    );
    const moved = hiddenFilm.nodes.some((node) => {
      const before = fullLaid.positions[node.id];
      const after = laid.positions[node.id];
      return before && after && (before.x !== after.x || before.y !== after.y);
    });
    expect(moved).toBe(true);
  });
});

describe("visible random and search", () => {
  it("picks a visible hub above 8 connections and falls back to the highest visible degree", () => {
    const nodes = [
      { id: "H1", kind: "maker" as const, label: "Hub", category: "ART", totalDegree: 10 },
      ...Array.from({ length: 9 }, (_, index) => ({
        id: `L${index}`,
        kind: "maker" as const,
        label: `Leaf ${index}`,
        category: "ART",
        totalDegree: 1,
      })),
    ];
    const edges = Array.from({ length: 9 }, (_, index) => edge(`E${index}`, "H1", `L${index}`, "influence"));
    expect(pickRandomVisible(nodes, edges, () => 0)).toBe("H1");
    const pairNodes = nodes.slice(0, 2);
    const pairEdges = [edge("E0", "H1", "L0", "influence")];
    expect(["H1", "L0"]).toContain(pickRandomVisible(pairNodes, pairEdges, () => 0));
  });

  it("prefers currently visible search hits", () => {
    const nodes = graph.nodes;
    const visible = new Set(["Q3"]);
    expect(searchVisible(nodes, visible, "t").map((node) => node.id)).toEqual(["Q3"]);
    expect(searchVisible(nodes, new Set(), "priya")[0]?.id).toBe("Q1");
  });
});

describe("filterGroup", () => {
  it("computes stops from the genre-filtered group before the slider", () => {
    const group = filterGroup(graph, { ...base, hiddenCategories: ["lit"] });
    expect(group.nodes.map((node) => node.id)).not.toContain("Q3");
    expect(connectionStops(group)[0]).toBe(1);
  });
});
