import { describe, expect, it } from "vitest";
import { applyFilters, categoriesIn } from "./filter";
import type { GraphResponse } from "./types";

const graph: GraphResponse = {
  focus: "Q1",
  nodes: [
    { id: "Q1", kind: "maker", label: "Priya", category: "ART", totalDegree: 16 },
    { id: "Q2", kind: "maker", label: "Once", category: "ART", totalDegree: 1 },
    { id: "Q3", kind: "maker", label: "Twice", category: "LIT", totalDegree: 2 },
    { id: "Q4", kind: "maker", label: "Seven", category: "ART", totalDegree: 7 },
    { id: "W1", kind: "work", label: "Poster", category: "FIL", totalDegree: 0 },
  ],
  edges: [
    {
      id: "E1",
      source: "Q2",
      target: "Q1",
      type: "admiration",
      qualifier: "",
      evidence_quote: "",
      source_url: "",
      source_title: "",
      confidence: "",
    },
    {
      id: "E2",
      source: "Q3",
      target: "Q1",
      type: "admiration",
      qualifier: "",
      evidence_quote: "",
      source_url: "",
      source_title: "",
      confidence: "",
    },
    {
      id: "E3",
      source: "Q4",
      target: "Q1",
      type: "admiration",
      qualifier: "",
      evidence_quote: "",
      source_url: "",
      source_title: "",
      confidence: "",
    },
    {
      id: "C:W1:Q1",
      source: "W1",
      target: "Q1",
      type: "catalog",
      qualifier: "catalogued",
      evidence_quote: "",
      source_url: "",
      source_title: "",
      confidence: "",
    },
  ],
};

describe("applyFilters", () => {
  it("keeps the focus and hides creators under the influence stop", () => {
    const all = applyFilters(graph, { influence: "all", includeWorks: false, hiddenCategories: [] });
    expect(all.nodes.map((node) => node.id)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
    const twice = applyFilters(graph, { influence: "x2", includeWorks: false, hiddenCategories: [] });
    expect(twice.nodes.map((node) => node.id)).toEqual(["Q1", "Q3", "Q4"]);
    const seven = applyFilters(graph, { influence: "x7", includeWorks: false, hiddenCategories: [] });
    expect(seven.nodes.map((node) => node.id)).toEqual(["Q1", "Q4"]);
    expect(seven.edges.map((edge) => edge.id)).toEqual(["E3"]);
  });

  it("shows a work only when included and its maker is still visible", () => {
    const shown = applyFilters(graph, { influence: "all", includeWorks: true, hiddenCategories: [] });
    expect(shown.nodes.map((node) => node.id)).toContain("W1");
    const hiddenCategory = applyFilters(graph, { influence: "all", includeWorks: true, hiddenCategories: ["FIL"] });
    expect(hiddenCategory.nodes.map((node) => node.id)).not.toContain("W1");
  });

  it("lists categories present in the loaded graph", () => {
    expect(categoriesIn(graph)).toEqual(["ART", "FIL", "LIT"]);
  });
});
