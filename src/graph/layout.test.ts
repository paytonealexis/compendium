import { describe, expect, it } from "vitest";
import { connectedGroups, layoutConnectionGraph, seedClusterPositions } from "./layout";

const edges = [
  { source: "A1", target: "A2" },
  { source: "A2", target: "A3" },
  { source: "A3", target: "A1" },
  { source: "A1", target: "A4" },
  { source: "B1", target: "B2" },
  { source: "B2", target: "B3" },
  { source: "B3", target: "B1" },
  { source: "B1", target: "B4" },
  { source: "A1", target: "B1" },
  { source: "X", target: "Y" },
];

describe("cluster layout", () => {
  it("spaces connection communities apart and keeps a disconnected pair outside", () => {
    const nodes = ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4", "X", "Y"];
    const groups = connectedGroups(nodes, edges);
    expect(groups[0]).toHaveLength(8);
    const laid = layoutConnectionGraph(nodes, edges);
    const a = ["A1", "A2", "A3", "A4"].map((id) => laid.positions[id]);
    const b = ["B1", "B2", "B3", "B4"].map((id) => laid.positions[id]);
    const ac = {
      x: a.reduce((sum, point) => sum + point.x, 0) / a.length,
      y: a.reduce((sum, point) => sum + point.y, 0) / a.length,
    };
    const bc = {
      x: b.reduce((sum, point) => sum + point.x, 0) / b.length,
      y: b.reduce((sum, point) => sum + point.y, 0) / b.length,
    };
    expect(Math.hypot(ac.x - bc.x, ac.y - bc.y)).toBeGreaterThan(20);
    const pair = ["X", "Y"].map((id) => laid.positions[id]);
    const mainMax = Math.max(...groups[0].map((id) => Math.hypot(laid.positions[id].x, laid.positions[id].y)));
    expect(Math.min(...pair.map((point) => Math.hypot(point.x, point.y)))).toBeGreaterThan(mainMax * 0.6);
    expect(seedClusterPositions(nodes, edges).A1).toEqual(laid.positions.A1);
  });
});
