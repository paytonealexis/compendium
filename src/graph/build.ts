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

const WORKS_PER_MAKER = 4;
const WORKS_CAP = 12;

function splitIds(value: string): string[] {
  return value
    .split(/[;,]/)
    .map((id) => id.trim())
    .filter(Boolean);
}

export function degreesOf(edges: { source: string; target: string }[]): Map<string, number> {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    if (edge.target !== edge.source) degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  return degree;
}

function linked(edges: GraphEdge[], a: string, b: string): boolean {
  return edges.some(
    (edge) => (edge.source === a && edge.target === b) || (edge.source === b && edge.target === a),
  );
}

function catalogEdge(workId: string, makerId: string): GraphEdge {
  return {
    id: `C:${workId}:${makerId}`,
    source: workId,
    target: makerId,
    type: "catalog",
    qualifier: "catalogued",
    evidence_quote: "",
    source_url: "",
    source_title: "",
    confidence: "",
  };
}

/**
 * Works tied to makers already in the neighborhood, capped so one prolific maker
 * cannot flood a 1-hop view. Focus-maker works come first.
 */
function attachWorks(
  tables: SheetTables,
  nodes: Map<string, GraphNode>,
  edges: LinkedEdge[],
  visible: Map<string, GraphNode>,
  focusId: string,
): GraphEdge[] {
  const makers = [...visible.values()].filter((node) => node.kind === "maker");
  makers.sort((a, b) => {
    if (a.id === focusId) return -1;
    if (b.id === focusId) return 1;
    return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  });
  const makerById = new Map(makers.map((maker) => [maker.id, maker]));
  const catalog = new Map<string, GraphNode[]>();
  for (const row of tables.works) {
    const work = nodes.get(`work:${cell(row.work_id)}`);
    if (!work) continue;
    for (const makerId of splitIds(cell(row.maker_ids))) {
      if (!makerById.has(makerId)) continue;
      const list = catalog.get(makerId) ?? [];
      if (!list.some((item) => item.id === work.id)) list.push(work);
      catalog.set(makerId, list);
    }
  }
  for (const list of catalog.values()) {
    list.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  }

  const taken = new Map<string, number>();
  let added = 0;
  const degree = degreesOf(edges);
  const consider = (work: GraphNode, makerId: string) => {
    if (visible.has(work.id)) return;
    if ((degree.get(work.id) ?? 0) < 1) return;
    if (added >= WORKS_CAP) return;
    const used = taken.get(makerId) ?? 0;
    if (used >= WORKS_PER_MAKER) return;
    visible.set(work.id, work);
    taken.set(makerId, used + 1);
    added += 1;
  };

  const focusMaker = makerById.get(focusId);
  if (focusMaker) {
    for (const work of catalog.get(focusMaker.id) ?? []) consider(work, focusMaker.id);
  }

  for (const edge of edges) {
    const work = edge.sourceNode.kind === "work" ? edge.sourceNode : edge.targetNode.kind === "work" ? edge.targetNode : null;
    const other = work === edge.sourceNode ? edge.targetNode : edge.sourceNode;
    if (!work || other.kind === "work" || !visible.has(other.id)) continue;
    consider(work, other.kind === "maker" ? other.id : focusId);
  }

  for (const maker of makers) {
    if (maker.id === focusId) continue;
    for (const work of catalog.get(maker.id) ?? []) consider(work, maker.id);
  }

  const catalogEdges: GraphEdge[] = [];
  for (const maker of makers) {
    for (const work of catalog.get(maker.id) ?? []) {
      if (!visible.has(work.id)) continue;
      catalogEdges.push(catalogEdge(work.id, maker.id));
    }
  }
  return catalogEdges;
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
  const degree = degreesOf(edges);
  if ((degree.get(focusNode.id) ?? 0) < 1) {
    throw new GraphBuildError(404, `No verified connections for ${focusNode.id}`);
  }
  const incident = edges.filter((edge) => edge.source === focusNode.id || edge.target === focusNode.id);
  const visible = new Map<string, GraphNode>([[focusNode.id, focusNode]]);
  for (const edge of incident) {
    visible.set(edge.sourceNode.id, edge.sourceNode);
    visible.set(edge.targetNode.id, edge.targetNode);
  }

  const catalogEdges = attachWorks(tables, nodes, edges, visible, focusNode.id);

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
    }));

  for (const edge of catalogEdges) {
    if (!linked(visibleEdges, edge.source, edge.target)) visibleEdges.push(edge);
  }
  const ordered = [...visible.values()]
    .filter((node) => (degree.get(node.id) ?? 0) >= 1)
    .map((node) => ({ ...node, totalDegree: degree.get(node.id) ?? 0 }))
    .sort((a, b) => {
      if (a.id === focusNode.id) return -1;
      if (b.id === focusNode.id) return 1;
      return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
    });
  const kept = new Set(ordered.map((node) => node.id));
  const edgesOut = visibleEdges
    .filter((edge) => kept.has(edge.source) && kept.has(edge.target))
    .sort((a, b) => a.id.localeCompare(b.id));

  return { focus: focusNode.id, nodes: ordered, edges: edgesOut };
}
