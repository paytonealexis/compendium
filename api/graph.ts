import type { VercelRequest, VercelResponse } from "@vercel/node";
import { loadGraph } from "./sheets";
import { GraphBuildError } from "../src/graph/types";
import { GRAPH_CACHE_CONTROL, NO_STORE } from "../src/graph/http";

function focusOf(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const focus = raw?.trim();
  return focus ? focus : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", NO_STORE);
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  try {
    const graph = await loadGraph(focusOf(req.query.focus));
    res.setHeader("Cache-Control", GRAPH_CACHE_CONTROL);
    res.status(200).json(graph);
  } catch (error) {
    const status = error instanceof GraphBuildError ? error.status : 500;
    const message = error instanceof GraphBuildError ? error.message : "Could not load the graph";
    if (!(error instanceof GraphBuildError)) console.error(error);
    res.setHeader("Cache-Control", NO_STORE);
    res.status(status).json({ error: message });
  }
}
