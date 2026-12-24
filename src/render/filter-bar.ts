import { categoryColor } from "../graph/categories";
import { categoriesIn, type FilterState, type InfluenceStop } from "../graph/filter";
import type { GraphResponse } from "../graph/types";

const STOPS: InfluenceStop[] = ["all", "x2", "x7"];

export function mountFilterBar(
  parent: HTMLElement,
  data: GraphResponse,
  state: FilterState,
  onChange: (state: FilterState) => void,
): { setCount: (nodes: number, edges: number) => void } {
  const bar = document.createElement("aside");
  bar.className = "filters";
  bar.setAttribute("aria-label", "graph filters");

  const influence = document.createElement("div");
  influence.className = "influence";
  const influenceHead = document.createElement("div");
  influenceHead.className = "filter-row";
  const influenceName = document.createElement("span");
  influenceName.textContent = "influence";
  const stops = document.createElement("span");
  stops.className = "stops";
  const stopLabels = STOPS.map((stop) => {
    const label = document.createElement("button");
    label.type = "button";
    label.textContent = stop;
    label.dataset.stop = stop;
    stops.append(label);
    return label;
  });
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "2";
  slider.step = "1";
  slider.value = String(STOPS.indexOf(state.influence));
  slider.setAttribute("aria-label", "influence");
  const paintStops = () => {
    for (const label of stopLabels) label.classList.toggle("is-on", label.dataset.stop === state.influence);
  };
  const setStop = (stop: InfluenceStop) => {
    state.influence = stop;
    slider.value = String(STOPS.indexOf(stop));
    paintStops();
    onChange(state);
  };
  paintStops();
  slider.addEventListener("input", () => {
    setStop(STOPS[Number(slider.value)] ?? "all");
  });
  for (const label of stopLabels) {
    label.addEventListener("click", () => setStop((label.dataset.stop as InfluenceStop) ?? "all"));
  }
  influenceHead.append(influenceName, stops);
  influence.append(influenceHead, slider);

  const works = document.createElement("button");
  works.type = "button";
  works.className = "filter-toggle";
  const paintWorks = () => {
    works.textContent = state.includeWorks ? "include works" : "creators only";
    works.setAttribute("aria-pressed", state.includeWorks ? "true" : "false");
  };
  paintWorks();
  works.addEventListener("click", () => {
    state.includeWorks = !state.includeWorks;
    paintWorks();
    onChange(state);
  });

  const categories = document.createElement("div");
  categories.className = "filter-row categories";
  for (const category of categoriesIn(data)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "category-toggle";
    button.dataset.category = category;
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = categoryColor(category);
    const name = document.createElement("span");
    name.textContent = category.toLowerCase();
    button.append(swatch, name);
    const paint = () => {
      const on = !state.hiddenCategories.includes(category);
      button.classList.toggle("is-off", !on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    };
    paint();
    button.addEventListener("click", () => {
      if (state.hiddenCategories.includes(category)) {
        state.hiddenCategories = state.hiddenCategories.filter((item) => item !== category);
      } else {
        state.hiddenCategories = [...state.hiddenCategories, category];
      }
      paint();
      onChange(state);
    });
    categories.append(button);
  }

  const count = document.createElement("p");
  count.className = "filter-count";

  bar.append(influence, works, categories, count);
  parent.append(bar);

  return {
    setCount(nodes: number, edges: number) {
      const nodeWord = nodes === 1 ? "node" : "nodes";
      const edgeWord = edges === 1 ? "connection" : "connections";
      count.textContent = `${nodes} ${nodeWord} · ${edges} ${edgeWord}`;
    },
  };
}
