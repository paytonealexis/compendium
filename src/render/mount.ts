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
const BASE_FONT = 12;
const BASE_BOX_H = 28;
const BASE_PAD_X = 10;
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
  return Math.ceil(box.padX * 2 + context.measureText(label).width);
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
): void {
  const box = metrics(1);
  const left = center.x - width / 2;
  const top = center.y - box.boxH / 2;
  const primary = categoryColor(category);
  context.fillStyle = selected ? primary : hovered ? categoryHover(category) : CARD;
  context.fillRect(left, top, width, box.boxH);
  context.strokeStyle = primary;
  context.lineWidth = 1.5;
  context.strokeRect(left + 0.75, top + 0.75, width - 1.5, box.boxH - 1.5);
  context.font = box.font;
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
  context.font = `400 11px ${FONT_FAMILY}`;
  const width = Math.ceil(context.measureText(text).width + 16);
  const height = 22;
  const left = center.x - width / 2;
  const top = center.y - boxH / 2 - height - 8;
  context.fillStyle = INK;
  context.fillRect(left, top, width, height);
  context.beginPath();
  context.moveTo(center.x - 5, top + height);
  context.lineTo(center.x + 5, top + height);
  context.lineTo(center.x, top + height + 6);
  context.closePath();
  context.fill();
  context.fillStyle = CARD;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, center.x, top + height / 2);
}

export function mountGraph(container: HTMLElement, data: GraphResponse): GraphView {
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
      fixed: false,
    });
  }
  const others = graph.nodes().filter((id) => id !== data.focus);
  if (graph.hasNode(data.focus)) {
    graph.setNodeAttribute(data.focus, "x", 0);
    graph.setNodeAttribute(data.focus, "y", 0);
  }
  others.forEach((id, index) => {
    const angle = (2 * Math.PI * index) / Math.max(others.length, 1) - Math.PI / 2;
    graph.setNodeAttribute(id, "x", Math.cos(angle));
    graph.setNodeAttribute(id, "y", Math.sin(angle));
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
    nodeReducer: (_id, attr) => {
      if (attr.kind === "work") {
        return { ...attr, type: "circle", size: 6, color: attr.color, label: null, forceLabel: false };
      }
      return { ...attr, type: "circle", size: 1, color: BACKGROUND, label: null, forceLabel: false };
    },
    edgeReducer: (_id, attr) => ({ ...attr, hidden: true, type: "line", size: 0, color: EDGE }),
  });

  const overlay = renderer.createCanvas("markers", { beforeLayer: "mouse" });
  const context = overlay.getContext("2d");
  const boxes: Box[] = [];
  const box = metrics(1);
  let hovered: string | null = null;
  let selected: string | null = data.focus;
  let press: { id: string; x: number; y: number } | null = null;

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

  const labelPadding = (): number => {
    const scratch = document.createElement("canvas").getContext("2d");
    let inset = box.boxH / 2;
    if (!scratch) return Math.ceil(inset + 36);
    graph.forEachNode((_id, attr) => {
      if (attr.kind === "work") {
        inset = Math.max(inset, 10);
        return;
      }
      inset = Math.max(inset, boxWidth(scratch, attr.label, 1) / 2, box.boxH / 2);
    });
    return Math.ceil(inset + 36);
  };

  const fit = () => {
    renderer.setSetting("stagePadding", Math.max(labelPadding(), 96));
    if (graph.order <= 4) {
      const extent = extentOf();
      const span = Math.max(extent.x[1] - extent.x[0], extent.y[1] - extent.y[0], 0.001);
      const half = (span * 2.4) / 2;
      const cx = (extent.x[0] + extent.x[1]) / 2;
      const cy = (extent.y[0] + extent.y[1]) / 2;
      renderer.setCustomBBox({ x: [cx - half, cx + half], y: [cy - half, cy + half] });
    }
    renderer.getCamera().setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
    renderer.refresh();
  };

  const separate = () => {
    if (!context) return;
    for (let step = 0; step < 28; step++) {
      let moved = false;
      const items = graph.nodes().map((id) => {
        const attr = graph.getNodeAttributes(id);
        const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
        const width = attr.kind === "work" ? 18 : boxWidth(context, attr.label, 1);
        const height = attr.kind === "work" ? 18 : box.boxH;
        return { id, center, width, height };
      });
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          const dx = b.center.x - a.center.x;
          const dy = b.center.y - a.center.y;
          const overlapX = (a.width + b.width) / 2 + 8 - Math.abs(dx);
          const overlapY = (a.height + b.height) / 2 + 6 - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) continue;
          moved = true;
          const alongX = overlapX < overlapY;
          const shift = (alongX ? overlapX : overlapY) / 2;
          const dir = alongX ? (dx === 0 ? 1 : Math.sign(dx)) : dy === 0 ? 1 : Math.sign(dy);
          const aView = alongX
            ? { x: a.center.x - dir * shift, y: a.center.y }
            : { x: a.center.x, y: a.center.y - dir * shift };
          const bView = alongX
            ? { x: b.center.x + dir * shift, y: b.center.y }
            : { x: b.center.x, y: b.center.y + dir * shift };
          const aGraph = renderer.viewportToGraph(aView);
          const bGraph = renderer.viewportToGraph(bView);
          graph.setNodeAttribute(a.id, "x", aGraph.x);
          graph.setNodeAttribute(a.id, "y", aGraph.y);
          graph.setNodeAttribute(b.id, "x", bGraph.x);
          graph.setNodeAttribute(b.id, "y", bGraph.y);
          a.center = aView;
          b.center = bView;
        }
      }
      if (!moved) break;
    }
  };

  const settleView = () => {
    fit();
    separate();
    fit();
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
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    boxes.length = 0;

    const place = (id: string) => {
      const attr = graph.getNodeAttributes(id);
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const shape: Shape =
        attr.kind === "work"
          ? { circle: renderer.getNodeDisplayData(id)?.size ?? 6 }
          : { hw: boxWidth(context, attr.label, 1) / 2, hh: box.boxH / 2 };
      return { attr, center, shape };
    };

    context.strokeStyle = EDGE;
    context.lineWidth = 1;
    graph.forEachEdge((_edge, _attr, source, target) => {
      const from = place(source);
      const to = place(target);
      const start = boundary(from.center, to.center, from.shape);
      const end = boundary(to.center, from.center, to.shape);
      if (!start || !end) return;
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
    });

    const ids = graph.nodes().filter((id) => id !== data.focus);
    if (graph.hasNode(data.focus)) ids.push(data.focus);
    for (const id of ids) {
      const attr = graph.getNodeAttributes(id);
      if (attr.kind === "work") continue;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const widthPx = boxWidth(context, attr.label, 1);
      const isSelected = id === data.focus || id === selected;
      drawLabel(context, center, widthPx, attr.label, attr.category, isSelected, id === hovered);
      boxes.push({
        id,
        left: center.x - widthPx / 2,
        top: center.y - box.boxH / 2,
        width: widthPx,
        height: box.boxH,
      });
    }

    if (hovered && graph.hasNode(hovered) && !drag.id) {
      const attr = graph.getNodeAttributes(hovered);
      if (attr.kind !== "work") {
        const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
        drawTooltip(context, center, box.boxH, categoryLabel(attr.category, attr.kind));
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
      const radius = renderer.getNodeDisplayData(id)?.size ?? 6;
      if (Math.hypot(x - center.x, y - center.y) <= radius + 6) found = id;
    });
    return found;
  };

  const layout = new FA2Layout(graph, {
    settings: {
      gravity: 0.35,
      scalingRatio: 8,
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
    if (!id) return;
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

  mouse.on("mouseup", () => {
    if (drag.id) {
      endDrag();
      press = null;
      return;
    }
    if (press) {
      selected = press.id;
      press = null;
      renderer.refresh();
    }
  });

  layout.start();
  later(RUN_MS, () => {
    if (drag.id) return;
    layout.stop();
    settleView();
  });

  const refit = () => {
    if (drag.id || layout.isRunning()) return;
    settleView();
  };
  document.fonts.ready.then(refit).catch(() => {});
  document.fonts.addEventListener("loadingdone", refit);

  return {
    zoomIn: () => camera.animatedZoom({ duration: 200 }),
    zoomOut: () => camera.animatedUnzoom({ duration: 200 }),
    fit: settleView,
    destroy: () => {
      stopped = true;
      for (const id of timers) window.clearTimeout(id);
      document.fonts.removeEventListener("loadingdone", refit);
      layout.kill();
      renderer.kill();
    },
  };
}
