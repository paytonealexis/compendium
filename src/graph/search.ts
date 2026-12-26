import { cell } from "./build.js";
import type { SheetTables } from "./types.js";

export interface MakerHit {
  id: string;
  name: string;
  category: string;
}

function resolvedIds(tables: SheetTables): Set<string> {
  const ids = new Set<string>();
  for (const row of tables.makers) {
    const id = cell(row.maker_id);
    if (id) ids.add(`maker:${id}`);
  }
  for (const row of tables.works) {
    const id = cell(row.work_id);
    if (id) ids.add(`work:${id}`);
  }
  for (const row of tables.orgs) {
    const id = cell(row.org_id);
    if (id) ids.add(`org:${id}`);
  }
  return ids;
}

function makerDegree(tables: SheetTables): Map<string, number> {
  const known = resolvedIds(tables);
  const degree = new Map<string, number>();
  const bump = (id: string) => degree.set(id, (degree.get(id) ?? 0) + 1);
  for (const row of tables.edges) {
    if (cell(row.status).toLowerCase() !== "verified") continue;
    const sourceId = cell(row.source_id);
    const targetId = cell(row.target_id);
    const sourceKind = cell(row.source_kind).toLowerCase();
    const targetKind = cell(row.target_kind).toLowerCase();
    if (!sourceId || !targetId || !cell(row.edge_id)) continue;
    if (!known.has(`${sourceKind}:${sourceId}`) || !known.has(`${targetKind}:${targetId}`)) continue;
    if (sourceKind === "maker") bump(sourceId);
    if (targetKind === "maker" && targetId !== sourceId) bump(targetId);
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
  const degree = makerDegree(tables);
  const hits = makers(tables).filter(
    (maker) => (degree.get(maker.id) ?? 0) >= 1 && maker.name.toLowerCase().includes(needle),
  );
  hits.sort((a, b) => {
    const aPrefix = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
    const bPrefix = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
    return aPrefix - bPrefix || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
  return hits.slice(0, limit);
}

/**
 * A hub maker with more than 8 verified connections.
 * Tiny tables with no such hub fall back to the highest-degree connected maker.
 * `exceptId` is skipped when more than one maker qualifies.
 */
export function randomMaker(
  tables: SheetTables,
  random: () => number = Math.random,
  exceptId?: string | null,
): MakerHit | null {
  const degree = makerDegree(tables);
  const connected = makers(tables).filter((maker) => (degree.get(maker.id) ?? 0) >= 1);
  if (connected.length === 0) return null;
  let pool = connected.filter((maker) => (degree.get(maker.id) ?? 0) > 8);
  if (pool.length === 0) {
    const highest = Math.max(...connected.map((maker) => degree.get(maker.id) ?? 0));
    pool = connected.filter((maker) => (degree.get(maker.id) ?? 0) === highest);
  }
  if (exceptId && pool.length > 1) {
    const without = pool.filter((maker) => maker.id !== exceptId);
    if (without.length > 0) pool = without;
  }
  return pool[Math.floor(random() * pool.length)] ?? null;
}
