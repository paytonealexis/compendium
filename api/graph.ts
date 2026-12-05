const CACHE = "public, s-maxage=300, stale-while-revalidate=300";
const NO_STORE = "no-store";

type NodeResponse = {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
};

function isNodeResponse(value: unknown): value is NodeResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { setHeader?: unknown; status?: unknown };
  return typeof candidate.setHeader === "function" && typeof candidate.status === "function";
}

function focusFromUrl(url: string | undefined): string | null {
  const query = url?.includes("?") ? url.slice(url.indexOf("?")) : "";
  const focus = new URLSearchParams(query).get("focus")?.trim();
  return focus ? focus : null;
}

function describe(error: unknown): { status: number; message: string } {
  if (error && typeof error === "object" && "status" in error && error instanceof Error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return { status, message: error.message };
  }
  if (error instanceof Error && !/PRIVATE KEY|BEGIN [A-Z ]*KEY/.test(error.message)) {
    return { status: 500, message: error.message };
  }
  return { status: 500, message: "Could not load the graph" };
}

function jsonResponse(status: number, body: unknown, cache: string): Response {
  return Response.json(body, { status, headers: { "Cache-Control": cache } });
}

async function load(focus: string | null) {
  const { loadGraph } = await import("./sheets.js");
  return loadGraph(focus);
}

async function handle(focus: string | null, method: string): Promise<Response> {
  if (method !== "GET") {
    return jsonResponse(405, { error: "method not allowed" }, NO_STORE);
  }
  try {
    const graph = await load(focus);
    return jsonResponse(200, graph, CACHE);
  } catch (error) {
    console.error(error);
    const { status, message } = describe(error);
    return jsonResponse(status, { error: message }, NO_STORE);
  }
}

export function GET(request: Request): Promise<Response> {
  return handle(focusFromUrl(request.url), "GET");
}

type NodeRequest = {
  method?: string;
  url?: string;
  query?: { focus?: string | string[] };
};

export default async function handler(req: Request | NodeRequest, res?: unknown): Promise<Response | void> {
  if (isNodeResponse(res) && !(req instanceof Request)) {
    const raw = req.query?.focus;
    const queryFocus = Array.isArray(raw) ? raw[0] : raw;
    const focus = queryFocus?.trim() || focusFromUrl(req.url);
    const method = req.method || "GET";
    if (method !== "GET") {
      res.setHeader("Allow", "GET");
      res.setHeader("Cache-Control", NO_STORE);
      res.status(405).json({ error: "method not allowed" });
      return;
    }
    try {
      const graph = await load(focus);
      res.setHeader("Cache-Control", CACHE);
      res.status(200).json(graph);
    } catch (error) {
      console.error(error);
      const { status, message } = describe(error);
      res.setHeader("Cache-Control", NO_STORE);
      res.status(status).json({ error: message });
    }
    return;
  }
  const url = req instanceof Request ? req.url : req.url;
  const method = req instanceof Request ? req.method : req.method || "GET";
  return handle(focusFromUrl(url), method);
}
