import { categoryColor, categorySelectedText } from "../graph/categories";
import type { GraphEdge, GraphNode, GraphResponse } from "../graph/types";

export interface SidebarHandlers {
  onClose: () => void;
  onFocus: (id: string) => void;
}

function neighborsOf(data: GraphResponse, id: string, direction: "in" | "out"): Map<string, GraphEdge[]> {
  const groups = new Map<string, GraphEdge[]>();
  for (const edge of data.edges) {
    if (edge.type === "catalog") continue;
    const neighbor = direction === "in" && edge.target === id ? edge.source : direction === "out" && edge.source === id ? edge.target : null;
    if (!neighbor || neighbor === id) continue;
    const list = groups.get(neighbor) ?? [];
    list.push(edge);
    groups.set(neighbor, list);
  }
  return groups;
}

function nodeById(data: GraphResponse, id: string): GraphNode | undefined {
  return data.nodes.find((node) => node.id === id);
}

function worksOf(data: GraphResponse, id: string): GraphNode[] {
  const ids = new Set<string>();
  for (const edge of data.edges) {
    if (edge.source === id) ids.add(edge.target);
    if (edge.target === id) ids.add(edge.source);
  }
  return data.nodes.filter((node) => node.kind === "work" && ids.has(node.id));
}

export function mountSidebar(parent: HTMLElement): {
  show: (data: GraphResponse, id: string, handlers: SidebarHandlers) => void;
  hide: () => void;
} {
  const panel = document.createElement("aside");
  panel.className = "sidebar";
  panel.hidden = true;
  parent.append(panel);

  const accordion = (title: string, count: number, body: HTMLElement, open = false) => {
    const wrap = document.createElement("section");
    wrap.className = "accordion";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "accordion-head";
    const label = document.createElement("span");
    label.textContent = title;
    const pill = document.createElement("span");
    pill.className = "count-pill";
    pill.textContent = String(count);
    const caret = document.createElement("span");
    caret.className = "caret";
    caret.textContent = open ? "▾" : "▸";
    button.append(label, pill, caret);
    body.hidden = !open;
    button.addEventListener("click", () => {
      body.hidden = !body.hidden;
      caret.textContent = body.hidden ? "▸" : "▾";
    });
    wrap.append(button, body);
    return wrap;
  };

  return {
    hide() {
      panel.hidden = true;
      panel.replaceChildren();
    },
    show(data, id, handlers) {
      const node = nodeById(data, id);
      if (!node) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
      panel.replaceChildren();

      const close = document.createElement("button");
      close.type = "button";
      close.className = "sidebar-close";
      close.setAttribute("aria-label", "close");
      close.textContent = "×";
      close.addEventListener("click", handlers.onClose);

      const badge = document.createElement("span");
      badge.className = "kind-pill";
      badge.textContent = node.kind;
      badge.style.background = categoryColor(node.category);
      badge.style.color = categorySelectedText(node.category);

      const name = document.createElement("h1");
      name.textContent = node.label;
      panel.append(close, badge, name);
      if (node.subtitle) {
        const subtitle = document.createElement("p");
        subtitle.className = "sidebar-subtitle";
        subtitle.textContent = node.subtitle;
        panel.append(subtitle);
      }
      const divider = document.createElement("hr");
      panel.append(divider);

      if (node.summary) {
        const summary = document.createElement("section");
        summary.className = "sidebar-block";
        const heading = document.createElement("h2");
        heading.textContent = "SUMMARY";
        const text = document.createElement("p");
        text.textContent = node.summary;
        summary.append(heading, text);
        panel.append(summary);
      }

      const works = worksOf(data, id);
      if (works.length > 0) {
        const body = document.createElement("ul");
        body.className = "work-list";
        for (const work of works) {
          const item = document.createElement("li");
          item.textContent = work.year ? `${work.label} · ${work.year}` : work.label;
          body.append(item);
        }
        panel.append(accordion("CATALOGUED WORKS", works.length, body));
      }

      const connections = document.createElement("h2");
      connections.className = "connections-head";
      connections.textContent = "CONNECTIONS";
      panel.append(connections);

      const addDirection = (title: string, direction: "in" | "out") => {
        const groups = neighborsOf(data, id, direction);
        const body = document.createElement("div");
        body.className = "neighbor-list";
        for (const [neighborId, edges] of groups) {
          const neighbor = nodeById(data, neighborId);
          if (!neighbor) continue;
          const row = document.createElement("div");
          row.className = "neighbor";
          const head = document.createElement("button");
          head.type = "button";
          head.className = "neighbor-head";
          const swatch = document.createElement("span");
          swatch.className = "neighbor-swatch";
          swatch.style.background = categoryColor(neighbor.category);
          const label = document.createElement("span");
          label.className = "neighbor-name";
          label.textContent = neighbor.label;
          label.addEventListener("click", (event) => {
            event.stopPropagation();
            handlers.onFocus(neighbor.id);
          });
          head.append(swatch, label);
          if (edges.length >= 1) {
            const badgeCount = document.createElement("span");
            badgeCount.className = "cite-count";
            badgeCount.textContent = String(edges.length);
            head.append(badgeCount);
          }
          const caret = document.createElement("span");
          caret.className = "caret";
          caret.textContent = "▸";
          head.append(caret);
          const detail = document.createElement("div");
          detail.className = "neighbor-detail";
          detail.hidden = true;
          for (const edge of edges) {
            if (edge.evidence_quote) {
              const quote = document.createElement("blockquote");
              quote.textContent = `“${edge.evidence_quote}”`;
              detail.append(quote);
            }
            if (edge.source_url) {
              const link = document.createElement("a");
              link.className = "see-source";
              link.href = edge.source_url;
              link.target = "_blank";
              link.rel = "noreferrer";
              const icon = document.createElement("span");
              icon.className = "icon-square";
              link.append(icon, document.createTextNode("See source"));
              detail.append(link);
            }
          }
          head.addEventListener("click", () => {
            detail.hidden = !detail.hidden;
            caret.textContent = detail.hidden ? "▸" : "▾";
            row.classList.toggle("is-open", !detail.hidden);
          });
          row.append(head, detail);
          body.append(row);
        }
        const edgeCount = [...groups.values()].reduce((sum, edges) => sum + edges.length, 0);
        panel.append(accordion(title, edgeCount, body, edgeCount > 0 && edgeCount <= 4));
      };

      addDirection("INFLUENCED BY →", "in");
      addDirection("INFLUENCED ←", "out");
    },
  };
}
