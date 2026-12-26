import { describe, expect, it } from "vitest";
import { connectedGroups, packSatelliteComponents, seedClusterPositions } from "./layout";

const edges = [
  { source: "A", target: "B" },
  { source: "B", target: "C" },
  { source: "C", target: "A" },
  { source: "X", target: "Y" },
];

describe("cluster layout", () => {
  it("seeds the main web and keeps a disconnected pair together", () => {
    const nodes = ["A", "B", "C", "X", "Y"];
    const groups = connectedGroups(nodes, edges);
    expect(groups[0].sort()).toEqual(["A", "B", "C"]);
    const seeded = seedClusterPositions(nodes, edges);
    const packed = packSatelliteComponents(groups, seeded, 8);
    const main = groups[0].map((id) => packed[id]);
    const pair = ["X", "Y"].map((id) => packed[id]);
    const mainMax = Math.max(...main.map((point) => Math.hypot(point.x, point.y)));
    const pairMin = Math.min(...pair.map((point) => Math.hypot(point.x, point.y)));
    expect(pairMin).toBeGreaterThan(mainMax);
    expect(Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y)).toBeLessThan(12);
  });
});
