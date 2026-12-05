import Graph from "graphology";
import FA2Layout from "graphology-layout-forceatlas2/worker";
import Sigma from "sigma";
import { categoryColor } from "../graph/categories";
import type { GraphResponse, NodeKind } from "../graph/types";

const BACKGROUND = "#F4F3EE";
const EDGE = "#A3A39B";
const FONT_FAMILY = "'IBM Plex Mono', ui-monospace, monospace";
const BASE_FONT = 12;
const BASE_BOX_H = 26;
const BASE_SWATCH = 7;
const BASE_PAD_L = 6;
const BASE_GAP = 6;
const BASE_PAD_R = 8;

type NodeAttributes = {
  x: number;
  y: number;
  size: number;
  label: string;
  color: string;
  kind: NodeKind;
  category: string;
};

type EdgeAttributes = {
  size: number;
  color: string;
  type: string;
};

type Box = { id: string; left: number; top: number; width: number; height: number };

const drag = { id: null as string | null, x: 0, y: 0 };

function metrics(scale: number) {
  const fontSize = Math.max(9, BASE_FONT * scale);
  const ratio = fontSize / BASE_FONT;
  return {
    font: `${fontSize}px ${FONT_FAMILY}`,
    boxH: BASE_BOX_H * ratio,
    swatch: BASE_SWATCH * ratio,
    padL: BASE_PAD_L * ratio,
    gap: BASE_GAP * ratio,
    padR: BASE_PAD_R * ratio,
    arrow: 6 * ratio,
  };
}

function boxWidth(context: CanvasRenderingContext2D, label: string, scale: number): number {
  const box = metrics(scale);
  context.font = box.font;
  return Math.ceil(box.padL + box.swatch + box.gap + context.measureText(label).width + box.padR);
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

function drawArrow(
  context: CanvasRenderingContext2D,
  tip: { x: number; y: number },
  from: { x: number; y: number },
  length: number,
): void {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const spread = 0.42;
  context.fillStyle = EDGE;
  context.beginPath();
  context.moveTo(tip.x, tip.y);
  context.lineTo(
    tip.x - length * Math.cos(angle - spread),
    tip.y - length * Math.sin(angle - spread),
  );
  context.lineTo(
    tip.x - length * Math.cos(angle + spread),
    tip.y - length * Math.sin(angle + spread),
  );
  context.closePath();
  context.fill();
}

function drawLabel(
  context: CanvasRenderingContext2D,
  center: { x: number; y: number },
  width: number,
  label: string,
  color: string,
  kind: NodeKind,
  scale: number,
): void {
  const box = metrics(scale);
  const left = center.x - width / 2;
  const top = center.y - box.boxH / 2;
  context.fillStyle = "#ffffff";
  context.fillRect(left, top, width, box.boxH);
  context.strokeStyle = "#000000";
  context.lineWidth = 1;
  context.strokeRect(left + 0.5, top + 0.5, width - 1, box.boxH - 1);
  if (kind === "org") {
    context.strokeRect(left + 3.5, top + 3.5, width - 7, box.boxH - 7);
  }
  context.fillStyle = color;
  context.fillRect(left + box.padL, center.y - box.swatch / 2, box.swatch, box.swatch);
  context.font = box.font;
  context.fillStyle = "#1a1a1a";
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(label, left + box.padL + box.swatch + box.gap, center.y);
}

export function mountGraph(container: HTMLElement, data: GraphResponse): () => void {
  const graph = new Graph<NodeAttributes, EdgeAttributes>({ type: "directed", multi: true });
  for (const node of data.nodes) {
    graph.addNode(node.id, {
      x: 0,
      y: 0,
      size: 1,
      label: node.label,
      color: categoryColor(node.category),
      kind: node.kind,
      category: node.category,
    });
  }
  const others = graph.nodes().filter((id) => id !== data.focus);
  graph.setNodeAttribute(data.focus, "x", 0);
  graph.setNodeAttribute(data.focus, "y", 0);
  others.forEach((id, index) => {
    const angle = (2 * Math.PI * index) / Math.max(others.length, 1) - Math.PI / 2;
    graph.setNodeAttribute(id, "x", Math.cos(angle));
    graph.setNodeAttribute(id, "y", Math.sin(angle));
  });
  for (const edge of data.edges) {
    graph.addEdgeWithKey(edge.id, edge.source, edge.target, {
      size: 1,
      color: EDGE,
      type: "arrow",
    });
  }

  const renderer = new Sigma(graph, container, {
    allowInvalidContainer: true,
    autoRescale: true,
    autoCenter: true,
    renderLabels: false,
    enableEdgeEvents: false,
    enableCameraRotation: false,
    defaultEdgeType: "arrow",
    defaultEdgeColor: EDGE,
    minEdgeThickness: 1,
    stagePadding: 24,
    labelFont: "IBM Plex Mono, ui-monospace, monospace",
    defaultDrawNodeHover: () => {},
    nodeReducer: (_id, attr) => {
      if (attr.kind === "work") {
        return { ...attr, type: "circle", size: 6, color: attr.color, label: null, forceLabel: false };
      }
      return { ...attr, type: "circle", size: 1, color: BACKGROUND, label: null, forceLabel: false };
    },
  });

  const overlay = renderer.createCanvas("markers", { beforeLayer: "mouse" });
  const context = overlay.getContext("2d");
  const boxes: Box[] = [];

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

    const scale = 1;
    const box = metrics(scale);
    frameSmallGraph();

    graph.forEachEdge((_edge, _attr, source, target) => {
      const sourceAttr = graph.getNodeAttributes(source);
      const targetAttr = graph.getNodeAttributes(target);
      if (targetAttr.kind === "work") return;
      const sourcePoint = renderer.graphToViewport({ x: sourceAttr.x, y: sourceAttr.y });
      const targetPoint = renderer.graphToViewport({ x: targetAttr.x, y: targetAttr.y });
      const widthPx = boxWidth(context, targetAttr.label, scale);
      const tip = borderPoint(targetPoint, sourcePoint, widthPx, box.boxH);
      if (tip) {
        const dx = tip.x - targetPoint.x;
        const dy = tip.y - targetPoint.y;
        const length = Math.hypot(dx, dy) || 1;
        drawArrow(
          context,
          { x: tip.x + (dx / length) * 3, y: tip.y + (dy / length) * 3 },
          sourcePoint,
          box.arrow,
        );
      }
    });

    const ids = graph.nodes().filter((id) => id !== data.focus);
    if (graph.hasNode(data.focus)) ids.push(data.focus);
    for (const id of ids) {
      const attr = graph.getNodeAttributes(id);
      if (attr.kind === "work") continue;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const widthPx = boxWidth(context, attr.label, scale);
      drawLabel(context, center, widthPx, attr.label, attr.color, attr.kind, scale);
      boxes.push({
        id,
        left: center.x - widthPx / 2,
        top: center.y - box.boxH / 2,
        width: widthPx,
        height: box.boxH,
      });
    }
  };

  let frameToken = "";
  const frameSmallGraph = () => {
    if (graph.order > 4) {
      if (frameToken !== "") {
        renderer.setCustomBBox(null);
        frameToken = "";
      }
      return;
    }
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
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const span = Math.max(maxX - minX, maxY - minY, 0.001);
    const half = (span * 3.4) / 2;
    const token = `${cx.toFixed(2)}:${cy.toFixed(2)}:${half.toFixed(2)}`;
    if (token === frameToken) return;
    frameToken = token;
    renderer.setCustomBBox({ x: [cx - half, cx + half], y: [cy - half, cy + half] });
  };

  renderer.on("afterRender", draw);

  const hit = (x: number, y: number): string | null => {
    for (let i = boxes.length - 1; i >= 0; i--) {
      const box = boxes[i];
      if (x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height) {
        return box.id;
      }
    }
    let found: string | null = null;
    graph.forEachNode((id, attr) => {
      if (attr.kind !== "work") return;
      const center = renderer.graphToViewport({ x: attr.x, y: attr.y });
      const radius = renderer.getNodeDisplayData(id)?.size ?? 5;
      if (Math.hypot(x - center.x, y - center.y) <= radius + 4) found = id;
    });
    return found;
  };

  const mouse = renderer.getMouseCaptor();
  const mouseCanvas = renderer.getCanvases().mouse;

  mouse.on("mousedown", (event) => {
    const original = event.original;
    if ("button" in original && original.button !== 0) return;
    const id = hit(event.x, event.y);
    if (!id) return;
    event.preventSigmaDefault();
    event.original.preventDefault();
    const position = renderer.viewportToGraph({ x: event.x, y: event.y });
    drag.id = id;
    drag.x = position.x;
    drag.y = position.y;
    container.classList.add("is-dragging");
  });

  if (mouseCanvas) mouseCanvas.style.cursor = "grab";

  mouse.on("mousemovebody", (event) => {
    if (!drag.id) return;
    event.preventSigmaDefault();
    event.original.preventDefault();
    const position = renderer.viewportToGraph({ x: event.x, y: event.y });
    drag.x = position.x;
    drag.y = position.y;
    graph.setNodeAttribute(drag.id, "x", position.x);
    graph.setNodeAttribute(drag.id, "y", position.y);
    if (mouseCanvas) mouseCanvas.style.cursor = "grabbing";
  });

  const endDrag = () => {
    drag.id = null;
    container.classList.remove("is-dragging");
    if (mouseCanvas) mouseCanvas.style.cursor = "grab";
  };
  mouse.on("mouseup", endDrag);

  const layout = new FA2Layout(graph, {
    settings: {
      gravity: 0.4,
      scalingRatio: 12,
      slowDown: 8,
      barnesHutOptimize: false,
      strongGravityMode: false,
      linLogMode: false,
      outboundAttractionDistribution: false,
      adjustSizes: false,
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
  layout.start();

  const refresh = () => renderer.refresh();
  document.fonts.ready.then(refresh).catch(() => {});
  document.fonts.addEventListener("loadingdone", refresh);

  return () => {
    document.fonts.removeEventListener("loadingdone", refresh);
    layout.kill();
    renderer.kill();
  };
}
