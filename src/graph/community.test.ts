import { describe, expect, it } from "vitest";
import { labelCommunities } from "./community";

describe("labelCommunities", () => {
  it("labels every node and keeps a disconnected pair out of the main group", () => {
    const nodes = ["A1", "A2", "A3", "B1", "B2", "B3", "X", "Y"];
    const edges = [
      { source: "A1", target: "A2" },
      { source: "A2", target: "A3" },
      { source: "A3", target: "A1" },
      { source: "B1", target: "B2" },
      { source: "B2", target: "B3" },
      { source: "B3", target: "B1" },
      { source: "A1", target: "B1" },
      { source: "X", target: "Y" },
    ];
    const labels = labelCommunities(nodes, edges);
    expect([...labels.keys()].sort()).toEqual([...nodes].sort());
    expect(labels.get("X")).not.toBe(labels.get("A1"));
    expect(labels.get("Y")).not.toBe(labels.get("B1"));
  });
});
