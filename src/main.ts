import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";
import type { GraphResponse } from "./graph/types";
import { mountGraph } from "./render/mount";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("missing #app");

function showError(message: string): void {
  app!.replaceChildren();
  const wrap = document.createElement("div");
  wrap.className = "error";
  const box = document.createElement("div");
  box.className = "error-box";
  const kicker = document.createElement("p");
  kicker.textContent = "compendium";
  const lead = document.createElement("p");
  lead.textContent = "could not load the graph.";
  const detail = document.createElement("p");
  detail.textContent = message;
  box.append(kicker, lead, detail);
  wrap.append(box);
  app!.append(wrap);
}

async function loadGraph(): Promise<GraphResponse> {
  const focus = new URLSearchParams(location.search).get("focus");
  const url = focus ? `/api/graph?focus=${encodeURIComponent(focus)}` : "/api/graph";
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("the network request failed");
  }
  const body = (await response.json().catch(() => null)) as { error?: unknown } | GraphResponse | null;
  if (!response.ok) {
    const message = body && "error" in body && typeof body.error === "string" ? body.error : `the graph api returned ${response.status}`;
    throw new Error(message);
  }
  if (!body || !("nodes" in body) || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) {
    throw new Error("the graph api returned an unexpected payload");
  }
  return body;
}

function showGraph(data: GraphResponse): void {
  app!.replaceChildren();
  const graph = document.createElement("div");
  graph.id = "graph";
  graph.dataset.focus = data.focus;
  const mark = document.createElement("p");
  mark.className = "mark";
  mark.textContent = "compendium";
  const list = document.createElement("ul");
  list.className = "sr-only";
  for (const node of data.nodes) {
    const item = document.createElement("li");
    item.textContent = `${node.label}, ${node.kind}`;
    item.dataset.id = node.id;
    list.append(item);
  }
  app!.append(graph, mark, list);
  mountGraph(graph, data);
}

const loading = document.createElement("p");
loading.className = "loading";
loading.textContent = "loading";
app.append(loading);

loadGraph().then(showGraph).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "could not load the graph";
  showError(message);
});
