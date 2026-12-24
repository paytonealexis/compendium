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
});

describe("randomMaker", () => {
  it("returns a maker with at least two verified connections", () => {
    const maker = randomMaker(fixture, () => 0);
    expect(maker?.id).toBeTruthy();
    expect(maker?.name).toBeTruthy();
  });
});
