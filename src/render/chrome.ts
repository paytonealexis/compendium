import { CATEGORY_FAMILIES, CATEGORY_STYLE } from "../graph/categories";
import {
  clampStopIndex,
  connectionType,
  pickRandomVisible,
  searchVisible,
  type FilterState,
} from "../graph/filter";
import type { GraphNode, GraphResponse } from "../graph/types";
import type { GraphView } from "./mount";

export function mountChrome(
  parent: HTMLElement,
  state: FilterState,
  onFilter: () => void,
  view: () => GraphView | null,
  connectionTypes: () => string[],
  onPick: (id: string) => void,
  currentId: () => string | null,
  visible: () => GraphResponse,
  stops: () => number[],
  makers: () => GraphNode[],
): { refresh: () => void } {
  const logo = document.createElement("button");
  logo.type = "button";
  logo.className = "logo";
  logo.setAttribute("aria-label", "reset to the default maker");
  logo.addEventListener("click", () => {
    location.assign("/");
  });

  const top = document.createElement("div");
  top.className = "topbar";

  const searchWrap = document.createElement("div");
  searchWrap.className = "search";
  const searchIcon = document.createElement("span");
  searchIcon.className = "search-icon";
  searchIcon.setAttribute("aria-hidden", "true");
  searchIcon.innerHTML =
    `<svg viewBox="0 0 12 12" width="12" height="12" fill="none"><circle cx="5.15" cy="5.15" r="3.2" stroke="currentColor" stroke-width="1.75"/><path d="M7.55 7.55 10.35 10.35" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>`;
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "search creators";
  input.setAttribute("aria-label", "search creators");
  input.autocomplete = "off";
  const menu = document.createElement("ul");
  menu.className = "search-menu";
  menu.hidden = true;
  searchWrap.append(searchIcon, input, menu);

  let searchTimer = 0;
  const closeMenu = () => {
    menu.hidden = true;
    menu.replaceChildren();
  };
  const openMaker = (id: string) => {
    onPick(id);
  };
  const paintHits = (query: string) => {
    const current = visible();
    const hits = searchVisible(
      makers(),
      new Set(current.nodes.map((node) => node.id)),
      query,
    );
    menu.replaceChildren();
    for (const maker of hits) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = maker.label;
      button.addEventListener("click", () => openMaker(maker.id));
      item.append(button);
      menu.append(item);
    }
    menu.hidden = menu.childElementCount === 0;
  };
  input.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    const query = input.value.trim();
    if (!query) {
      closeMenu();
      return;
    }
    searchTimer = window.setTimeout(() => paintHits(query), 120);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu();
    if (event.key === "Enter") {
      const first = menu.querySelector("button");
      if (first) first.click();
    }
  });

  const random = document.createElement("button");
  random.type = "button";
  random.className = "random";
  const randomIcon = document.createElement("span");
  randomIcon.className = "random-icon";
  randomIcon.setAttribute("aria-hidden", "true");
  randomIcon.innerHTML =
    `<svg viewBox="0 0 12 12" width="12" height="12" fill="none"><path d="M9.85 6A3.85 3.85 0 1 1 8.55 2.85" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M8.35 1.45v2.2h2.2" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  random.append(randomIcon, document.createTextNode("random"));
  random.addEventListener("click", () => {
    const current = visible();
    const id = pickRandomVisible(current.nodes, current.edges, Math.random, currentId());
    if (id) openMaker(id);
  });

  const divider = document.createElement("span");
  divider.className = "divider";

  const filterLabel = document.createElement("span");
  filterLabel.className = "filter-label";
  filterLabel.textContent = "FILTER";

  const pills = document.createElement("div");
  pills.className = "pills";
  const pillButtons: HTMLButtonElement[] = [];
  const paintPills = () => {
    for (const pill of pillButtons) {
      const family = pill.dataset.category ?? "";
      const on = !state.hiddenCategories.includes(family);
      pill.classList.toggle("is-off", !on);
      pill.setAttribute("aria-pressed", on ? "true" : "false");
    }
  };
  for (const family of CATEGORY_FAMILIES) {
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "pill";
    pill.dataset.category = family;
    pill.textContent = family;
    pill.style.setProperty("--pill", CATEGORY_STYLE[family].primary);
    pill.addEventListener("click", () => {
      if (state.hiddenCategories.includes(family)) {
        state.hiddenCategories = state.hiddenCategories.filter((item) => item !== family);
      } else {
        state.hiddenCategories = [...state.hiddenCategories, family];
      }
      paintPills();
      onFilter();
    });
    pills.append(pill);
    pillButtons.push(pill);
  }
  paintPills();

  top.append(searchWrap, random, divider, filterLabel, pills);

  const help = document.createElement("button");
  help.type = "button";
  help.className = "help";
  help.textContent = "?";
  help.setAttribute("aria-label", "help");
  const popover = document.createElement("div");
  popover.className = "help-pop";
  popover.hidden = true;
  popover.textContent =
    "search for a maker, or open a random one. filter by category, connections, and connection type. drag a node to move it.";
  help.addEventListener("click", () => {
    popover.hidden = !popover.hidden;
  });

  const bottomLeft = document.createElement("div");
  bottomLeft.className = "bottom-left";

  const connections = document.createElement("div");
  connections.className = "panel connections";
  const connectionsHead = document.createElement("div");
  connectionsHead.className = "panel-head";
  const connectionsLabel = document.createElement("span");
  connectionsLabel.textContent = "CONNECTIONS";
  const readout = document.createElement("span");
  readout.className = "stop-readout";
  connectionsHead.append(connectionsLabel, readout);
  const sliderWrap = document.createElement("div");
  sliderWrap.className = "slider-wrap";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "4";
  slider.step = "1";
  slider.value = String(clampStopIndex(state.connectionStop));
  slider.setAttribute("aria-label", "connections");
  const ticks = document.createElement("div");
  ticks.className = "ticks";
  const tickButtons = [0, 1, 2, 3, 4].map((index) => {
    const tick = document.createElement("button");
    tick.type = "button";
    tick.dataset.stop = String(index);
    tick.setAttribute("aria-label", `connections stop ${index}`);
    ticks.append(tick);
    return tick;
  });
  const paintStops = () => {
    const values = stops();
    const index = clampStopIndex(state.connectionStop);
    state.connectionStop = index;
    slider.value = String(index);
    const threshold = values[index] ?? 1;
    readout.textContent = `${threshold}+`;
    connections.dataset.stops = values.join(",");
    connections.dataset.stop = String(index);
    connections.dataset.threshold = String(threshold);
    slider.title = `${threshold}+ connections`;
    for (const tick of tickButtons) {
      const tickIndex = Number(tick.dataset.stop);
      tick.classList.toggle("is-on", tickIndex === index);
      tick.title = `${values[tickIndex] ?? 1}+`;
    }
  };
  const setStop = (stop: number) => {
    state.connectionStop = clampStopIndex(stop);
    paintStops();
    onFilter();
  };
  paintStops();
  slider.addEventListener("input", () => setStop(Number(slider.value)));
  for (const tick of tickButtons) {
    tick.addEventListener("click", () => setStop(Number(tick.dataset.stop)));
  }
  sliderWrap.append(slider, ticks);
  connections.append(connectionsHead, sliderWrap);

  const lower = document.createElement("div");
  lower.className = "panel lower";
  const works = document.createElement("button");
  works.type = "button";
  works.className = "works";
  const worksLabel = document.createElement("span");
  const split = document.createElement("span");
  split.className = "split";
  const paintWorks = () => {
    worksLabel.textContent = state.includeWorks ? "works shown" : "creators only";
    works.setAttribute("aria-pressed", state.includeWorks ? "true" : "false");
    split.classList.toggle("is-on", state.includeWorks);
  };
  paintWorks();
  works.append(split, worksLabel);
  works.addEventListener("click", () => {
    state.includeWorks = !state.includeWorks;
    paintWorks();
    onFilter();
  });

  const types = document.createElement("div");
  types.className = "types";
  const typesButton = document.createElement("button");
  typesButton.type = "button";
  typesButton.className = "types-button";
  const typesMenu = document.createElement("div");
  typesMenu.className = "types-menu";
  typesMenu.hidden = true;
  const listedTypes = () => connectionTypes().map(connectionType).filter(Boolean);
  const paintTypes = () => {
    const menuTypes = listedTypes();
    const hidden = new Set(state.hiddenConnections.map(connectionType));
    const on = menuTypes.filter((type) => !hidden.has(type)).length;
    typesButton.replaceChildren();
    const label = document.createElement("span");
    label.textContent = "connection types";
    const count = document.createElement("span");
    count.className = "type-count";
    count.textContent = `${on}/${menuTypes.length}`;
    const chevron = document.createElement("span");
    chevron.className = "chevron";
    chevron.innerHTML = `<svg viewBox="0 0 11 9" width="11" height="9" aria-hidden="true"><path d="M1 2.2 5.5 7 10 2.2" fill="none" stroke="#5F544C" stroke-width="1.3"/></svg>`;
    typesButton.append(label, count, chevron);
    typesMenu.replaceChildren();
    for (const type of menuTypes) {
      const option = document.createElement("button");
      option.type = "button";
      option.textContent = type;
      const shown = !hidden.has(type);
      option.classList.toggle("is-off", !shown);
      option.setAttribute("aria-pressed", shown ? "true" : "false");
      option.addEventListener("click", () => {
        if (state.hiddenConnections.map(connectionType).includes(type)) {
          state.hiddenConnections = state.hiddenConnections.filter((item) => connectionType(item) !== type);
        } else {
          state.hiddenConnections = [...state.hiddenConnections, type];
        }
        paintTypes();
        onFilter();
      });
      typesMenu.append(option);
    }
  };
  paintTypes();
  typesButton.addEventListener("click", () => {
    typesMenu.hidden = !typesMenu.hidden;
  });
  types.append(typesButton, typesMenu);
  lower.append(works, types);
  bottomLeft.append(connections, lower);

  const zoom = document.createElement("div");
  zoom.className = "zoom";
  const zoomButton = (label: string, svg: string, action: () => void) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.innerHTML = svg;
    button.addEventListener("click", action);
    zoom.append(button);
  };
  zoomButton("zoom in", `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M9 2.5v13M2.5 9h13" fill="none" stroke="#1E1208" stroke-width="1.8"/></svg>`, () => view()?.zoomIn());
  zoomButton("zoom out", `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M2.5 9h13" fill="none" stroke="#1E1208" stroke-width="1.8"/></svg>`, () => view()?.zoomOut());
  zoomButton(
    "fit to screen",
    `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M2 6V2h4M12 2h4v4M16 12v4h-4M6 16H2v-4" fill="none" stroke="#1E1208" stroke-width="1.6"/></svg>`,
    () => view()?.fit(),
  );

  parent.append(logo, top, help, popover, bottomLeft, zoom);
  return {
    refresh: () => {
      paintPills();
      paintStops();
      paintWorks();
      paintTypes();
    },
  };
}
