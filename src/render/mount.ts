import Graph from "graphology";
import FA2Layout from "graphology-layout-forceatlas2/worker";
import Sigma from "sigma";
import {
  categoryColor,
  categoryHover,
  categoryLabel,
  categorySelectedText,
} from "../graph/categories";
import type { GraphResponse, NodeKind } from "../graph/types";

const BACKGROUND = "#F1EDEB";
const CARD = "#FCFBFA";
const INK = "#1E1208";
const EDGE = "#1E1208";
const FONT_FAMILY = '"Geist Mono", ui-monospace, monospace';
const BASE_FONT = 11.5;
const BASE_BOX_H = 38;
const BASE_PAD_X = 18;
const WORK_RADIUS = 7;
const RUN_MS = 2600;
const SETTLE_MS = 700;

type NodeAttributes = {
  x: number;
  y: number;
  size: number;
  label: string;
  color: string;
  kind: NodeKind;
  category: string;
  subtitle?: string;
  fixed?: boolean;
};

type EdgeAttributes = {
  size: number;
  color: string;
  type: string;
};

type Box = { id: string; left: number; top: number; width: number; height: number };
type Extent = { x: [number, number]; y: [number, number] };
type Shape = { circle: number } | { hw: number; hh: number };

export type GraphView = {
  destroy: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  positions: () => Record<string, { x: number; y: number }>;
  setSidebarOpen: (open: boolean) => void;
};

export type MountOptions = {
  positions?: Record<string, { x: number; y: number }>;
  selected?: string | null;
  sidebarOpen?: boolean;
  onSelect?: (id: string) => void;
  onClear?: () => void;
};

const drag = { id: null as string | null, x: 0, y: 0 };

function metrics(scale: number) {
  const fontSize = Math.max(9, BASE_FONT * scale);
  const ratio = fontSize / BASE_FONT;
  return {
    font: `500 ${fontSize}px ${FONT_FAMILY}`,
    boxH: BASE_BOX_H * ratio,
    padX: BASE_PAD_X * ratio,
  };
}

function boxWidth(context: CanvasRenderingContext2D, label: string, scale: number): number {
  const box = metrics(scale);
  context.font = box.font;
  const trackingPx = 0.37 * scale;
  context.letterSpacing = `${trackingPx}px`;
  const tracking = Math.max(0, label.length - 1) * trackingPx;
  return Math.ceil(box.padX * 2 + context.measureText(label).width + tracking);
}

function borderPoint(
  center: { x: number; y: number },
  toward: { x: number; y: number },
  width: number,
  height: number,
): { x: number; y: number } | null {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return null;
  const ux = dx / length;
  const uy = dy / length;
  const tx = Math.abs(ux) < 1e-6 ? Infinity : width / 2 / Math.abs(ux);
  const ty = Math.abs(uy) < 1e-6 ? Infinity : height / 2 / Math.abs(uy);
  const distance = Math.min(tx, ty);
  return { x: center.x + ux * distance, y: center.y + uy * distance };
}

function boundary(
  center: { x: number; y: number },
  toward: { x: number; y: number },
  shape: Shape,
): { x: number; y: number } | null {
  if ("circle" in shape) {
    const dx = toward.x - center.x;
    const dy = toward.y - center.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) return null;
    return { x: center.x + (dx / length) * shape.circle, y: center.y + (dy / length) * shape.circle };
  }
  return borderPoint(center, toward, shape.hw * 2, shape.hh * 2);
}

function drawLabel(
  context: CanvasRenderingContext2D,
  center: { x: number; y: number },
  width: number,
  label: string,
  category: string,
  selected: boolean,
  hovered: boolean,
  scale: number,
): void {
  const box = metrics(scale);
  const left = center.x - width / 2;
  const top = center.y - box.boxH / 2;
  const primary = categoryColor(category);
  context.fillStyle = selected ? primary : hovered ? categoryHover(category) : CARD;
  context.fillRect(left, top, width, box.boxH);
  context.strokeStyle = primary;
  context.lineWidth = 1.25;
  context.strokeRect(left + 0.625, top + 0.625, width - 1.25, box.boxH - 1.25);
  context.font = box.font;
  context.letterSpacing = `${0.37 * scale}px`;
  context.fillStyle = selected ? categorySelectedText(category) : primary;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, center.x, center.y);
}

function drawTooltip(
  context: CanvasRenderingContext2D,
  center: { x: number; y: number },
  boxH: number,
  text: string,
): void {
  context.font = `500 10.5px ${FONT_FAMILY}`;
  context.letterSpacing = "1.29px";
  const width = Math.ceil(context.measureText(text).width + 18);
  const height = 24;
  const left = center.x - width / 2;
  const top = center.y - boxH / 2 - height - 8;
  context.fillStyle = INK;
  context.fillRect(left, top, width, height);
  context.beginPath();
  context.moveTo(center.x - 5.75, top + height);
  context.lineTo(center.x + 5.75, top + height);
  context.lineTo(center.x, top + height + 8);
  context.closePath();
  context.fill();
  context.fillStyle = "#F1EDEB";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, center.x, top + height / 2);
  context.letterSpacing = "0px";
}

export function mountGraph(container: HTMLElement, data: GraphResponse, options: MountOptions = {}): GraphView {
  const graph = new Graph<NodeAttributes, EdgeAttributes>({ type: "directed", multi: true });
  for (const node of data.nodes) {
    graph.addNode(node.id, {
      x: 0,
      y: 0,
      size: node.kind === "work" ? 0.15 : 0.42,
      label: node.label,
      color: categoryColor(node.category),
      kind: node.kind,
      category: node.category,
      subtitle: node.subtitle,
      fixed: false,
    });
  }
  const others = graph.nodes().filter((id) => id !== data.focus);
  const makerCount = graph.nodes().filter((id) => graph.getNodeAttribute(id, "kind") !== "work").length;
  const saved = options.positions ?? {};
  if (graph.hasNode(data.focus)) {
    const focusPos = saved[data.focus];
    graph.setNodeAttribute(data.focus, "x", focusPos?.x ?? 0);
    graph.setNodeAttribute(data.focus, "y", focusPos?.y ?? 0);
  }
  others.forEach((id, index) => {
    const kept = saved[id];
    if (kept) {
      graph.setNodeAttribute(id, "x", kept.x);
      graph.setNodeAttribute(id, "y", kept.y);
      return;
    }
    const angle = (2 * Math.PI * index) / Math.max(others.length, 1) - Math.PI / 2;
    const radius = makerCount <= 4 ? 0.55 : 1;
    const anchor = options.selected && saved[options.selected] ? saved[options.selected] : { x: 0, y: 0 };
    graph.setNodeAttribute(id, "x", anchor.x + Math.cos(angle) * radius);
    graph.setNodeAttribute(id, "y", anchor.y + Math.sin(angle) * radius);
  });
  for (const edge of data.edges) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
    graph.addEdgeWithKey(edge.id, edge.source, edge.target, { size: 1, color: EDGE, type: "line" });
  }

  const renderer = new Sigma(graph, container, {
    allowInvalidContainer: true,
    autoRescale: true,
    autoCenter: true,
    renderLabels: false,
    enableEdgeEvents: false,
    enableCameraRotation: false,
    defaultEdgeType: "line",
    defaultEdgeColor: EDGE,
    minEdgeThickness: 1,
    stagePadding: 88,
    zoomingRatio: 1.08,
    zoomDuration: 200,
    doubleClickZoomingRatio: 1.2,
    minCameraRatio: 0.25,
    maxCameraRatio: 2.5,
    labelFont: "Geist Mono, ui-monospace, monospace",
    defaultDrawNodeHover: () => {},
    nodeReducer: (_id, attr) => ({ ...attr, hidden: true, type: "circle", size: 1, color: BACKGROUND, label: null, forceLabel: false }),
    edgeReducer: (_id, attr) => ({ ...attr, hidden: true, type: "line", size: 0, color: EDGE }),
  });

  const overlay = renderer.createCanvas("markers", { beforeLayer: "mouse" });
  const context = overlay.getContext("2d");
  const boxes: Box[] = [];
  let labelScale = 1;
  const cardBox = () => metrics(labelScale);
  const cardWidth = (label: string) => (context ? boxWidth(context, label, labelScale) : 0);
  let hovered: string | null = null;
  let selected: string | null = options.selected ?? null;
  let sidebarOpen = options.sidebarOpen ?? false;
  let press: { id: string; x: number; y: number } | null = null;
  let backgroundPress: { x: number; y: number } | null = null;

  const extentOf = (): Extent => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    graph.forEachNode((_id, attr) => {
      minX = Math.min(minX, attr.x);
      maxX = Math.max(maxX, attr.x);
      minY = Math.min(minY, attr.y);
      maxY = Math.max(maxY, attr.y);
    });
    if (!Number.isFinite(minX)) return { x: [-1, 1], y: [-1, 1] };
    return { x: [minX, maxX], y: [minY, maxY] };
  };

  const safeArea = (width: number, height: number) => {
    const topBar = document.querySelector(".topbar");
    const top = (topBar?.getBoundingClientRect().bottom ?? 86) + 24;
    return {
      left: sidebarOpen ? 344 : 28,
      right: width - 72,
      top,
      bottom: height - 126,
    };
  };

  const fit = () => {
    renderer.resize();
    const { width, height } = renderer.getDimensions();
    if (width < 2 || height < 2 || !context) return;

    const safe = safeArea(width, height);
    const safeW = Math.max(120, safe.right - safe.left - 180);
    const safeH = Math.max(120, safe.bottom - safe.top - 180);

    renderer.setCustomBBox(null);
    renderer.setSetting("stagePadding", 24);
    camera.setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
    renderer.refresh();

    const ratio = Math.max(renderer.getGraphToViewportRatio(), 0.0001);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
      graph.forEachNode((_id, attr) => {
        const halfW = (attr.kind === "work" ? WORK_RADIUS : cardWidth(attr.label) / 2) / ratio;
      const halfH = (attr.kind === "work" ? WORK_RADIUS : cardBox().boxH / 2) / ratio;
      minX = Math.min(minX, attr.x - halfW);
      maxX = Math.max(maxX, attr.x + halfW);
      minY = Math.min(minY, attr.y - halfH);
      maxY = Math.max(maxY, attr.y + halfH);
    });
    if (!Number.isFinite(minX)) return;

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let halfW = Math.max((maxX - minX) / 2, 0.2);
    let halfH = Math.max((maxY - minY) / 2, 0.2);
    if (makerCount <= 6) {
      halfW = Math.max(halfW, halfH, 1.1) * 1.8;
      halfH = halfW;
    }
    renderer.setCustomBBox({ x: [cx - halfW, cx + halfW], y: [cy - halfH, cy + halfH] });
    camera.setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
    renderer.refresh();

    const viewBounds = () => {
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      graph.forEachNode((_id, attr) => {
        const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
        const halfWidth = attr.kind === "work" ? WORK_RADIUS : cardWidth(attr.label) / 2;
        const halfHeight = attr.kind === "work" ? WORK_RADIUS : cardBox().boxH / 2;
        left = Math.min(left, center.x - halfWidth);
        right = Math.max(right, center.x + halfWidth);
        top = Math.min(top, center.y - halfHeight);
        bottom = Math.max(bottom, center.y + halfHeight);
      });
      return { left, right, top, bottom, width: right - left, height: bottom - top };
    };

    const view = viewBounds();
    const fill = Math.min(safeW / Math.max(view.width, 1), safeH / Math.max(view.height, 1));
    if (fill < 1) camera.setState({ ratio: camera.ratio / fill });
    renderer.refresh();

    const fitted = viewBounds();
    const dx = (safe.left + safe.right) / 2 - (fitted.left + fitted.right) / 2;
    let dy = (safe.top + safe.bottom) / 2 - (fitted.top + fitted.bottom) / 2;
    if (fitted.top + dy < safe.top) dy = safe.top - fitted.top;
    const from = renderer.viewportToFramedGraph({ x: width / 2, y: height / 2 });
    const to = renderer.viewportToFramedGraph({ x: width / 2 - dx, y: height / 2 - dy });
    camera.setState({ x: camera.x + (to.x - from.x), y: camera.y + (to.y - from.y) });
    renderer.refresh();
  };

  const panToSafe = () => {
    renderer.resize();
    const { width, height } = renderer.getDimensions();
    if (width < 2 || height < 2 || !context) return;
    const safe = safeArea(width, height);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    graph.forEachNode((_id, attr) => {
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const halfWidth = attr.kind === "work" ? WORK_RADIUS : cardWidth(attr.label) / 2;
      const halfHeight = attr.kind === "work" ? WORK_RADIUS : cardBox().boxH / 2;
      left = Math.min(left, center.x - halfWidth);
      right = Math.max(right, center.x + halfWidth);
      top = Math.min(top, center.y - halfHeight);
      bottom = Math.max(bottom, center.y + halfHeight);
    });
    if (!Number.isFinite(left)) return;
    let dx = (safe.left + safe.right) / 2 - (left + right) / 2;
    let dy = (safe.top + safe.bottom) / 2 - (top + bottom) / 2;
    if (top + dy < safe.top) dy = safe.top - top;
    const from = renderer.viewportToFramedGraph({ x: width / 2, y: height / 2 });
    const to = renderer.viewportToFramedGraph({ x: width / 2 - dx, y: height / 2 - dy });
    camera.setState({ x: camera.x + (to.x - from.x), y: camera.y + (to.y - from.y) });
    renderer.refresh();
  };

  const cardsOverflow = () => {
    const { width, height } = renderer.getDimensions();
    if (!context) return false;
    const safe = safeArea(width, height);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    graph.forEachNode((_id, attr) => {
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const halfWidth = attr.kind === "work" ? WORK_RADIUS : cardWidth(attr.label) / 2;
      const halfHeight = attr.kind === "work" ? WORK_RADIUS : cardBox().boxH / 2;
      left = Math.min(left, center.x - halfWidth);
      right = Math.max(right, center.x + halfWidth);
      top = Math.min(top, center.y - halfHeight);
      bottom = Math.max(bottom, center.y + halfHeight);
    });
    if (!Number.isFinite(left)) return false;
    return left < safe.left - 1 || right > safe.right + 1 || top < safe.top - 1 || bottom > safe.bottom + 1;
  };

  const makersOf = (workId: string) =>
    graph.neighbors(workId).filter((neighbor) => graph.getNodeAttribute(neighbor, "kind") !== "work");

  const placeWorks = () => {
    if (!context) return;
    const works = graph.nodes().filter((id) => graph.getNodeAttribute(id, "kind") === "work");
    const grouped = new Map<string, string[]>();
    for (const id of works) {
      const makers = makersOf(id);
      if (makers.length === 0) continue;
      const key = makers.length >= 2 ? makers.slice(0, 2).sort().join("|") : makers[0];
      const list = grouped.get(key) ?? [];
      list.push(id);
      grouped.set(key, list);
    }
    for (const [key, ids] of grouped) {
      const ends = key.split("|");
      ids.forEach((id, index) => {
        if (ends.length === 2 && graph.hasNode(ends[0]) && graph.hasNode(ends[1])) {
          const from = graph.getNodeAttributes(ends[0]);
          const to = graph.getNodeAttributes(ends[1]);
          const t = (index + 1) / (ids.length + 1);
          graph.setNodeAttribute(id, "x", from.x + (to.x - from.x) * t);
          graph.setNodeAttribute(id, "y", from.y + (to.y - from.y) * t);
        } else if (graph.hasNode(ends[0])) {
          const maker = graph.getNodeAttributes(ends[0]);
          const center = renderer.graphToViewport({ x: maker.x, y: maker.y });
          const spread = (index - (ids.length - 1) / 2) * 28;
          const spot = renderer.viewportToGraph({
            x: center.x + spread,
            y: center.y + cardBox().boxH / 2 + 16,
          });
          graph.setNodeAttribute(id, "x", spot.x);
          graph.setNodeAttribute(id, "y", spot.y);
        }
        graph.setNodeAttribute(id, "fixed", true);
      });
    }
  };

  const makerCards = () =>
    graph
      .nodes()
      .filter((id) => graph.getNodeAttribute(id, "kind") !== "work")
      .map((id) => {
        const attr = graph.getNodeAttributes(id);
        const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
        return { id, center, width: cardWidth(attr.label), height: cardBox().boxH };
      });

  const cardsOverlap = () => {
    if (!context) return false;
    const items = makerCards();
    const gap = graph.nodes().some((id) => graph.getNodeAttribute(id, "kind") === "work") ? 16 : 12;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const overlapX = (a.width + b.width) / 2 + gap - Math.abs(b.center.x - a.center.x);
        const overlapY = (a.height + b.height) / 2 + gap - Math.abs(b.center.y - a.center.y);
        if (overlapX > 0 && overlapY > 0) return true;
      }
    }
    return false;
  };

  const spreadFromCenter = (factorX: number, factorY: number) => {
    const makers = graph.nodes().filter((id) => graph.getNodeAttribute(id, "kind") !== "work");
    if (makers.length === 0) return;
    let cx = 0;
    let cy = 0;
    for (const id of makers) {
      const attr = graph.getNodeAttributes(id);
      cx += attr.x;
      cy += attr.y;
    }
    cx /= makers.length;
    cy /= makers.length;
    for (const id of makers) {
      const attr = graph.getNodeAttributes(id);
      graph.setNodeAttribute(id, "x", cx + (attr.x - cx) * factorX);
      graph.setNodeAttribute(id, "y", cy + (attr.y - cy) * factorY);
    }
  };

  const settleView = () => {
    const run = () => {
      if (stopped || drag.id) return;
      labelScale = 1;
      if (makerCount <= 6) {
        const makers = graph.nodes().filter((id) => graph.getNodeAttribute(id, "kind") !== "work");
        let cx = 0;
        let cy = 0;
        for (const id of makers) {
          const attr = graph.getNodeAttributes(id);
          cx += attr.x;
          cy += attr.y;
        }
        cx /= Math.max(makers.length, 1);
        cy /= Math.max(makers.length, 1);
        let span = 0;
        for (const id of makers) {
          const attr = graph.getNodeAttributes(id);
          span = Math.max(span, Math.hypot(attr.x - cx, attr.y - cy));
        }
        if (span > 0.55) {
          const scale = 0.55 / span;
          graph.forEachNode((id, attr) => {
            graph.setNodeAttribute(id, "x", cx + (attr.x - cx) * scale);
            graph.setNodeAttribute(id, "y", cy + (attr.y - cy) * scale);
          });
        }
      }
      fit();
      for (let pass = 0; pass < 12 && cardsOverlap(); pass++) {
        const { width, height } = renderer.getDimensions();
        const safe = safeArea(width, height);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        graph.forEachNode((_id, attr) => {
          if (attr.kind === "work") return;
          minX = Math.min(minX, attr.x);
          maxX = Math.max(maxX, attr.x);
          minY = Math.min(minY, attr.y);
          maxY = Math.max(maxY, attr.y);
        });
        const layoutAspect = (maxX - minX) / Math.max(maxY - minY, 0.001);
        const safeAspect = (safe.right - safe.left) / Math.max(safe.bottom - safe.top, 1);
        if (layoutAspect < safeAspect * 0.98) spreadFromCenter(1.04, 1);
        else labelScale = Math.max(0.72, labelScale * 0.96);
        fit();
      }
      for (let pass = 0; pass < 10 && cardsOverlap() && labelScale > 0.72; pass++) {
        labelScale = Math.max(0.72, labelScale * 0.96);
        fit();
      }
      panToSafe();
      placeWorks();
      for (let pass = 0; pass < 8 && cardsOverflow(); pass++) {
        camera.setState({ ratio: camera.ratio * 1.05 });
        renderer.refresh();
        panToSafe();
      }
      for (let pass = 0; pass < 8 && cardsOverlap() && labelScale > 0.72; pass++) {
        labelScale = Math.max(0.72, labelScale * 0.96);
        fit();
      }
      panToSafe();
    };
    if (document.fonts.status === "loaded") run();
    else document.fonts.ready.then(run).catch(run);
  };

  const draw = () => {
    if (!context) return;
    const { width, height } = renderer.getDimensions();
    const ratio = window.devicePixelRatio || 1;
    const bitmapW = Math.max(1, Math.floor(width * ratio));
    const bitmapH = Math.max(1, Math.floor(height * ratio));
    if (overlay.width !== bitmapW || overlay.height !== bitmapH) {
      overlay.width = bitmapW;
      overlay.height = bitmapH;
    }
    overlay.style.width = `${width}px`;
    overlay.style.height = `${height}px`;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    boxes.length = 0;

    const place = (id: string) => {
      const attr = graph.getNodeAttributes(id);
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const shape: Shape =
        attr.kind === "work"
          ? { circle: WORK_RADIUS }
          : { hw: cardWidth(attr.label) / 2, hh: cardBox().boxH / 2 };
      return { attr, center, shape };
    };

    const related = new Set<string>();
    if (selected && graph.hasNode(selected)) {
      related.add(selected);
      for (const neighbor of graph.neighbors(selected)) related.add(neighbor);
    }
    const dimmed = (id: string) => Boolean(selected && related.size > 0 && !related.has(id));

    context.strokeStyle = EDGE;
    context.lineWidth = 1;
    graph.forEachEdge((_edge, _attr, source, target) => {
      const from = place(source);
      const to = place(target);
      const start = boundary(from.center, to.center, from.shape);
      const end = boundary(to.center, from.center, to.shape);
      if (!start || !end) return;
      context.globalAlpha = selected && source !== selected && target !== selected ? 0.28 : 1;
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
      context.globalAlpha = 1;
    });

    const ids = graph.nodes().filter((id) => id !== data.focus);
    if (graph.hasNode(data.focus)) ids.push(data.focus);
    for (const id of ids) {
      const attr = graph.getNodeAttributes(id);
      if (attr.kind === "work") continue;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const widthPx = cardWidth(attr.label);
      const isSelected = id === selected;
      context.globalAlpha = dimmed(id) ? 0.38 : 1;
      drawLabel(context, center, widthPx, attr.label, attr.category, isSelected, id === hovered && !isSelected, labelScale);
      context.globalAlpha = 1;
      boxes.push({
        id,
        left: center.x - widthPx / 2,
        top: center.y - cardBox().boxH / 2,
        width: widthPx,
        height: cardBox().boxH,
      });
    }

    for (const id of ids) {
      const attr = graph.getNodeAttributes(id);
      if (attr.kind !== "work") continue;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      context.globalAlpha = dimmed(id) ? 0.38 : 1;
      context.fillStyle = categoryColor(attr.category);
      context.beginPath();
      context.arc(center.x, center.y, WORK_RADIUS, 0, Math.PI * 2);
      context.fill();
      context.globalAlpha = 1;
    }

    if (hovered && graph.hasNode(hovered) && !drag.id) {
      const attr = graph.getNodeAttributes(hovered);
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      if (attr.kind === "work") {
        const node = data.nodes.find((item) => item.id === hovered);
        const text = attr.subtitle || (node?.year ? `${attr.label} · ${node.year}` : attr.label);
        drawTooltip(context, center, WORK_RADIUS * 2, text);
      } else {
        drawTooltip(context, center, cardBox().boxH, attr.subtitle || categoryLabel(attr.category, attr.kind));
      }
    }
  };

  renderer.on("afterRender", draw);

  const hit = (x: number, y: number): string | null => {
    for (let i = boxes.length - 1; i >= 0; i--) {
      const item = boxes[i];
      if (x >= item.left && x <= item.left + item.width && y >= item.top && y <= item.top + item.height) return item.id;
    }
    let found: string | null = null;
    graph.forEachNode((id, attr) => {
      if (attr.kind !== "work") return;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      if (Math.hypot(x - center.x, y - center.y) <= WORK_RADIUS + 4) found = id;
    });
    return found;
  };

  const layout = new FA2Layout(graph, {
    settings: {
      gravity: 0.35,
      scalingRatio: 16,
      slowDown: 8,
      barnesHutOptimize: false,
      strongGravityMode: false,
      linLogMode: false,
      outboundAttractionDistribution: false,
      adjustSizes: true,
      edgeWeightInfluence: 0,
    },
    outputReducer: (key, attr) => {
      if (key === drag.id) {
        attr.x = drag.x;
        attr.y = drag.y;
      }
      return attr;
    },
  });

  let stopped = false;
  const timers: number[] = [];
  const later = (ms: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      if (!stopped) fn();
    }, ms);
    timers.push(id);
  };

  const camera = renderer.getCamera();
  const mouse = renderer.getMouseCaptor();
  const mouseCanvas = renderer.getCanvases().mouse;
  if (mouseCanvas) mouseCanvas.style.cursor = "grab";

  const moveTo = (id: string, x: number, y: number) => {
    const position = renderer.viewportToGraph({ x, y });
    drag.x = position.x;
    drag.y = position.y;
    graph.setNodeAttribute(id, "x", position.x);
    graph.setNodeAttribute(id, "y", position.y);
  };

  const startDrag = (id: string, x: number, y: number) => {
    if (drag.id) return;
    layout.stop();
    if (!renderer.getCustomBBox()) renderer.setCustomBBox(extentOf());
    drag.id = id;
    hovered = null;
    graph.setNodeAttribute(id, "fixed", true);
    moveTo(id, x, y);
    camera.disable();
    container.classList.add("is-dragging");
    if (mouseCanvas) mouseCanvas.style.cursor = "grabbing";
  };

  const endDrag = () => {
    const id = drag.id;
    if (!id) return;
    drag.id = null;
    camera.enable();
    container.classList.remove("is-dragging");
    if (mouseCanvas) mouseCanvas.style.cursor = "grab";
    layout.start();
    later(SETTLE_MS, () => {
      layout.stop();
      if (graph.hasNode(id)) graph.setNodeAttribute(id, "fixed", false);
    });
  };

  mouse.on("mousedown", (event) => {
    const original = event.original;
    if ("button" in original && original.button !== 0) return;
    const id = hit(event.x, event.y);
    if (!id) {
      backgroundPress = { x: event.x, y: event.y };
      return;
    }
    event.preventSigmaDefault();
    event.original.preventDefault();
    press = { id, x: event.x, y: event.y };
  });

  renderer.on("downNode", ({ node, event }) => {
    event.preventSigmaDefault();
    press = { id: node, x: event.x, y: event.y };
  });

  mouse.on("mousemovebody", (event) => {
    if (press && !drag.id && Math.hypot(event.x - press.x, event.y - press.y) > 4) {
      startDrag(press.id, event.x, event.y);
    }
    if (drag.id) {
      event.preventSigmaDefault();
      event.original.preventDefault();
      moveTo(drag.id, event.x, event.y);
      return;
    }
    const next = hit(event.x, event.y);
    if (next !== hovered) {
      hovered = next;
      if (mouseCanvas) mouseCanvas.style.cursor = next ? "pointer" : "grab";
      renderer.refresh();
    }
  });

  mouse.on("mouseup", (event) => {
    if (drag.id) {
      endDrag();
      press = null;
      backgroundPress = null;
      return;
    }
    if (press) {
      selected = press.id;
      const id = press.id;
      press = null;
      renderer.refresh();
      options.onSelect?.(id);
      return;
    }
    if (backgroundPress && Math.hypot(event.x - backgroundPress.x, event.y - backgroundPress.y) < 4) {
      selected = null;
      renderer.refresh();
      options.onClear?.();
    }
    backgroundPress = null;
  });

  const fresh = !options.positions;
  if (fresh) {
    layout.start();
    later(RUN_MS, () => {
      if (drag.id) return;
      layout.stop();
      settleView();
    });
  } else {
    later(0, () => {
      if (drag.id) return;
      settleView();
    });
  }

  const refit = () => {
    if (drag.id || layout.isRunning()) return;
    settleView();
  };
  document.fonts.ready.then(refit).catch(() => {});
  document.fonts.addEventListener("loadingdone", refit);
  window.addEventListener("resize", refit);

  return {
    zoomIn: () => camera.animatedZoom({ duration: 200 }),
    zoomOut: () => camera.animatedUnzoom({ duration: 200 }),
    fit: settleView,
    positions: () => {
      const next: Record<string, { x: number; y: number }> = {};
      graph.forEachNode((id, attr) => {
        next[id] = { x: attr.x, y: attr.y };
      });
      return next;
    },
    setSidebarOpen: (open: boolean) => {
      sidebarOpen = open;
      settleView();
    },
    destroy: () => {
      stopped = true;
      for (const id of timers) window.clearTimeout(id);
      document.fonts.removeEventListener("loadingdone", refit);
      window.removeEventListener("resize", refit);
      layout.kill();
      renderer.kill();
    },
  };
}
