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

function paramsFrom(url: string | undefined): { q: string; random: boolean; except: string } {
  const query = url?.includes("?") ? url.slice(url.indexOf("?")) : "";
  const params = new URLSearchParams(query);
  return {
    q: params.get("q")?.trim() ?? "",
    random: params.get("random") === "1",
    except: params.get("except")?.trim() ?? "",
  };
}

function jsonResponse(status: number, body: unknown, cache: string): Response {
  return Response.json(body, { status, headers: { "Cache-Control": cache } });
}

async function load(q: string, random: boolean, except: string) {
  const { loadTables } = await import("./sheets.js");
  const { randomMaker, searchMakers } = await import("../src/graph/search.js");
  const tables = await loadTables();
  if (random) {
    const maker = randomMaker(tables, Math.random, except || null);
    if (!maker) return { status: 404, body: { error: "no maker with a verified connection" } };
    return { status: 200, body: maker };
  }
  return { status: 200, body: { makers: searchMakers(tables, q) } };
}

async function handle(url: string | undefined, method: string): Promise<Response> {
  if (method !== "GET") return jsonResponse(405, { error: "method not allowed" }, NO_STORE);
  const { q, random, except } = paramsFrom(url);
  try {
    const result = await load(q, random, except);
    return jsonResponse(result.status, result.body, result.status === 200 ? CACHE : NO_STORE);
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : "Could not search makers";
    return jsonResponse(500, { error: message }, NO_STORE);
  }
}

export function GET(request: Request): Promise<Response> {
  return handle(request.url, "GET");
}

type NodeRequest = {
  method?: string;
  url?: string;
  query?: { q?: string | string[]; random?: string | string[]; except?: string | string[] };
};

export default async function handler(req: Request | NodeRequest, res?: unknown): Promise<Response | void> {
  if (isNodeResponse(res) && !(req instanceof Request)) {
    const method = req.method || "GET";
    if (method !== "GET") {
      res.setHeader("Allow", "GET");
      res.setHeader("Cache-Control", NO_STORE);
      res.status(405).json({ error: "method not allowed" });
      return;
    }
    const rawQ = Array.isArray(req.query?.q) ? req.query?.q[0] : req.query?.q;
    const rawRandom = Array.isArray(req.query?.random) ? req.query?.random[0] : req.query?.random;
    const rawExcept = Array.isArray(req.query?.except) ? req.query?.except[0] : req.query?.except;
    const q = rawQ?.trim() || paramsFrom(req.url).q;
    const random = rawRandom === "1" || paramsFrom(req.url).random;
    const except = rawExcept?.trim() || paramsFrom(req.url).except;
    try {
      const result = await load(q, random, except);
      res.setHeader("Cache-Control", result.status === 200 ? CACHE : NO_STORE);
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : "Could not search makers";
      res.setHeader("Cache-Control", NO_STORE);
      res.status(500).json({ error: message });
    }
    return;
  }
  const url = req instanceof Request ? req.url : req.url;
  const method = req instanceof Request ? req.method : req.method || "GET";
  return handle(url, method);
}
