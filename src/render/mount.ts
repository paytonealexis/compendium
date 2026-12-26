import { NodeSquareProgram } from "@sigma/node-square";
import Graph from "graphology";
import FA2Layout from "graphology-layout-forceatlas2/worker";
import Sigma from "sigma";
import { NodeCircleProgram } from "sigma/rendering";
import {
  categoryColor,
  categoryHover,
  categoryLabel,
  categorySelectedText,
} from "../graph/categories";
import { hopDistances } from "../graph/component";
import { coarsenCommunities, louvainCommunities } from "../graph/community";
import {
  connectedGroups,
  layoutConnectionGraph,
  layoutFocusComponent,
  packSatelliteComponents,
  spaceCommunities,
} from "../graph/layout";
import type { GraphResponse, NodeKind } from "../graph/types";

const CARD = "#FCFBFA";
const INK = "#1E1208";
const EDGE = "#1E1208";
const EDGE_SOFT = "rgba(30, 18, 8, 0.32)";
const EDGE_BRIDGE = "rgba(30, 18, 8, 0.24)";
const EDGE_DEEP = "rgba(30, 18, 8, 0.14)";
const FONT_FAMILY = '"Geist Mono", ui-monospace, monospace';
const BASE_FONT = 11.5;
const BASE_BOX_H = 38;
const BASE_PAD_X = 18;
const WORK_RADIUS = 3.5;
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
  type?: string;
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
export type GraphView = {
  destroy: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  select: (id: string) => void;
  clear: () => void;
  positions: () => Record<string, { x: number; y: number }>;
  setSidebarOpen: (open: boolean) => void;
};

export type MountOptions = {
  positions?: Record<string, { x: number; y: number }>;
  animateFrom?: Record<string, { x: number; y: number }>;
  selected?: string | null;
  sidebarOpen?: boolean;
  onSelect?: (id: string) => void;
  onClear?: () => void;
  onSettled?: () => void;
};

const drag = { id: null as string | null, x: 0, y: 0 };

function hashUnit(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}

function fade(color: string, amount: number): string {
  const hex = color.replace("#", "");
  if (hex.length !== 6) return color;
  const mix = (start: number, end: number) => Math.round(start + (end - start) * amount);
  const r = mix(Number.parseInt(hex.slice(0, 2), 16), 241);
  const g = mix(Number.parseInt(hex.slice(2, 4), 16), 237);
  const b = mix(Number.parseInt(hex.slice(4, 6), 16), 235);
  return `rgb(${r}, ${g}, ${b})`;
}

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
      type: node.kind === "work" ? "circle" : "square",
      subtitle: node.subtitle,
      fixed: false,
    });
  }
  const makerCount = graph.nodes().filter((id) => graph.getNodeAttribute(id, "kind") !== "work").length;
  const focused = Boolean(options.selected);
  const huge = makerCount > 18 && !focused;
  const degreeOf = new Map<string, number>();
  for (const edge of data.edges) {
    degreeOf.set(edge.source, (degreeOf.get(edge.source) ?? 0) + 1);
    if (edge.target !== edge.source) degreeOf.set(edge.target, (degreeOf.get(edge.target) ?? 0) + 1);
  }
  const maxDegree = Math.max(1, ...data.nodes.map((node) => degreeOf.get(node.id) ?? node.totalDegree));
  const saved = options.positions ?? {};
  const animateFrom = options.animateFrom ?? {};
  const seededEdges = data.edges
    .filter((edge) => graph.hasNode(edge.source) && graph.hasNode(edge.target))
    .map((edge) => ({ source: edge.source, target: edge.target }));
  const laid = Object.keys(saved).length === 0 && !focused ? layoutConnectionGraph(graph.nodes(), seededEdges) : null;
  const focusCards = graph
    .nodes()
    .filter((id) => graph.getNodeAttribute(id, "kind") !== "work")
    .map((id) => {
      const label = graph.getNodeAttribute(id, "label");
      return { id, width: Math.max(72, Math.ceil(36 + label.length * 7.6)), height: 38 };
    });
  const focusWalk =
    focused && options.selected ? hopDistances(graph.nodes(), seededEdges, options.selected) : null;
  const focusedLayout =
    focused && options.selected && Object.keys(saved).length === 0
      ? layoutFocusComponent(options.selected, focusWalk?.hops ?? new Map(), focusWalk?.parents ?? new Map(), focusCards)
      : null;
  const seeded = focusedLayout ?? laid?.positions ?? {};
  let communityOf = laid?.communities ?? new Map<string, string>();
  const targets: Record<string, { x: number; y: number }> = {};
  graph.forEachNode((id) => {
    const kept = saved[id];
    const start = kept ?? seeded[id];
    if (start) {
      graph.setNodeAttribute(id, "x", start.x);
      graph.setNodeAttribute(id, "y", start.y);
      targets[id] = { x: start.x, y: start.y };
    } else {
      const angle = hashUnit(id) * Math.PI * 2;
      const radius = (huge ? 8 : 2.4) * (0.45 + hashUnit(`${id}:r`) * 0.8);
      const point = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      graph.setNodeAttribute(id, "x", point.x);
      graph.setNodeAttribute(id, "y", point.y);
      targets[id] = point;
    }
    const from = animateFrom[id];
    if (from) {
      graph.setNodeAttribute(id, "x", from.x);
      graph.setNodeAttribute(id, "y", from.y);
    }
    const degree = degreeOf.get(id) ?? 1;
    const size = graph.getNodeAttribute(id, "kind") === "work" ? 4 : 2.5 + 3 * Math.sqrt(degree / maxDegree);
    graph.setNodeAttribute(id, "size", size);
  });
  for (const edge of data.edges) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
    const key = graph.hasEdge(edge.id) ? `${edge.id}:${edge.source}:${edge.target}` : edge.id;
    if (!graph.hasEdge(key)) graph.addEdgeWithKey(key, edge.source, edge.target, { size: 1, color: EDGE, type: "line" });
  }

  let hovered: string | null = null;
  let selected: string | null = options.selected ?? null;
  let sidebarOpen = options.sidebarOpen ?? false;
  let overviewRatio = 1;
  let componentCache: { id: string; nodes: Set<string> } | null = null;
  const hopOf = (id: string) => focusWalk?.hops.get(id) ?? (selected === id ? 0 : 99);
  const selectedComponent = () => {
    if (!selected || !graph.hasNode(selected)) return null;
    if (componentCache?.id === selected) return componentCache.nodes;
    const nodes = new Set(graph.nodes());
    componentCache = { id: selected, nodes };
    return nodes;
  };
  const inComponent = (id: string) => {
    const component = selectedComponent();
    return !component || component.has(id);
  };
  const edgeInFocus = (source: string, target: string) => {
    if (!selected) return true;
    return inComponent(source) && inComponent(target);
  };
  const edgeTone = (source: string, target: string) => {
    if (!selected) return EDGE;
    const hop = Math.max(hopOf(source), hopOf(target));
    if (hop <= 1) return EDGE;
    if (hop === 2) return EDGE_BRIDGE;
    return EDGE_DEEP;
  };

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
    minCameraRatio: 0.02,
    maxCameraRatio: 8,
    labelFont: "Geist Mono, ui-monospace, monospace",
    defaultDrawNodeHover: () => {},
    defaultNodeType: "square",
    nodeProgramClasses: {
      square: NodeSquareProgram,
      circle: NodeCircleProgram,
    },
    nodeReducer: (id, attr) => {
      const outside = Boolean(selected && !inComponent(id));
      const hop = hopOf(id);
      const deep = Boolean(selected && hop >= 2);
      const showNode = huge || deep;
      return {
        ...attr,
        hidden: outside || attr.kind === "work" || !showNode,
        type: attr.kind === "work" ? "circle" : "square",
        size: deep ? (hop === 2 ? 3.6 : 2.8) : attr.size,
        color: deep ? fade(attr.color, hop === 2 ? 0.22 : 0.4) : attr.color,
        label: null,
        forceLabel: false,
      };
    },
    edgeReducer: (edge, attr) => {
      const source = graph.source(edge);
      const target = graph.target(edge);
      const outside = Boolean(selected && !edgeInFocus(source, target));
      return {
        ...attr,
        hidden: outside || !huge || Boolean(selected),
        type: "line",
        size: huge ? 0.85 : 1.15,
        color: huge ? EDGE_SOFT : EDGE,
      };
    },
  });

  const overlay = renderer.createCanvas("markers", { beforeLayer: "mouse" });
  const context = overlay.getContext("2d");
  const boxes: Box[] = [];
  let labelScale = 1;
  const cardBox = () => metrics(labelScale);
  const cardWidth = (label: string) => (context ? boxWidth(context, label, labelScale) : 0);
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
      left: sidebarOpen ? 366 : 28,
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
    const safeW = Math.max(120, safe.right - safe.left - (huge ? 72 : 180));
    const safeH = Math.max(120, safe.bottom - safe.top - (huge ? 72 : 180));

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
        const halfW = (huge || attr.kind === "work" ? Math.max(WORK_RADIUS, attr.size) : cardWidth(attr.label) / 2) / ratio;
      const halfH = (huge || attr.kind === "work" ? Math.max(WORK_RADIUS, attr.size) : cardBox().boxH / 2) / ratio;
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
        const halfWidth = attr.kind === "work" ? WORK_RADIUS : huge ? Math.max(attr.size, 4) : cardWidth(attr.label) / 2;
        const halfHeight = attr.kind === "work" ? WORK_RADIUS : huge ? Math.max(attr.size, 4) : cardBox().boxH / 2;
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
    overviewRatio = camera.ratio;
  };

  const frameIds = (ids: string[], animatePan = true) => {
    renderer.resize();
    const { width, height } = renderer.getDimensions();
    if (width < 2 || height < 2 || ids.length === 0) return;
    const safe = safeArea(width, height);
    const focusId = selected && ids.includes(selected) ? selected : ids[0];
    renderer.setCustomBBox(null);
    camera.setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
    renderer.refresh();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const id of ids) {
      if (!graph.hasNode(id)) continue;
      const attr = graph.getNodeAttributes(id);
      const deep = Boolean(selected && hopOf(id) >= 2);
      const halfW = attr.kind === "work" ? WORK_RADIUS : deep ? Math.max(attr.size, 4) : cardWidth(attr.label) / 2;
      const halfH = attr.kind === "work" ? WORK_RADIUS : deep ? Math.max(attr.size, 4) : cardBox().boxH / 2;
      minX = Math.min(minX, attr.x - halfW);
      maxX = Math.max(maxX, attr.x + halfW);
      minY = Math.min(minY, attr.y - halfH);
      maxY = Math.max(maxY, attr.y + halfH);
    }
    if (!Number.isFinite(minX) || !graph.hasNode(focusId)) return;
    const hasOuterRing = Boolean(selected && graph.nodes().some((id) => hopOf(id) >= 2));
    if (selected && hasOuterRing) {
      const margin = 36;
      minX -= margin;
      maxX += margin;
      minY -= margin;
      maxY += margin;
    }
    const pad = selected ? (hasOuterRing ? 1.16 : 1.1) : 1.35;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const halfW = Math.max((maxX - minX) / 2, 0.4) * pad;
    const halfH = Math.max((maxY - minY) / 2, 0.4) * pad;
    renderer.setCustomBBox({
      x: [cx - halfW, cx + halfW],
      y: [cy - halfH, cy + halfH],
    });
    camera.setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
    renderer.refresh();
    const neighborhoodBounds = () => {
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      for (const id of ids) {
        if (!graph.hasNode(id)) continue;
        const attr = graph.getNodeAttributes(id);
        const point = renderer.graphToViewport({ x: attr.x, y: attr.y });
        const deep = Boolean(selected && hopOf(id) >= 2);
        const halfW = attr.kind === "work" ? WORK_RADIUS : deep ? Math.max(attr.size, 4) : cardWidth(attr.label) / 2;
        const halfH = attr.kind === "work" ? WORK_RADIUS : deep ? Math.max(attr.size, 4) : cardBox().boxH / 2;
        left = Math.min(left, point.x - halfW);
        right = Math.max(right, point.x + halfW);
        top = Math.min(top, point.y - halfH);
        bottom = Math.max(bottom, point.y + halfH);
      }
      return { left, right, top, bottom };
    };
    for (let pass = 0; pass < 8; pass++) {
      const bounds = neighborhoodBounds();
      if (bounds.left >= safe.left && bounds.right <= safe.right && bounds.top >= safe.top && bounds.bottom <= safe.bottom) break;
      camera.setState({ ratio: camera.ratio * 1.08 });
      renderer.refresh();
    }
    const panBy = (dx: number, dy: number, animate: boolean) => {
      const from = renderer.viewportToFramedGraph({ x: width / 2, y: height / 2 });
      const to = renderer.viewportToFramedGraph({ x: width / 2 - dx, y: height / 2 - dy });
      const next = { x: camera.x + (to.x - from.x), y: camera.y + (to.y - from.y), ratio: camera.ratio };
      if (animate) camera.animate(next, { duration: 420 });
      else camera.setState(next);
    };
    const fitted = neighborhoodBounds();
    panBy(
      (safe.left + safe.right) / 2 - (fitted.left + fitted.right) / 2,
      (safe.top + safe.bottom) / 2 - (fitted.top + fitted.bottom) / 2,
      animatePan,
    );
    if (selected && graph.hasNode(selected)) {
      renderer.refresh();
      const attr = graph.getNodeAttributes(selected);
      const point = renderer.graphToViewport({ x: attr.x, y: attr.y });
      let dx = (safe.left + safe.right) / 2 - point.x;
      let dy = (safe.top + safe.bottom) / 2 - point.y;
      const bounds = neighborhoodBounds();
      if (bounds.left + dx < safe.left) dx = safe.left - bounds.left;
      if (bounds.right + dx > safe.right) dx = safe.right - bounds.right;
      if (bounds.top + dy < safe.top) dy = safe.top - bounds.top;
      if (bounds.bottom + dy > safe.bottom) dy = safe.bottom - bounds.bottom;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) panBy(dx, dy, false);
    }
  };

  const neighborhoodOf = (id: string) => {
    if (!graph.hasNode(id)) return [];
    if (!selected) return [id, ...graph.neighbors(id)];
    return graph.nodes().filter((nodeId) => hopOf(nodeId) <= 1);
  };

  const frameNeighborhoodOf = (id: string) => {
    const inner = neighborhoodOf(id);
    if (!selected) return inner;
    const hop2 = graph.nodes().filter((nodeId) => hopOf(nodeId) === 2);
    return hop2.length > 0 && hop2.length <= 16 ? [...inner, ...hop2] : inner;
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
      const halfWidth = attr.kind === "work" ? WORK_RADIUS : huge ? Math.max(attr.size, 4) : cardWidth(attr.label) / 2;
      const halfHeight = attr.kind === "work" ? WORK_RADIUS : huge ? Math.max(attr.size, 4) : cardBox().boxH / 2;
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
      const halfWidth = attr.kind === "work" ? WORK_RADIUS : huge ? Math.max(attr.size, 4) : cardWidth(attr.label) / 2;
      const halfHeight = attr.kind === "work" ? WORK_RADIUS : huge ? Math.max(attr.size, 4) : cardBox().boxH / 2;
      left = Math.min(left, center.x - halfWidth);
      right = Math.max(right, center.x + halfWidth);
      top = Math.min(top, center.y - halfHeight);
      bottom = Math.max(bottom, center.y + halfHeight);
    });
    if (!Number.isFinite(left)) return false;
    return left < safe.left - 1 || right > safe.right + 1 || top < safe.top - 1 || bottom > safe.bottom + 1;
  };

  const radialMain = () => {
    if (huge) return;
    const parent = new Map<string, string>();
    const find = (id: string): string => {
      const next = parent.get(id) ?? id;
      if (next === id) return id;
      const root = find(next);
      parent.set(id, root);
      return root;
    };
    for (const id of graph.nodes()) parent.set(id, id);
    graph.forEachEdge((_edge, _attr, source, target) => {
      const a = find(source);
      const b = find(target);
      if (a !== b) parent.set(a, b);
    });
    const groups = new Map<string, string[]>();
    for (const id of graph.nodes()) {
      if (graph.getNodeAttribute(id, "kind") === "work") continue;
      const root = find(id);
      const list = groups.get(root) ?? [];
      list.push(id);
      groups.set(root, list);
    }
    const main = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    if (main.length < 3) return;
    const hub = [...main].sort((a, b) => (degreeOf.get(b) ?? 0) - (degreeOf.get(a) ?? 0) || a.localeCompare(b))[0];
    const others = main.filter((id) => id !== hub).sort((a, b) => a.localeCompare(b));
    graph.setNodeAttribute(hub, "x", 0);
    graph.setNodeAttribute(hub, "y", 0);
    const radius = Math.max(2.2, others.length * 0.28);
    others.forEach((id, index) => {
      const angle = (Math.PI * 2 * index) / others.length - Math.PI / 2;
      graph.setNodeAttribute(id, "x", Math.cos(angle) * radius);
      graph.setNodeAttribute(id, "y", Math.sin(angle) * radius);
    });
  };

  const packComponents = () => {
    const edges: { source: string; target: string }[] = [];
    graph.forEachEdge((_edge, _attr, source, target) => {
      edges.push({ source, target });
    });
    const makers = graph.nodes().filter((id) => graph.getNodeAttribute(id, "kind") !== "work");
    const groups = connectedGroups(makers, edges);
    if (communityOf.size === 0 && groups[0]) {
      const main = groups[0];
      const mainSet = new Set(main);
      communityOf = coarsenCommunities(
        main,
        edges.filter((edge) => mainSet.has(edge.source) && mainSet.has(edge.target)),
        louvainCommunities(main, edges),
      );
    }
    const positions: Record<string, { x: number; y: number }> = {};
    graph.forEachNode((id, attr) => {
      positions[id] = { x: attr.x, y: attr.y };
    });
    const spaced = spaceCommunities(communityOf, positions, 46);
    const packed = packSatelliteComponents(groups, spaced, 34);
    for (const [id, point] of Object.entries(packed)) {
      if (!graph.hasNode(id)) continue;
      graph.setNodeAttribute(id, "x", point.x);
      graph.setNodeAttribute(id, "y", point.y);
    }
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

  const applyFocusLayout = () => {
    if (!focused || !options.selected || !focusWalk) return;
    const cards = graph
      .nodes()
      .filter((id) => graph.getNodeAttribute(id, "kind") !== "work")
      .map((id) => ({
        id,
        width: Math.max(72, cardWidth(graph.getNodeAttribute(id, "label")) || 72),
        height: cardBox().boxH,
      }));
    const laid = layoutFocusComponent(options.selected, focusWalk.hops, focusWalk.parents, cards);
    for (const [id, point] of Object.entries(laid)) {
      if (!graph.hasNode(id)) continue;
      graph.setNodeAttribute(id, "x", point.x);
      graph.setNodeAttribute(id, "y", point.y);
      targets[id] = { x: point.x, y: point.y };
    }
  };

  const focusCardsOverlapPixels = () => {
    const items = makerCards().filter((item) => hopOf(item.id) <= 1);
    const gap = 12;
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

  const separateFocusCards = () => {
    if (!selected) return;
    const gap = 12;
    for (let pass = 0; pass < 18; pass++) {
      const ratio = Math.max(renderer.getGraphToViewportRatio(), 0.0001);
      let moved = false;
      const items = makerCards().filter((item) => hopOf(item.id) <= 1);
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          if (!a || !b) continue;
          const overlapX = (a.width + b.width) / 2 + gap - Math.abs(b.center.x - a.center.x);
          const overlapY = (a.height + b.height) / 2 + gap - Math.abs(b.center.y - a.center.y);
          if (overlapX <= 0 || overlapY <= 0) continue;
          const attrA = graph.getNodeAttributes(a.id);
          const attrB = graph.getNodeAttributes(b.id);
          const dx = attrB.x - attrA.x || 0.01;
          const dy = attrB.y - attrA.y || 0.01;
          const dist = Math.hypot(dx, dy) || 0.01;
          const push = Math.min(10, Math.max(overlapX, overlapY) / 2 + 1) / ratio;
          const ux = dx / dist;
          const uy = dy / dist;
          if (a.id !== selected) {
            const point = { x: attrA.x - ux * push, y: attrA.y - uy * push };
            graph.setNodeAttribute(a.id, "x", point.x);
            graph.setNodeAttribute(a.id, "y", point.y);
            targets[a.id] = point;
          }
          if (b.id !== selected) {
            const point = { x: attrB.x + ux * push, y: attrB.y + uy * push };
            graph.setNodeAttribute(b.id, "x", point.x);
            graph.setNodeAttribute(b.id, "y", point.y);
            targets[b.id] = point;
          }
          moved = true;
        }
      }
      renderer.refresh();
      if (!moved) break;
    }
  };

  const clearSelectedCard = () => {
    if (!selected) return;
    const gap = 18;
    for (let pass = 0; pass < 16; pass++) {
      const items = makerCards().filter((item) => hopOf(item.id) <= 1);
      const hub = items.find((item) => item.id === selected);
      if (!hub) return;
      const ratio = Math.max(renderer.getGraphToViewportRatio(), 0.0001);
      let moved = false;
      for (const item of items) {
        if (item.id === selected) continue;
        const overlapX = (hub.width + item.width) / 2 + gap - Math.abs(item.center.x - hub.center.x);
        const overlapY = (hub.height + item.height) / 2 + gap - Math.abs(item.center.y - hub.center.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        const attr = graph.getNodeAttributes(item.id);
        const dist = Math.hypot(attr.x, attr.y) || 0.01;
        const push = Math.max(overlapX, overlapY) / ratio;
        const point = { x: attr.x + (attr.x / dist) * push, y: attr.y + (attr.y / dist) * push };
        graph.setNodeAttribute(item.id, "x", point.x);
        graph.setNodeAttribute(item.id, "y", point.y);
        targets[item.id] = point;
        moved = true;
      }
      renderer.refresh();
      if (!moved) break;
    }
  };

  const settleFocusCards = () => {
    if (!selected) return;
    frameIds(frameNeighborhoodOf(selected), false);
    separateFocusCards();
    clearSelectedCard();
    separateFocusCards();
    frameIds(frameNeighborhoodOf(selected), false);
    separateFocusCards();
    clearSelectedCard();
    separateFocusCards();
    container.dataset.scale = labelScale.toFixed(2);
    container.dataset.overlap = focusCardsOverlapPixels() ? "1" : "0";
  };

  const settleView = () => {
    const run = () => {
      if (stopped || drag.id) return;
      if (selected) {
        labelScale = 1;
        applyFocusLayout();
        placeWorks();
        frameIds(frameNeighborhoodOf(selected), false);
        for (let pass = 0; pass < 16 && focusCardsOverlapPixels() && labelScale > 0.52; pass++) {
          labelScale = Math.max(0.52, labelScale * 0.92);
          applyFocusLayout();
          frameIds(frameNeighborhoodOf(selected), false);
        }
        settleFocusCards();
        return;
      }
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
      if (huge) {
        panToSafe();
        placeWorks();
        panToSafe();
        return;
      }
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
        else labelScale = Math.max(0.62, labelScale * 0.94);
        fit();
      }
      for (let pass = 0; pass < 14 && cardsOverlap() && labelScale > 0.62; pass++) {
        labelScale = Math.max(0.62, labelScale * 0.94);
        fit();
      }
      panToSafe();
      placeWorks();
      for (let pass = 0; pass < 8 && cardsOverflow(); pass++) {
        camera.setState({ ratio: camera.ratio * 1.05 });
        renderer.refresh();
        panToSafe();
      }
      for (let pass = 0; pass < 10 && cardsOverlap() && labelScale > 0.62; pass++) {
        labelScale = Math.max(0.62, labelScale * 0.94);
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

    if (!huge || selected) {
      graph.forEachEdge((_edge, _attr, source, target) => {
        if (selected && !edgeInFocus(source, target)) return;
        const hop = selected ? Math.max(hopOf(source), hopOf(target)) : 1;
        context.lineWidth = selected && hop <= 1 ? 1.35 : selected ? 1 : 1.15;
        context.strokeStyle = edgeTone(source, target);
        const from = graph.getNodeAttributes(source);
        const to = graph.getNodeAttributes(target);
        const a = renderer.graphToViewport({ x: from.x, y: from.y });
        const b = renderer.graphToViewport({ x: to.x, y: to.y });
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
      });
    }
    const zoomedIn = camera.ratio < overviewRatio * 0.62;
    const labeled = new Set<string>();
    if (selected) {
      for (const id of graph.nodes()) {
        if (hopOf(id) <= 1 && graph.getNodeAttribute(id, "kind") !== "work") labeled.add(id);
      }
      if (hovered && inComponent(hovered) && graph.getNodeAttribute(hovered, "kind") !== "work") labeled.add(hovered);
    }
    const makers = graph
      .nodes()
      .filter((id) => graph.getNodeAttribute(id, "kind") !== "work" && inComponent(id))
      .sort((a, b) => (degreeOf.get(b) ?? 0) - (degreeOf.get(a) ?? 0) || a.localeCompare(b));
    const placed: Box[] = [];
    const overlaps = (box: Box) =>
      placed.some(
        (other) =>
          box.left < other.left + other.width + 28 &&
          box.left + box.width + 28 > other.left &&
          box.top < other.top + other.height + 22 &&
          box.top + box.height + 22 > other.top,
      );
    if (!selected) {
      for (const id of makers) {
        if (!huge || zoomedIn || labeled.has(id)) {
          const attr = graph.getNodeAttributes(id);
          const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
          const widthPx = cardWidth(attr.label);
          const box = {
            id,
            left: center.x - widthPx / 2,
            top: center.y - cardBox().boxH / 2,
            width: widthPx,
            height: cardBox().boxH,
          };
          if (huge && !labeled.has(id) && overlaps(box)) continue;
          labeled.add(id);
          placed.push(box);
        }
      }
      if (huge && !zoomedIn) {
        const byCommunity = new Map<string, string[]>();
        for (const id of makers) {
          const key = communityOf.get(id) ?? id;
          const list = byCommunity.get(key) ?? [];
          list.push(id);
          byCommunity.set(key, list);
        }
        const hubs = [...byCommunity.values()]
          .map((ids) => [...ids].sort((a, b) => (degreeOf.get(b) ?? 0) - (degreeOf.get(a) ?? 0) || a.localeCompare(b))[0])
          .filter((id): id is string => Boolean(id))
          .sort((a, b) => (degreeOf.get(b) ?? 0) - (degreeOf.get(a) ?? 0) || a.localeCompare(b));
        for (const id of hubs) {
          if (labeled.has(id)) continue;
          const attr = graph.getNodeAttributes(id);
          const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
          const widthPx = cardWidth(attr.label);
          const box = {
            id,
            left: center.x - widthPx / 2,
            top: center.y - cardBox().boxH / 2,
            width: widthPx,
            height: cardBox().boxH,
          };
          if (overlaps(box)) continue;
          labeled.add(id);
          placed.push(box);
          if (labeled.size >= 14) break;
        }
      }
    }

    const ids = graph.nodes().filter((id) => inComponent(id));
    const cardBoxes: Box[] = [];
    for (const id of ids) {
      const attr = graph.getNodeAttributes(id);
      if (attr.kind === "work" || !labeled.has(id)) continue;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const widthPx = cardWidth(attr.label);
      cardBoxes.push({
        id,
        left: center.x - widthPx / 2,
        top: center.y - cardBox().boxH / 2,
        width: widthPx,
        height: cardBox().boxH,
      });
    }
    const drawOrder = [...cardBoxes].sort((a, b) => Number(a.id === selected) - Number(b.id === selected));
    for (const box of drawOrder) {
      const attr = graph.getNodeAttributes(box.id);
      const isSelected = box.id === selected;
      drawLabel(
        context,
        { x: box.left + box.width / 2, y: box.top + box.height / 2 },
        box.width,
        attr.label,
        attr.category,
        isSelected,
        box.id === hovered && !isSelected,
        labelScale,
      );
      boxes.push(box);
    }

    for (const id of ids) {
      const attr = graph.getNodeAttributes(id);
      if (attr.kind !== "work") continue;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      context.fillStyle = categoryColor(attr.category);
      context.beginPath();
      context.arc(center.x, center.y, WORK_RADIUS, 0, Math.PI * 2);
      context.fill();
    }

    if (hovered && graph.hasNode(hovered) && inComponent(hovered) && !drag.id) {
      const attr = graph.getNodeAttributes(hovered);
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      if (attr.kind === "work") {
        const node = data.nodes.find((item) => item.id === hovered);
        const text = attr.subtitle || (node?.year ? `${attr.label} · ${node.year}` : attr.label);
        drawTooltip(context, center, WORK_RADIUS * 2, text);
      } else {
        drawTooltip(context, center, labeled.has(hovered) ? cardBox().boxH : Math.max(16, attr.size * 2), attr.subtitle || categoryLabel(attr.category, attr.kind));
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
    let best = Infinity;
    graph.forEachNode((id, attr) => {
      if (!inComponent(id)) return;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const radius = attr.kind === "work" ? WORK_RADIUS + 4 : selected && hopOf(id) >= 2 ? Math.max(7, attr.size + 4) : Math.max(8, attr.size + 3);
      const distance = Math.hypot(x - center.x, y - center.y);
      if (distance <= radius && distance < best) {
        best = distance;
        found = id;
      }
    });
    return found;
  };

  const layout = new FA2Layout(graph, {
    settings: {
      gravity: huge ? 0.01 : 0.8,
      scalingRatio: huge ? 24 : 28,
      slowDown: huge ? 8 : 6,
      barnesHutOptimize: huge,
      strongGravityMode: false,
      linLogMode: huge,
      outboundAttractionDistribution: huge,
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
    if (!inComponent(node)) return;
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
      componentCache = null;
      renderer.refresh();
      options.onSelect?.(id);
      return;
    }
    if (backgroundPress && Math.hypot(event.x - backgroundPress.x, event.y - backgroundPress.y) < 4) {
      selected = null;
      hovered = null;
      componentCache = null;
      renderer.refresh();
      options.onClear?.();
    }
    backgroundPress = null;
  });

  const fresh = !options.positions;
  const animate = Boolean(options.animateFrom && Object.keys(animateFrom).length > 0);
  let animating = animate;
  let settled = false;
  const finishSettle = () => {
    settled = true;
    settleView();
    if (selected) later(60, () => settleFocusCards());
    options.onSettled?.();
  };
  if (animate) {
    const started = performance.now();
    const duration = 350;
    const tick = (now: number) => {
      if (stopped || drag.id) return;
      const t = Math.min(1, (now - started) / duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      graph.forEachNode((id) => {
        const from = animateFrom[id] ?? targets[id];
        const to = targets[id];
        if (!from || !to) return;
        graph.setNodeAttribute(id, "x", from.x + (to.x - from.x) * ease);
        graph.setNodeAttribute(id, "y", from.y + (to.y - from.y) * ease);
      });
      renderer.refresh();
      if (t < 1) {
        window.requestAnimationFrame(tick);
        return;
      }
      animating = false;
      graph.forEachNode((id) => {
        const to = targets[id];
        if (!to) return;
        graph.setNodeAttribute(id, "x", to.x);
        graph.setNodeAttribute(id, "y", to.y);
      });
      finishSettle();
    };
    window.requestAnimationFrame(tick);
  } else if (fresh && !focused) {
    layout.start();
    later(huge ? 1400 : RUN_MS, () => {
      if (drag.id) return;
      layout.stop();
      later(80, () => {
        radialMain();
        packComponents();
        finishSettle();
      });
    });
  } else {
    later(0, () => {
      if (drag.id) return;
      finishSettle();
    });
  }

  const refit = () => {
    if (drag.id || layout.isRunning() || animating) return;
    if (selected) settleFocusCards();
    else settleView();
  };
  document.fonts.ready.then(refit).catch(() => {});
  document.fonts.addEventListener("loadingdone", refit);
  window.addEventListener("resize", refit);

  return {
    zoomIn: () => camera.animatedZoom({ duration: 200 }),
    zoomOut: () => camera.animatedUnzoom({ duration: 200 }),
    fit: () => {
      selected = null;
      hovered = null;
      componentCache = null;
      renderer.refresh();
      settleView();
      options.onClear?.();
    },
    select: (id: string) => {
      if (!graph.hasNode(id)) return;
      selected = id;
      componentCache = null;
      renderer.refresh();
      frameIds(frameNeighborhoodOf(id));
    },
    clear: () => {
      selected = null;
      hovered = null;
      componentCache = null;
      renderer.refresh();
      settleView();
    },
    positions: () => {
      const next: Record<string, { x: number; y: number }> = {};
      graph.forEachNode((id, attr) => {
        next[id] = { x: attr.x, y: attr.y };
      });
      return next;
    },
    setSidebarOpen: (open: boolean) => {
      sidebarOpen = open;
      if (!settled || animating) return;
      if (selected) settleFocusCards();
      else settleView();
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
