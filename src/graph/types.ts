export const DEFAULT_FOCUS_ID = "Q108301335";

export type NodeKind = "maker" | "work" | "org";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  category: string;
  /** Verified edges touching this node in the full edges table, not just this neighborhood. */
  totalDegree: number;
  subtitle?: string;
  summary?: string;
  year?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  qualifier: string;
  evidence_quote: string;
  source_url: string;
  source_title: string;
  confidence: string;
}

export interface GraphResponse {
  focus: string | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export type SheetRow = Record<string, string>;

export interface SheetTables {
  makers: SheetRow[];
  works: SheetRow[];
  orgs: SheetRow[];
  edges: SheetRow[];
}

export class GraphBuildError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GraphBuildError";
    this.status = status;
  }
}
