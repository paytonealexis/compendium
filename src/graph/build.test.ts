import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import tables from "../../fixtures/tables.json";
import { categoryColor, NEUTRAL_CATEGORY } from "./categories";
import { buildNeighborhood, rowsFromValues } from "./build";
import { GRAPH_CACHE_CONTROL } from "./http";
import { DEFAULT_FOCUS_ID, GraphBuildError, type SheetTables } from "./types";

const fixture = tables as SheetTables;

function row(values: Record<string, string>): Record<string, string> {
  return values;
}

describe("rowsFromValues", () => {
  it("reads cells by header name and keeps the first duplicate header", () => {
    const rows = rowsFromValues([
      ["notes", "maker_id", "name", "name", "categories"],
      ["later", "Q1", "Ada", "ignored", "LIT"],
      ["", "", "", "", ""],
    ]);
    expect(rows).toEqual([{ notes: "later", maker_id: "Q1", name: "Ada", categories: "LIT" }]);
  });
});

describe("buildNeighborhood", () => {
  const sample: SheetTables = {
    makers: [
      row({
        maker_id: "Q1",
        name: "Ada",
        categories: "LIT",
        short_description: "poet",
        subtitle: "ignored subtitle",
        role: "ignored role",
        summary: "Ada writes poems.",
        "Check Status": "unchecked",
      }),
      row({ maker_id: "Q2", name: "Ada", categories: "ART; FIL", "Check Status": "flagged" }),
      row({ maker_id: "", name: "dropped: out of scope", categories: "ART", "Check Status": "" }),
      row({ maker_id: "M-000001", name: "Bea", categories: "MUS", "Check Status": "unchecked" }),
    ],
    works: [
      row({
        work_id: "Q9",
        title: "Lamp",
        category: "FIL",
        maker_ids: "Q1",
        short_description: "short film",
        summary: "A lamp in a room.",
        "Check Status": "unchecked",
      }),
      row({ work_id: "Q10", title: "Poster", category: "ART", maker_ids: "Q1", "Check Status": "unchecked" }),
    ],
    orgs: [
      row({
        org_id: "Q8",
        name: "Band",
        category: "MUS",
        short_description: "duo",
        kind: "ignored kind",
        summary: "Band plays together.",
        "Check Status": "unchecked",
      }),
    ],
    edges: [
      row({
        edge_id: "E1",
        source_id: "Q2",
        source_kind: "maker",
        target_id: "Q1",
        target_kind: "maker",
        type: "Influence",
        qualifier: "",
        role: "cited",
        evidence_quote: "from ada",
        source_url: "https://example.test/ada",
        source_title: "Ada interview",
        confidence: "stated",
        status: "verified",
      }),
      row({
        edge_id: "E2",
        source_id: "Q9",
        source_kind: "work",
        target_id: "Q1",
        target_kind: "maker",
        type: "admiration",
        qualifier: "cited",
        evidence_quote: "the lamp",
        source_url: "https://example.test/lamp",
        source_title: "Lamp note",
        confidence: "stated",
        status: "verified",
      }),
      row({
        edge_id: "E3",
        source_id: "Q8",
        source_kind: "org",
        target_id: "Q2",
        target_kind: "maker",
        type: "influence",
        qualifier: "cited",
        evidence_quote: "the band",
        source_url: "https://example.test/band",
        source_title: "Band note",
        confidence: "low",
        status: "verified",
      }),
      row({
        edge_id: "E4",
        source_id: "M-000001",
        source_kind: "maker",
        target_id: "Q2",
        target_kind: "maker",
        type: "admiration",
        qualifier: "cited",
        evidence_quote: "not yet",
        source_url: "https://example.test/no",
        source_title: "Draft",
        confidence: "stated",
        status: "proposed",
      }),
      row({
        edge_id: "E5",
        source_id: "",
        source_kind: "maker",
        target_id: "Q1",
        target_kind: "maker",
        type: "influence",
        qualifier: "cited",
        evidence_quote: "blank id",
        source_url: "https://example.test/blank",
        source_title: "Blank",
        confidence: "stated",
        status: "verified",
      }),
      row({
        edge_id: "E6",
        source_id: "M-000102",
        source_kind: "maker",
        target_id: "Q1",
        target_kind: "maker",
        type: "influence",
        qualifier: "cited",
        evidence_quote: "missing maker",
        source_url: "https://example.test/missing",
        source_title: "Missing",
        confidence: "stated",
        status: "verified",
      }),
      row({
        edge_id: "E7",
        source_id: "Q1",
        source_kind: "work",
        target_id: "Q2",
        target_kind: "maker",
        type: "influence",
        qualifier: "cited",
        evidence_quote: "wrong kind",
        source_url: "https://example.test/kind",
        source_title: "Kind",
        confidence: "stated",
        status: "verified",
      }),
    ],
  };

  it("keeps unchecked entities and drops anything that is not a verified id join", () => {
    const graph = buildNeighborhood(sample, "Q1");
    expect(graph.focus).toBe("Q1");
    expect(graph.nodes.map((node) => node.id).sort()).toEqual(["Q1", "Q2", "Q9"]);
    expect(graph.edges.map((edge) => edge.id)).toEqual(["E1", "E2"]);
    expect(graph.nodes.every((node) => node.totalDegree >= 1)).toBe(true);
    expect(graph.nodes.find((node) => node.id === "Q1")?.totalDegree).toBe(2);
    expect(graph.nodes.find((node) => node.id === "Q2")?.totalDegree).toBe(2);
    expect(graph.nodes.find((node) => node.id === "Q10")).toBeUndefined();
    expect(graph.nodes.find((node) => node.id === "Q2")).toMatchObject({
      kind: "maker",
      label: "Ada",
      category: "ART; FIL",
    });
    expect(graph.edges.find((edge) => edge.id === "E1")).toMatchObject({
      evidence_quote: "from ada",
      source_url: "https://example.test/ada",
      source_title: "Ada interview",
      type: "influence",
      qualifier: "cited",
    });
    expect(graph.nodes.find((node) => node.id === "Q1")).toMatchObject({
      subtitle: "poet",
      summary: "Ada writes poems.",
    });
    expect(graph.nodes.find((node) => node.id === "Q9")).toMatchObject({
      subtitle: "short film",
      summary: "A lamp in a room.",
    });
  });

  it("prefers short_description for an org subtitle and keeps summary", () => {
    const graph = buildNeighborhood(sample, "Q8");
    expect(graph.nodes.find((node) => node.id === "Q8")).toMatchObject({
      subtitle: "duo",
      summary: "Band plays together.",
    });
  });

  it("includes edges between neighbors when both ends are in the neighborhood", () => {
    const graph = buildNeighborhood(sample, "Q1");
    expect(graph.edges.map((edge) => edge.id)).not.toContain("E3");
    const aroundQ2 = buildNeighborhood(sample, "Q2");
    expect(aroundQ2.edges.map((edge) => edge.id)).toEqual(["E1", "E2", "E3"]);
    expect(aroundQ2.nodes.map((node) => node.kind).sort()).toEqual(["maker", "maker", "org", "work"]);
  });

  it("rejects a focus node that has no verified connections", () => {
    expect(() => buildNeighborhood(sample, "M-000001")).toThrow(GraphBuildError);
    try {
      buildNeighborhood(sample, "M-000001");
    } catch (error) {
      expect(error).toMatchObject({ status: 404 });
    }
  });

  it("rejects an unknown id", () => {
    expect(() => buildNeighborhood(sample, "Q404")).toThrow(GraphBuildError);
    try {
      buildNeighborhood(sample, "Q404");
    } catch (error) {
      expect(error).toMatchObject({ status: 404 });
    }
  });
});

describe("fixture", () => {
  it("opens on Priya Kambli and her 16 verified neighbors", () => {
    expect(buildNeighborhood(fixture, "  ").focus).toBe(DEFAULT_FOCUS_ID);
    const graph = buildNeighborhood(fixture, null);
    expect(graph.focus).toBe("Q108301335");
    expect(graph.nodes.filter((node) => node.kind === "maker")).toHaveLength(17);
    expect(graph.edges.filter((edge) => edge.type === "admiration")).toHaveLength(16);
    expect(graph.nodes.filter((node) => node.kind === "maker").every((node) => node.category === "ART")).toBe(true);
    expect(graph.nodes.find((node) => node.id === "Q108301335")?.totalDegree).toBe(16);
    expect(graph.nodes.find((node) => node.id === "Q108301335")).toMatchObject({
      subtitle: "photographer",
      summary: "Priya Kambli makes photographs about family, memory, and the objects people keep.",
    });
    expect(graph.nodes.every((node) => node.totalDegree >= 1)).toBe(true);
    expect(graph.nodes.find((node) => node.id === "W-000101")).toBeUndefined();
    expect(graph.edges.find((edge) => edge.id === "E0609")).toMatchObject({
      type: "admiration",
      qualifier: "cited",
      source_url: "https://www.strangefirecollective.com/qa-priya-kambli",
    });
    expect(graph.edges.find((edge) => edge.id === "E0609")?.evidence_quote).toContain("Carolle Benitah");
    expect(
      graph.edges
        .filter((edge) => edge.type === "admiration")
        .every((edge) => edge.target === "Q108301335"),
    ).toBe(true);
    expect(graph.nodes.find((node) => node.id === "Q159566")?.totalDegree).toBe(7);
    expect(graph.nodes.find((node) => node.id === "Q139028481")?.totalDegree).toBe(2);
    expect(graph.nodes.filter((node) => node.kind === "work")).toEqual([]);
    expect(graph.edges.filter((edge) => edge.type === "admiration").map((edge) => edge.id)).toEqual([
      "E0609",
      "E0610",
      "E0611",
      "E0612",
      "E0613",
      "E0614",
      "E0615",
      "E0616",
      "E0617",
      "E0618",
      "E0619",
      "E0620",
      "E0621",
      "E0622",
      "E0623",
      "E0624",
    ]);
    const agnes = graph.edges.find((edge) => edge.id === "E0622");
    expect(agnes).toMatchObject({
      source: "Q275610",
      source_url: "https://www.strangefirecollective.com/qa-priya-kambli",
      source_title: "Q&A Priya Kambli",
      confidence: "stated",
    });
    expect(agnes?.evidence_quote).toContain("Agnes Martin");
  });

  it("can open a work or an org without pulling in the rest of the sample", () => {
    const film = buildNeighborhood(fixture, "Q631103");
    expect(film.nodes.map((node) => [node.id, node.kind, node.category])).toEqual([
      ["Q631103", "work", "FIL"],
      ["M-000250", "maker", "FIL"],
    ]);
    const band = buildNeighborhood(fixture, "O-000013");
    expect(band.nodes.map((node) => node.kind).sort()).toEqual(["org", "org"]);
    expect(band.nodes.every((node) => node.category === "MUS")).toBe(true);
  });

  it("matches the checked-in api payload", () => {
    const saved = JSON.parse(readFileSync(new URL("../../fixtures/graph.json", import.meta.url), "utf8"));
    expect(saved).toEqual(buildNeighborhood(fixture, null));
  });
});

describe("category colors", () => {
  it("maps the sheet codes and leaves unknown codes gray", () => {
    expect(categoryColor("ART")).toBe("#D7142B");
    expect(categoryColor("PHO")).toBe("#D7142B");
    expect(categoryColor("FIL")).toBe("#04A875");
    expect(categoryColor("LIT")).toBe("#FF7700");
    expect(categoryColor("MUS")).toBe("#1A2BEB");
    expect(categoryColor("ARC")).toBe("#A80492");
    expect(categoryColor("ART; FIL")).toBe("#D7142B");
    expect(categoryColor("ZZZ")).toBe(NEUTRAL_CATEGORY);
    expect(categoryColor("")).toBe(NEUTRAL_CATEGORY);
  });
});

describe("cache header", () => {
  it("caches the neighborhood for five minutes and allows a stale response", () => {
    expect(GRAPH_CACHE_CONTROL).toBe("public, s-maxage=300, stale-while-revalidate=300");
  });
});
