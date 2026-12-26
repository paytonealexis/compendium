import { describe, expect, it } from "vitest";
import { connectedComponent } from "./component";

const nodes = ["A", "B", "C", "D", "X", "Y"];
const edges = [
  { source: "A", target: "B" },
  { source: "B", target: "C" },
  { source: "C", target: "D" },
  { source: "X", target: "Y" },
];

describe("connectedComponent", () => {
  it("includes 1-hop, 2-hop, and 3-hop nodes and excludes a disconnected pair", () => {
    const component = connectedComponent(nodes, edges, "A");
    expect([...component].sort()).toEqual(["A", "B", "C", "D"]);
    expect(component.has("X")).toBe(false);
    expect(component.has("Y")).toBe(false);
  });

  it("returns only the start node when it has no edges", () => {
    expect([...connectedComponent(nodes, edges, "missing")]).toEqual([]);
    expect([...connectedComponent(["solo"], [], "solo")]).toEqual(["solo"]);
  });

  it("walks reverse edges so a 3-hop chain stays in one component", () => {
    const reverse = [
      { source: "B", target: "A" },
      { source: "C", target: "B" },
      { source: "D", target: "C" },
      { source: "Y", target: "X" },
    ];
    expect([...connectedComponent(nodes, reverse, "D")].sort()).toEqual(["A", "B", "C", "D"]);
  });
});
