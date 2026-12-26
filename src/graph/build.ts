import {
  GraphBuildError,
  type GraphEdge,
  type GraphNode,
  type GraphResponse,
  type NodeKind,
  type SheetRow,
  type SheetTables,
} from "./types.js";

const KINDS = new Set<NodeKind>(["maker", "work", "org"]);

export function cell(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

/** First row is the header. Columns are addressed by header name, not letter. */
export function rowsFromValues(values: unknown[][]): SheetRow[] {
  if (values.length === 0) return [];
  const header = values[0].map((name) => cell(name));
  const rows: SheetRow[] = [];
  for (let r = 1; r < values.length; r++) {
    const raw = values[r] ?? [];
    if (raw.every((value) => cell(value) === "")) continue;
    const row: SheetRow = {};
    for (let c = 0; c < header.length; c++) {
      const key = header[c];
      if (!key || Object.prototype.hasOwnProperty.call(row, key)) continue;
      row[key] = cell(raw[c]);
    }
    rows.push(row);
  }
  return rows;
}

function kindOf(value: string): NodeKind | null {
  const kind = value.trim().toLowerCase();
  return KINDS.has(kind as NodeKind) ? (kind as NodeKind) : null;
}

function firstCell(row: SheetRow, names: string[]): string {
  for (const name of names) {
    const value = cell(row[name]);
    if (value) return value;
  }
  return "";
}

function indexEntities(tables: SheetTables): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();
  const add = (kind: NodeKind, id: string, label: string, category: string, extra: Partial<GraphNode> = {}) => {
    if (!id || !label) return;
    const node: GraphNode = { id, kind, label, category, totalDegree: 0 };
    if (extra.subtitle) node.subtitle = extra.subtitle;
    if (extra.summary) node.summary = extra.summary;
    if (extra.year) node.year = extra.year;
    nodes.set(`${kind}:${id}`, node);
  };
  for (const row of tables.makers) {
    add("maker", cell(row.maker_id), cell(row.name), cell(row.categories), {
      subtitle: firstCell(row, ["short_description", "subtitle", "role"]),
      summary: firstCell(row, ["summary", "bio", "biography", "description"]),
    });
  }
  for (const row of tables.works) {
    add("work", cell(row.work_id), cell(row.title), cell(row.category), {
      year: firstCell(row, ["year"]),
      subtitle: firstCell(row, ["short_description", "subtitle"]),
      summary: firstCell(row, ["summary", "description"]),
    });
  }
  for (const row of tables.orgs) {
    add("org", cell(row.org_id), cell(row.name), cell(row.category), {
      subtitle: firstCell(row, ["short_description", "subtitle", "kind"]),
      summary: firstCell(row, ["summary", "bio", "description"]),
    });
  }
  return nodes;
}

export function degreesOf(edges: { source: string; target: string }[]): Map<string, number> {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    if (edge.target !== edge.source) degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  return degree;
}

interface LinkedEdge extends GraphEdge {
  sourceNode: GraphNode;
  targetNode: GraphNode;
}

function verifiedEdges(tables: SheetTables, nodes: Map<string, GraphNode>): LinkedEdge[] {
  const edges: LinkedEdge[] = [];
  for (const row of tables.edges) {
    if (cell(row.status).toLowerCase() !== "verified") continue;
    const sourceId = cell(row.source_id);
    const targetId = cell(row.target_id);
    const sourceKind = kindOf(cell(row.source_kind));
    const targetKind = kindOf(cell(row.target_kind));
    if (!sourceId || !targetId || !sourceKind || !targetKind) continue;
    const sourceNode = nodes.get(`${sourceKind}:${sourceId}`);
    const targetNode = nodes.get(`${targetKind}:${targetId}`);
    if (!sourceNode || !targetNode) continue;
    const id = cell(row.edge_id);
    if (!id) continue;
    edges.push({
      id,
      source: sourceNode.id,
      target: targetNode.id,
      type: cell(row.type).toLowerCase(),
      qualifier: firstCell(row, ["qualifier", "subtype", "role"]),
      evidence_quote: cell(row.evidence_quote),
      source_url: cell(row.source_url),
      source_title: cell(row.source_title),
      confidence: cell(row.confidence),
      sourceNode,
      targetNode,
    });
  }
  return edges;
}

function resolveFocus(nodes: Map<string, GraphNode>, focus: string | null | undefined): GraphNode | null {
  const requested = cell(focus);
  if (!requested) return null;
  const focusNode =
    nodes.get(`maker:${requested}`) ??
    nodes.get(`work:${requested}`) ??
    nodes.get(`org:${requested}`);
  if (!focusNode) throw new GraphBuildError(404, `No node with id ${requested}`);
  return focusNode;
}

/**
 * The full verified web: every resolving verified edge, and every node those edges touch.
 * A requested focus is recorded on the payload when that node is in the web.
 */
export function buildGraph(tables: SheetTables, focus: string | null | undefined): GraphResponse {
  const nodes = indexEntities(tables);
  const focusNode = resolveFocus(nodes, focus);
  const edges = verifiedEdges(tables, nodes);
  const degree = degreesOf(edges);
  if (focusNode && (degree.get(focusNode.id) ?? 0) < 1) {
    throw new GraphBuildError(404, `No verified connections for ${focusNode.id}`);
  }

  const visible = new Map<string, GraphNode>();
  for (const edge of edges) {
    if ((degree.get(edge.source) ?? 0) >= 1) visible.set(edge.sourceNode.id, edge.sourceNode);
    if ((degree.get(edge.target) ?? 0) >= 1) visible.set(edge.targetNode.id, edge.targetNode);
  }

  const ordered = [...visible.values()]
    .map((node) => ({ ...node, totalDegree: degree.get(node.id) ?? 0 }))
    .sort((a, b) => {
      if (focusNode && a.id === focusNode.id) return -1;
      if (focusNode && b.id === focusNode.id) return 1;
      return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
    });
  const kept = new Set(ordered.map((node) => node.id));
  const usedIds = new Map<string, number>();
  const edgesOut = edges
    .filter((edge) => kept.has(edge.source) && kept.has(edge.target))
    .map((edge) => {
      const seen = usedIds.get(edge.id) ?? 0;
      usedIds.set(edge.id, seen + 1);
      return {
        id: seen === 0 ? edge.id : `${edge.id}:${seen + 1}`,
        source: edge.source,
        target: edge.target,
        type: edge.type,
        qualifier: edge.qualifier,
        evidence_quote: edge.evidence_quote,
        source_url: edge.source_url,
        source_title: edge.source_title,
        confidence: edge.confidence,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return { focus: focusNode?.id ?? null, nodes: ordered, edges: edgesOut };
}

/** @deprecated Use buildGraph. Kept so older imports still resolve during the full-web switch. */
export function buildNeighborhood(tables: SheetTables, focus: string | null | undefined): GraphResponse {
  return buildGraph(tables, focus);
}
