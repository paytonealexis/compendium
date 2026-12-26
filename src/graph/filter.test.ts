import { describe, expect, it } from "vitest";
import { applyFilters, connectionTypesOf } from "./filter";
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

const base = { influence: "all" as const, includeWorks: false, hiddenCategories: [], hiddenConnections: [] };

describe("applyFilters", () => {
  it("keeps the focus and hides creators under the influence stop", () => {
    const all = applyFilters(graph, base);
    expect(all.nodes.map((node) => node.id)).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5"]);
    const twice = applyFilters(graph, { ...base, influence: "x2" });
    expect(twice.nodes.map((node) => node.id)).toEqual(["Q1", "Q3", "Q4", "Q5"]);
    const five = applyFilters(graph, { ...base, influence: "x5" });
    expect(five.nodes.map((node) => node.id)).toEqual(["Q1", "Q4", "Q5"]);
    const seven = applyFilters(graph, { ...base, influence: "x7" });
    expect(seven.nodes.map((node) => node.id)).toEqual(["Q1", "Q5"]);
  });

  it("hides a category family and a connection type", () => {
    const noArt = applyFilters(graph, { ...base, hiddenCategories: ["art"] });
    expect(noArt.nodes.map((node) => node.id)).toEqual(["Q1", "Q3"]);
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
});
