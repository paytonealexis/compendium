import { describe, expect, it } from "vitest";
import { applyFilters, DEFAULT_CONNECTION_STOP } from "./filter";
import { directNeighborhood } from "./focus";
import { focusCardsOverlap, layoutFocusRadial } from "./layout";
import type { GraphResponse } from "./types";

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

const graph: GraphResponse = {
  focus: null,
  nodes: [
    { id: "S", kind: "maker", label: "Selected", category: "FIL", totalDegree: 3 },
    { id: "A", kind: "maker", label: "Direct A", category: "FIL", totalDegree: 1 },
    { id: "B", kind: "maker", label: "Direct B", category: "ART", totalDegree: 2 },
    { id: "C", kind: "maker", label: "Two Hop", category: "LIT", totalDegree: 1 },
    { id: "D", kind: "maker", label: "Other", category: "MUS", totalDegree: 1 },
  ],
  edges: [
    edge("E1", "S", "A", "influence"),
    edge("E2", "S", "B", "admiration"),
    edge("E3", "B", "C", "influence"),
    edge("E4", "D", "C", "admiration"),
  ],
};

const state = {
  connectionStop: DEFAULT_CONNECTION_STOP,
  includeWorks: false,
  hiddenCategories: [] as string[],
  hiddenConnections: [] as string[],
};

describe("directNeighborhood", () => {
  it("keeps the selected node and 1-hop neighbors and hides 2-hop nodes", () => {
    const focused = directNeighborhood(graph, { ...state, connectionStop: 0 }, "S");
    expect(focused.nodes.map((node) => node.id).sort()).toEqual(["A", "B", "S"]);
    expect(focused.nodes.map((node) => node.id)).not.toContain("C");
    expect(focused.edges.every((item) => item.source === "S" || item.target === "S")).toBe(true);
  });

  it("keeps a degree-1 direct neighbor even when the overview slider is above 1+", () => {
    const overview = applyFilters(graph, state);
    expect(overview.nodes.map((node) => node.id)).not.toContain("A");
    const focused = directNeighborhood(graph, state, "S");
    expect(focused.nodes.map((node) => node.id).sort()).toEqual(["A", "B", "S"]);
  });

  it("hides a direct neighbor whose genre is switched off", () => {
    const focused = directNeighborhood(graph, { ...state, hiddenCategories: ["art"] }, "S");
    expect(focused.nodes.map((node) => node.id).sort()).toEqual(["A", "S"]);
  });
});

describe("layoutFocusRadial", () => {
  it("centers the selected node and separates neighbor cards", () => {
    const neighbors = [
      { id: "A", width: 132, height: 38 },
      { id: "B", width: 148, height: 38 },
      { id: "C", width: 120, height: 38 },
      { id: "D", width: 156, height: 38 },
      { id: "E", width: 140, height: 38 },
      { id: "F", width: 128, height: 38 },
      { id: "G", width: 150, height: 38 },
      { id: "H", width: 136, height: 38 },
      { id: "I", width: 144, height: 38 },
    ];
    const selected = { id: "S", width: 168, height: 38 };
    const laid = layoutFocusRadial("S", neighbors, selected);
    expect(laid.S).toEqual({ x: 0, y: 0 });
    expect(Object.keys(laid).sort()).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "I", "S"]);
    const xs = neighbors.map((card) => laid[card.id].x);
    const ys = neighbors.map((card) => laid[card.id].y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(Math.max(...ys) - Math.min(...ys));
    expect(focusCardsOverlap(laid, [selected, ...neighbors])).toBe(false);
  });
});
