import {
  DEFAULT_FOCUS_ID,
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

function indexEntities(tables: SheetTables): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();
  const add = (kind: NodeKind, id: string, label: string, category: string) => {
    if (!id || !label) return;
    nodes.set(`${kind}:${id}`, { id, kind, label, category });
  };
  for (const row of tables.makers) {
    add("maker", cell(row.maker_id), cell(row.name), cell(row.categories));
  }
  for (const row of tables.works) {
    add("work", cell(row.work_id), cell(row.title), cell(row.category));
  }
  for (const row of tables.orgs) {
    add("org", cell(row.org_id), cell(row.name), cell(row.category));
  }
  return nodes;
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
      type: cell(row.type),
      qualifier: cell(row.qualifier),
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

/**
 * One focus node plus the nodes on its verified edges.
 * Edges are the induced subgraph: a verified edge is included when both ends are in that set.
 */
export function buildNeighborhood(tables: SheetTables, focus: string | null | undefined): GraphResponse {
  const nodes = indexEntities(tables);
  const requested = cell(focus) || DEFAULT_FOCUS_ID;
  const focusNode =
    nodes.get(`maker:${requested}`) ??
    nodes.get(`work:${requested}`) ??
    nodes.get(`org:${requested}`);
  if (!focusNode) {
    throw new GraphBuildError(404, `No node with id ${requested}`);
  }

  const edges = verifiedEdges(tables, nodes);
  const incident = edges.filter((edge) => edge.source === focusNode.id || edge.target === focusNode.id);
  const visible = new Map<string, GraphNode>([[focusNode.id, focusNode]]);
  for (const edge of incident) {
    visible.set(edge.sourceNode.id, edge.sourceNode);
    visible.set(edge.targetNode.id, edge.targetNode);
  }

  const visibleEdges = edges
    .filter((edge) => visible.has(edge.source) && visible.has(edge.target))
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: edge.type,
      qualifier: edge.qualifier,
      evidence_quote: edge.evidence_quote,
      source_url: edge.source_url,
      source_title: edge.source_title,
      confidence: edge.confidence,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const ordered = [...visible.values()].sort((a, b) => {
    if (a.id === focusNode.id) return -1;
    if (b.id === focusNode.id) return 1;
    return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  });

  return { focus: focusNode.id, nodes: ordered, edges: visibleEdges };
}
