import "./style.css";
import { applyFilters, connectionTypesOf, type FilterState } from "./graph/filter";
import type { GraphEdge, GraphNode, GraphResponse } from "./graph/types";
import { mountChrome } from "./render/chrome";
import { mountGraph, type GraphView } from "./render/mount";
import { mountSidebar } from "./render/sidebar";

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

async function loadGraph(focus?: string | null): Promise<GraphResponse> {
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

function mergeGraph(current: GraphResponse, incoming: GraphResponse): GraphResponse {
  const nodes = new Map<string, GraphNode>();
  for (const node of current.nodes) nodes.set(node.id, node);
  for (const node of incoming.nodes) nodes.set(node.id, { ...nodes.get(node.id), ...node });
  const edges = new Map<string, GraphEdge>();
  for (const edge of current.edges) edges.set(edge.id, edge);
  for (const edge of incoming.edges) edges.set(edge.id, edge);
  return { focus: current.focus, nodes: [...nodes.values()], edges: [...edges.values()] };
}

function showGraph(initial: GraphResponse): void {
  app!.replaceChildren();
  const graph = document.createElement("div");
  graph.id = "graph";
  graph.dataset.focus = initial.focus;
  const list = document.createElement("ul");
  list.className = "sr-only";
  app!.append(graph, list);

  let data = initial;
  let selected: string | null = null;
  let sidebarOpen = false;
  const expanded = new Set<string>([initial.focus]);
  const state: FilterState = {
    influence: "all",
    includeWorks: false,
    hiddenCategories: [],
    hiddenConnections: [],
  };
  let view: GraphView | null = null;
  const sidebar = mountSidebar(app!);
  const chrome = mountChrome(
    app!,
    state,
    () => render(true),
    () => view,
    () => connectionTypesOf(data.edges.map((edge) => edge.type)),
  );

  const closeSidebar = () => {
    sidebarOpen = false;
    selected = null;
    sidebar.hide();
    render(true);
  };

  const openSidebar = (id: string) => {
    selected = id;
    sidebarOpen = true;
    sidebar.show(data, id, {
      onFocus: (neighborId) => {
        void selectNode(neighborId);
      },
    });
    view?.setSidebarOpen(true);
  };

  const render = (keepPositions: boolean) => {
    const positions = keepPositions ? view?.positions() : undefined;
    view?.destroy();
    const filtered = applyFilters(data, state);
    graph.dataset.nodes = String(filtered.nodes.length);
    graph.dataset.edges = String(filtered.edges.length);
    list.replaceChildren();
    for (const node of filtered.nodes) {
      const item = document.createElement("li");
      item.textContent = `${node.label}, ${node.kind}`;
      item.dataset.id = node.id;
      list.append(item);
    }
    view = mountGraph(graph, filtered, {
      positions,
      selected,
      sidebarOpen,
      onSelect: (id) => {
        void selectNode(id);
      },
      onClear: closeSidebar,
    });
    if (sidebarOpen && selected) openSidebar(selected);
    chrome.refresh();
  };

  const selectNode = async (id: string) => {
    selected = id;
    openSidebar(id);
    if (!expanded.has(id)) {
      try {
        const incoming = await loadGraph(id);
        data = mergeGraph(data, incoming);
        expanded.add(id);
      } catch {
        // Keep the current graph if the neighbor request fails.
      }
    }
    render(true);
  };

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebarOpen) closeSidebar();
  });

  render(false);
}

const loading = document.createElement("p");
loading.className = "loading";
loading.textContent = "loading";
app.append(loading);

const focus = new URLSearchParams(location.search).get("focus");
loadGraph(focus).then(showGraph).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "could not load the graph";
  showError(message);
});
