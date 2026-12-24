import { cell } from "./build.js";
import type { SheetTables } from "./types.js";

export interface MakerHit {
  id: string;
  name: string;
  category: string;
}

function makerDegree(tables: SheetTables): Map<string, number> {
  const degree = new Map<string, number>();
  const bump = (id: string) => degree.set(id, (degree.get(id) ?? 0) + 1);
  for (const row of tables.edges) {
    if (cell(row.status).toLowerCase() !== "verified") continue;
    const sourceId = cell(row.source_id);
    const targetId = cell(row.target_id);
    if (!sourceId || !targetId || !cell(row.edge_id)) continue;
    if (cell(row.source_kind).toLowerCase() === "maker") bump(sourceId);
    if (cell(row.target_kind).toLowerCase() === "maker" && targetId !== sourceId) bump(targetId);
  }
  return degree;
}

function makers(tables: SheetTables): MakerHit[] {
  const hits: MakerHit[] = [];
  for (const row of tables.makers) {
    const id = cell(row.maker_id);
    const name = cell(row.name);
    if (!id || !name) continue;
    hits.push({ id, name, category: cell(row.categories) });
  }
  return hits;
}

/** Name matches for the search box. Prefix matches come first. */
export function searchMakers(tables: SheetTables, query: string, limit = 8): MakerHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits = makers(tables).filter((maker) => maker.name.toLowerCase().includes(needle));
  hits.sort((a, b) => {
    const aPrefix = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
    const bPrefix = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
    return aPrefix - bPrefix || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
  return hits.slice(0, limit);
}

/** A maker with at least two verified connections. */
export function randomMaker(tables: SheetTables, random: () => number = Math.random): MakerHit | null {
  const degree = makerDegree(tables);
  const pool = makers(tables).filter((maker) => (degree.get(maker.id) ?? 0) >= 2);
  if (pool.length === 0) return null;
  return pool[Math.floor(random() * pool.length)] ?? null;
}
