import { CATEGORY_FAMILIES, CATEGORY_STYLE } from "../graph/categories";
import {
  connectionType,
  INFLUENCE_STOPS,
  type FilterState,
  type InfluenceStop,
} from "../graph/filter";
import type { GraphView } from "./mount";

interface MakerHit {
  id: string;
  name: string;
}

export function mountChrome(
  parent: HTMLElement,
  state: FilterState,
  onFilter: () => void,
  view: () => GraphView | null,
  connectionTypes: () => string[],
  onPick: (id: string) => void,
  currentId: () => string | null,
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
  input.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    const query = input.value.trim();
    if (!query) {
      closeMenu();
      return;
    }
    searchTimer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`)
        .then((response) => response.json())
        .then((body: { makers?: MakerHit[] }) => {
          menu.replaceChildren();
          for (const maker of body.makers ?? []) {
            const item = document.createElement("li");
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = maker.name;
            button.addEventListener("click", () => openMaker(maker.id));
            item.append(button);
            menu.append(item);
          }
          menu.hidden = menu.childElementCount === 0;
        })
        .catch(() => closeMenu());
    }, 120);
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
    const except = currentId();
    const url = except ? `/api/search?random=1&except=${encodeURIComponent(except)}` : "/api/search?random=1";
    fetch(url)
      .then((response) => response.json())
      .then((body: { id?: string }) => {
        if (body.id) openMaker(body.id);
      })
      .catch(() => {});
  });

  const divider = document.createElement("span");
  divider.className = "divider";

  const filterLabel = document.createElement("span");
  filterLabel.className = "filter-label";
  filterLabel.textContent = "FILTER";

  const pills = document.createElement("div");
  pills.className = "pills";
  for (const family of CATEGORY_FAMILIES) {
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "pill";
    pill.dataset.category = family;
    pill.textContent = family;
    pill.style.setProperty("--pill", CATEGORY_STYLE[family].primary);
    const paint = () => {
      const on = !state.hiddenCategories.includes(family);
      pill.classList.toggle("is-off", !on);
      pill.setAttribute("aria-pressed", on ? "true" : "false");
    };
    paint();
    pill.addEventListener("click", () => {
      if (state.hiddenCategories.includes(family)) {
        state.hiddenCategories = state.hiddenCategories.filter((item) => item !== family);
      } else {
        state.hiddenCategories = [...state.hiddenCategories, family];
      }
      paint();
      onFilter();
    });
    pills.append(pill);
  }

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
    "search for a maker, or open a random one. filter by category, influence, and connection type. drag a node to move it.";
  help.addEventListener("click", () => {
    popover.hidden = !popover.hidden;
  });

  const bottomLeft = document.createElement("div");
  bottomLeft.className = "bottom-left";

  const influence = document.createElement("div");
  influence.className = "panel influence";
  const influenceHead = document.createElement("div");
  influenceHead.className = "panel-head";
  influenceHead.innerHTML = `INFLUENCE <svg viewBox="0 0 9 9" width="8.5" height="9" aria-hidden="true"><path d="M4.5 8.2V1.2M1.6 3.8 4.5 1.1 7.4 3.8" fill="none" stroke="#5F544C" stroke-width="1.2"/></svg>`;
  const sliderWrap = document.createElement("div");
  sliderWrap.className = "slider-wrap";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = String(INFLUENCE_STOPS.length - 1);
  slider.step = "1";
  slider.value = String(INFLUENCE_STOPS.indexOf(state.influence));
  slider.setAttribute("aria-label", "influence");
  const ticks = document.createElement("div");
  ticks.className = "ticks";
  const tickButtons = INFLUENCE_STOPS.map((stop) => {
    const tick = document.createElement("button");
    tick.type = "button";
    tick.dataset.stop = stop;
    tick.setAttribute("aria-label", stop);
    ticks.append(tick);
    return tick;
  });
  const paintStops = () => {
    for (const tick of tickButtons) tick.classList.toggle("is-on", tick.dataset.stop === state.influence);
  };
  const setStop = (stop: InfluenceStop) => {
    state.influence = stop;
    slider.value = String(INFLUENCE_STOPS.indexOf(stop));
    paintStops();
    onFilter();
  };
  paintStops();
  slider.addEventListener("input", () => setStop(INFLUENCE_STOPS[Number(slider.value)] ?? "all"));
  for (const tick of tickButtons) {
    tick.addEventListener("click", () => setStop((tick.dataset.stop as InfluenceStop) ?? "all"));
  }
  sliderWrap.append(slider, ticks);
  influence.append(influenceHead, sliderWrap);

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
  bottomLeft.append(influence, lower);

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
  return { refresh: paintTypes };
}