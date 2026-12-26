import { describe, expect, it } from "vitest";
import { coarsenCommunities, communityGroups, louvainCommunities } from "./community";

describe("louvainCommunities", () => {
  it("separates two dense connection groups that share only a bridge", () => {
    const nodes = ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4"];
    const edges = [
      { source: "A1", target: "A2" },
      { source: "A2", target: "A3" },
      { source: "A3", target: "A4" },
      { source: "A4", target: "A1" },
      { source: "A1", target: "A3" },
      { source: "B1", target: "B2" },
      { source: "B2", target: "B3" },
      { source: "B3", target: "B4" },
      { source: "B4", target: "B1" },
      { source: "B1", target: "B3" },
      { source: "A1", target: "B1" },
    ];
    const labels = louvainCommunities(nodes, edges);
    expect(labels.get("A1")).toBe(labels.get("A2"));
    expect(labels.get("A2")).toBe(labels.get("A3"));
    expect(labels.get("B1")).toBe(labels.get("B2"));
    expect(labels.get("B2")).toBe(labels.get("B3"));
    expect(labels.get("A1")).not.toBe(labels.get("B1"));
  });

  it("coarsens many tiny communities toward a readable count", () => {
    const nodes = Array.from({ length: 24 }, (_, index) => `N${index}`);
    const edges = nodes.slice(1).map((id, index) => ({ source: nodes[index], target: id }));
    const labels = coarsenCommunities(nodes, edges, louvainCommunities(nodes, edges), 2, 6);
    expect(communityGroups(labels).length).toBeLessThanOrEqual(6);
  });
});
