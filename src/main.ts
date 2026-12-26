import "./style.css";
import { categoryFamily } from "./graph/categories";
import {
  applyFilters,
  connectionTypesOf,
  DEFAULT_CONNECTION_STOP,
  filterGroup,
  stopsFor,
  thresholdFor,
  type FilterState,
} from "./graph/filter";
import type { GraphResponse } from "./graph/types";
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

function orphanCount(data: GraphResponse): number {
  const degree = new Map<string, number>();
  for (const edge of data.edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  return data.nodes.filter((node) => (degree.get(node.id) ?? 0) < 1).length;
}

function showGraph(initial: GraphResponse, requestedFocus: string | null): void {
  app!.replaceChildren();
  const graph = document.createElement("div");
  graph.id = "graph";
  graph.dataset.focus = initial.focus ?? "";
  const list = document.createElement("ul");
  list.className = "sr-only";
  app!.append(graph, list);

  const data = initial;
  let selected: string | null = null;
  let sidebarOpen = false;
  let filtered: GraphResponse = { focus: null, nodes: [], edges: [] };
  const state: FilterState = {
    connectionStop: DEFAULT_CONNECTION_STOP,
    includeWorks: false,
    hiddenCategories: [],
    hiddenConnections: [],
  };
  let view: GraphView | null = null;
  const sidebar = mountSidebar(app!);

  const closeSidebar = () => {
    sidebarOpen = false;
    selected = null;
    sidebar.hide();
    view?.clear();
    view?.setSidebarOpen(false);
  };

  const openSidebar = (id: string) => {
    selected = id;
    sidebarOpen = true;
    sidebar.show(data, id, {
      onFocus: (neighborId) => {
        selectNode(neighborId);
      },
    });
    view?.setSidebarOpen(true);
  };

  const paintDataset = (next: GraphResponse) => {
    const stops = stopsFor(data, state);
    graph.dataset.nodes = String(next.nodes.length);
    graph.dataset.edges = String(next.edges.length);
    graph.dataset.orphans = String(orphanCount(next));
    graph.dataset.film = String(next.nodes.filter((node) => categoryFamily(node.category) === "film").length);
    graph.dataset.stops = stops.join(",");
    graph.dataset.stop = String(state.connectionStop);
    graph.dataset.threshold = String(thresholdFor(data, state));
    list.replaceChildren();
    for (const node of next.nodes) {
      const item = document.createElement("li");
      item.textContent = `${node.label}, ${node.kind}`;
      item.dataset.id = node.id;
      item.dataset.category = categoryFamily(node.category) ?? "";
      list.append(item);
    }
  };

  const render = (relayout: boolean) => {
    const previous = view?.positions();
    view?.destroy();
    filtered = applyFilters({ ...data, focus: selected }, state);
    if (selected && !filtered.nodes.some((node) => node.id === selected)) {
      selected = null;
      sidebarOpen = false;
      sidebar.hide();
      filtered = applyFilters({ ...data, focus: null }, state);
    }
    paintDataset(filtered);
    view = mountGraph(graph, filtered, {
      positions: relayout ? undefined : previous,
      animateFrom: relayout ? previous : undefined,
      selected,
      sidebarOpen,
      onSelect: (id) => {
        selectNode(id);
      },
      onClear: closeSidebar,
    });
    if (sidebarOpen && selected) openSidebar(selected);
    chrome.refresh();
  };

  const reveal = (id: string) => {
    const node = data.nodes.find((item) => item.id === id);
    if (!node) return false;
    const family = categoryFamily(node.category);
    if (family && state.hiddenCategories.includes(family)) {
      state.hiddenCategories = state.hiddenCategories.filter((item) => item !== family);
    }
    if (node.kind === "work") state.includeWorks = true;
    let next = applyFilters({ ...data, focus: id }, state);
    if (!next.nodes.some((item) => item.id === id)) {
      state.connectionStop = 0;
      next = applyFilters({ ...data, focus: id }, state);
    }
    if (!next.nodes.some((item) => item.id === id)) {
      const group = filterGroup({ ...data, focus: id }, { ...state, connectionStop: 0 });
      if (!group.nodes.some((item) => item.id === id)) return false;
      state.connectionStop = 0;
    }
    return true;
  };

  const selectNode = (id: string) => {
    if (!data.nodes.some((node) => node.id === id)) return;
    if (!filtered.nodes.some((node) => node.id === id) && !reveal(id)) return;
    selected = id;
    if (!filtered.nodes.some((node) => node.id === id)) render(true);
    openSidebar(id);
    view?.select(id);
  };

  const chrome = mountChrome(
    app!,
    state,
    () => render(true),
    () => view,
    () => connectionTypesOf(data.edges.map((edge) => edge.type)),
    (id) => selectNode(id),
    () => selected,
    () => filtered,
    () => stopsFor(data, state),
    () => data.nodes.filter((node) => node.kind !== "work"),
  );

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebarOpen) closeSidebar();
  });

  render(true);
  const focusId = requestedFocus || initial.focus;
  if (focusId && data.nodes.some((node) => node.id === focusId)) {
    const wait = window.setInterval(() => {
      if (!view) return;
      window.clearInterval(wait);
      selectNode(focusId);
    }, 80);
  }
}

const loading = document.createElement("p");
loading.className = "loading";
loading.textContent = "loading";
app.append(loading);

const focus = new URLSearchParams(location.search).get("focus");
loadGraph(focus).then((graph) => showGraph(graph, focus)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "could not load the graph";
  showError(message);
});
