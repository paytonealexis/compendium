import { describe, expect, it } from "vitest";
import { hopDistances } from "./component";
import { applyFilters, DEFAULT_CONNECTION_STOP } from "./filter";
import { connectedNeighborhood } from "./focus";
import { focusCardsOverlap, layoutFocusComponent, layoutFocusRadial, ring1OuterRadius } from "./layout";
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
    { id: "C", kind: "maker", label: "Two Hop", category: "LIT", totalDegree: 2 },
    { id: "D", kind: "maker", label: "Three Hop", category: "MUS", totalDegree: 1 },
    { id: "X", kind: "maker", label: "Other X", category: "MUS", totalDegree: 1 },
    { id: "Y", kind: "maker", label: "Other Y", category: "MUS", totalDegree: 1 },
  ],
  edges: [
    edge("E1", "S", "A", "influence"),
    edge("E2", "S", "B", "admiration"),
    edge("E3", "B", "C", "influence"),
    edge("E4", "C", "D", "admiration"),
    edge("E5", "X", "Y", "influence"),
  ],
};

const state = {
  connectionStop: DEFAULT_CONNECTION_STOP,
  includeWorks: false,
  hiddenCategories: [] as string[],
  hiddenConnections: [] as string[],
};

describe("connectedNeighborhood", () => {
  it("keeps the full connected component and hides a disconnected pair", () => {
    const focused = connectedNeighborhood(graph, { ...state, connectionStop: 0 }, "S");
    expect(focused.nodes.map((node) => node.id).sort()).toEqual(["A", "B", "C", "D", "S"]);
    expect(focused.nodes.map((node) => node.id)).not.toContain("X");
    expect(focused.nodes.map((node) => node.id)).not.toContain("Y");
  });

  it("keeps a degree-1 direct neighbor even when the overview slider is above 1+", () => {
    const overview = applyFilters(graph, state);
    expect(overview.nodes.map((node) => node.id)).not.toContain("A");
    const focused = connectedNeighborhood(graph, state, "S");
    expect(focused.nodes.map((node) => node.id)).toContain("A");
    expect(focused.nodes.map((node) => node.id)).toContain("S");
  });

  it("hides a direct neighbor whose genre is switched off", () => {
    const focused = connectedNeighborhood(graph, { ...state, hiddenCategories: ["art"] }, "S");
    expect(focused.nodes.map((node) => node.id).sort()).toEqual(["A", "S"]);
    expect(focused.nodes.map((node) => node.id)).not.toContain("B");
    expect(focused.nodes.map((node) => node.id)).not.toContain("C");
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
    for (const card of neighbors) {
      expect(Math.hypot(laid[card.id].x, laid[card.id].y)).toBeGreaterThan((selected.width + card.width) / 2 + 20);
    }
  });

  it("keeps a large direct-neighbor ring from overlapping", () => {
    const neighbors = Array.from({ length: 32 }, (_, index) => ({
      id: `N${index}`,
      width: 120 + (index % 5) * 12,
      height: 38,
    }));
    const selected = { id: "S", width: 168, height: 38 };
    const laid = layoutFocusRadial("S", neighbors, selected);
    expect(focusCardsOverlap(laid, [selected, ...neighbors])).toBe(false);
    for (const card of neighbors) {
      expect(Math.hypot(laid[card.id].x, laid[card.id].y)).toBeGreaterThan((selected.width + card.width) / 2 + 20);
    }
    const radii = neighbors.map((card) => Math.hypot(laid[card.id].x, laid[card.id].y));
    expect(Math.max(...radii)).toBeGreaterThan(Math.min(...radii) + 40);
    expect(Math.max(...radii)).toBeGreaterThan(Math.min(...radii) + 80);
  });
});

describe("layoutFocusComponent", () => {
  it("places hop 0 at the center, hop 1 on the inner ring, and deeper hops outside Ring 1", () => {
    const ids = graph.nodes.map((node) => node.id).filter((id) => id !== "X" && id !== "Y");
    const edges = graph.edges.filter((item) => ids.includes(item.source) && ids.includes(item.target));
    const { hops, parents } = hopDistances(ids, edges, "S");
    expect(hops.get("S")).toBe(0);
    expect(hops.get("A")).toBe(1);
    expect(hops.get("C")).toBe(2);
    expect(hops.get("D")).toBe(3);
    const cards = ids.map((id) => ({
      id,
      width: id === "S" ? 168 : 120,
      height: 38,
    }));
    const laid = layoutFocusComponent("S", hops, parents, cards);
    expect(laid.S).toEqual({ x: 0, y: 0 });
    const ring1 = cards.filter((card) => hops.get(card.id) === 1);
    const outer = ring1OuterRadius("S", laid, cards.filter((card) => (hops.get(card.id) ?? 9) <= 1));
    expect(focusCardsOverlap(laid, [cards.find((card) => card.id === "S")!, ...ring1])).toBe(false);
    for (const id of ["C", "D"]) {
      expect(Math.hypot(laid[id].x, laid[id].y)).toBeGreaterThan(outer);
    }
    expect(Math.hypot(laid.D.x, laid.D.y)).toBeGreaterThan(Math.hypot(laid.C.x, laid.C.y) - 8);
  });
});
