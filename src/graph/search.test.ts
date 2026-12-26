import { describe, expect, it } from "vitest";
import tables from "../../fixtures/tables.json";
import { randomMaker, searchMakers } from "./search";
import type { SheetTables } from "./types";

const fixture = tables as SheetTables;

describe("searchMakers", () => {
  it("finds makers by name and prefers a prefix match", () => {
    const hits = searchMakers(fixture, "priya");
    expect(hits[0]).toMatchObject({ id: "Q108301335", name: "Priya Kambli" });
    expect(searchMakers(fixture, "zzz")).toEqual([]);
  });

  it("omits makers whose verified edges do not resolve", () => {
    const tables: SheetTables = {
      makers: [
        { maker_id: "Q1", name: "Ada Lovelace", categories: "LIT" },
        { maker_id: "Q2", name: "Ada Isolated", categories: "ART" },
        { maker_id: "Q3", name: "Ada Broken", categories: "ART" },
      ],
      works: [],
      orgs: [],
      edges: [
        {
          edge_id: "E1",
          source_id: "Q1",
          source_kind: "maker",
          target_id: "Q9",
          target_kind: "maker",
          status: "verified",
        },
        {
          edge_id: "E2",
          source_id: "Q3",
          source_kind: "maker",
          target_id: "missing",
          target_kind: "maker",
          status: "verified",
        },
      ],
    };
    expect(searchMakers(tables, "ada").map((maker) => maker.id)).toEqual([]);
    tables.makers.push({ maker_id: "Q9", name: "Grace Hopper", categories: "LIT" });
    expect(searchMakers(tables, "ada").map((maker) => maker.id)).toEqual(["Q1"]);
    expect(randomMaker(tables, () => 0)?.id).toBe("Q1");
    expect(randomMaker({ ...tables, edges: [] }, () => 0)).toBeNull();
  });
});

describe("randomMaker", () => {
  it("returns a maker with more than 8 verified connections", () => {
    const maker = randomMaker(fixture, () => 0);
    expect(maker?.id).toBe("Q108301335");
    expect(randomMaker(fixture, () => 0, "Q108301335")?.id).toBe("Q108301335");
  });

  it("falls back to the highest-degree connected maker when no hub has more than 8", () => {
    const tables: SheetTables = {
      makers: [
        { maker_id: "Q1", name: "Ada Lovelace", categories: "LIT" },
        { maker_id: "Q2", name: "Grace Hopper", categories: "LIT" },
        { maker_id: "Q3", name: "Isolated", categories: "ART" },
      ],
      works: [],
      orgs: [],
      edges: [
        {
          edge_id: "E1",
          source_id: "Q1",
          source_kind: "maker",
          target_id: "Q2",
          target_kind: "maker",
          status: "verified",
        },
      ],
    };
    expect(randomMaker(tables, () => 0)?.id).toBe("Q1");
    expect(randomMaker(tables, () => 0.9)?.id).toBe("Q2");
  });

  it("picks only hubs above 8 connections and skips the current focus when another hub exists", () => {
    const makers = Array.from({ length: 12 }, (_, index) => ({
      maker_id: `H${index}`,
      name: `Hub ${index}`,
      categories: "ART",
    }));
    const edges = [];
    for (let hub = 0; hub < 2; hub++) {
      for (let leaf = 0; leaf < 9; leaf++) {
        edges.push({
          edge_id: `E${hub}-${leaf}`,
          source_id: `H${hub}`,
          source_kind: "maker",
          target_id: `H${2 + leaf}`,
          target_kind: "maker",
          status: "verified",
        });
      }
    }
    const tables: SheetTables = { makers, works: [], orgs: [], edges };
    const picked = randomMaker(tables, () => 0, "H0");
    expect(picked?.id).toBe("H1");
    expect(["H0", "H1"]).toContain(randomMaker(tables, () => 0)?.id);
  });
});
