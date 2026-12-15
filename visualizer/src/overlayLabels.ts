import type { FocusNeighborhood } from './focusState';
import {
  LabelCollisionGrid,
  TextWidthCache,
  type CanvasTextMeasureContext,
  type FormattedLabel,
} from './labelEngine';
import type {
  VisualizerLink,
  VisualizerNode,
  VisualizerThemeTokens,
} from './types';

export interface ProjectedPoint {
  x: number;
  y: number;
  depth?: number;
}

export interface ProjectedEdge {
  midX: number;
  midY: number;
  screenLength: number;
}

export interface Camera3DLike {
  projectionMatrix?: { elements: ArrayLike<number> };
  matrixWorldInverse?: { elements: ArrayLike<number> };
  position?: { x: number; y: number; z: number };
  quaternion?: { x: number; y: number; z: number; w: number };
  updateMatrixWorld?: () => void;
}

export interface OverlayCanvasContextLike extends CanvasTextMeasureContext {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  textAlign: string;
  textBaseline: string;
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
}

export interface OverlayRenderParams {
  width: number;
  height: number;
  dpr: number;
  nodesByHubRank: readonly VisualizerNode[];
  links: readonly VisualizerLink[];
  nodeById: ReadonlyMap<string, VisualizerNode>;
  focus: FocusNeighborhood;
  showNodeLabels: boolean;
  showEdgeLabels: boolean;
  maxNodeLabels: number;
  maxEdgeLabels: number;
  themeTokens: VisualizerThemeTokens;
  fontFamily: string;
  getNodeLabel: (node: VisualizerNode) => FormattedLabel;
  getEdgeLabel: (link: VisualizerLink) => FormattedLabel;
  getNodeColor: (node: VisualizerNode) => string;
  projectNode: (node: VisualizerNode) => ProjectedPoint | null;
  projectLink: (link: VisualizerLink) => ProjectedEdge | null;
  nodeOffsetY?: (node: VisualizerNode, projected: ProjectedPoint) => number;
}

/**
 * Column-major 4x4 matrix multiplication: `out = a * b`.
 * Used to precompute `projectionMatrix * matrixWorldInverse` once per frame.
 */
export function multiplyMat4ColumnMajor(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  out: Float64Array,
): Float64Array {
  const a00 = a[0], a01 = a[4], a02 = a[8], a03 = a[12];
  const a10 = a[1], a11 = a[5], a12 = a[9], a13 = a[13];
  const a20 = a[2], a21 = a[6], a22 = a[10], a23 = a[14];
  const a30 = a[3], a31 = a[7], a32 = a[11], a33 = a[15];

  for (let col = 0; col < 4; col++) {
    const offset = col * 4;
    const b0 = b[offset];
    const b1 = b[offset + 1];
    const b2 = b[offset + 2];
    const b3 = b[offset + 3];

    out[offset] = a00 * b0 + a01 * b1 + a02 * b2 + a03 * b3;
    out[offset + 1] = a10 * b0 + a11 * b1 + a12 * b2 + a13 * b3;
    out[offset + 2] = a20 * b0 + a21 * b1 + a22 * b2 + a23 * b3;
    out[offset + 3] = a30 * b0 + a31 * b1 + a32 * b2 + a33 * b3;
  }

  return out;
}

/**
 * Zero-allocation 3D world-to-screen projection with behind-camera and NDC
 * frustum culling. Returns `null` when the point is behind the camera or
 * outside the padded viewport frustum.
 */
export function projectWorld3DToScreen(
  x: number,
  y: number,
  z: number,
  projView: ArrayLike<number>,
  width: number,
  height: number,
): ProjectedPoint | null {
  const cw = projView[3] * x + projView[7] * y + projView[11] * z + projView[15];
  if (cw <= 0.0001) return null;

  const invW = 1 / cw;
  const ndcX = (projView[0] * x + projView[4] * y + projView[8] * z + projView[12]) * invW;
  const ndcY = (projView[1] * x + projView[5] * y + projView[9] * z + projView[13]) * invW;
  const ndcZ = (projView[2] * x + projView[6] * y + projView[10] * z + projView[14]) * invW;

  if (ndcZ < -1 || ndcZ > 1 || ndcX < -1.15 || ndcX > 1.15 || ndcY < -1.15 || ndcY > 1.15) {
    return null;
  }

  return {
    x: (ndcX + 1) * width * 0.5,
    y: (1 - ndcY) * height * 0.5,
    depth: cw,
  };
}

function drawRoundedRectScreen(
  ctx: OverlayCanvasContextLike,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Pure, testable priority-ordered 2D overlay label renderer shared by the 3D
 * WebGL renderer (Phase 2) and the unified WebGL 2D renderer (Phase 3).
 *
 * Priority order:
 * 1. Active focused node (always placed first, with full label)
 * 2. 1-hop neighbors of the active focused node (in hub-rank order)
 * 3. Remaining visible nodes (in hub-rank order, capped by `maxNodeLabels`)
 * 4. Focused incident edges, then remaining visible long edges
 */
export function renderOverlayLabelsToContext(
  ctx: OverlayCanvasContextLike,
  collisionGrid: LabelCollisionGrid,
  textWidthCache: TextWidthCache,
  params: OverlayRenderParams,
): { placedNodeLabels: number; placedEdgeLabels: number } {
  const {
    width,
    height,
    dpr,
    nodesByHubRank,
    links,
    nodeById,
    focus,
    showNodeLabels,
    showEdgeLabels,
    maxNodeLabels,
    maxEdgeLabels,
    themeTokens,
    fontFamily,
    getNodeLabel,
    getEdgeLabel,
    getNodeColor,
    projectNode,
    projectLink,
    nodeOffsetY,
  } = params;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const hasFocus = focus.activeNodeId !== null;
  if (!showNodeLabels && !showEdgeLabels && !hasFocus) {
    return { placedNodeLabels: 0, placedEdgeLabels: 0 };
  }

  collisionGrid.reset();

  const margin = 48;
  let placedNodeLabels = 0;
  let placedEdgeLabels = 0;

  const tryDrawNodeLabel = (
    node: VisualizerNode,
    isActive: boolean,
    isNeighbor: boolean,
  ): boolean => {
    const projected = projectNode(node);
    if (!projected) return false;
    if (
      projected.x < -margin
      || projected.x > width + margin
      || projected.y < -margin
      || projected.y > height + margin
    ) {
      return false;
    }

    const formatted = getNodeLabel(node);
    const text = isActive ? formatted.full : formatted.truncated;
    if (!text) return false;

    const fontSize = isActive ? 12 : 11;
    const fontWeight = isActive ? '600' : '500';
    const padX = isActive ? 7 : 6;
    const padY = 3;
    const textW = textWidthCache.measureCanvasText(ctx, text, fontSize, fontWeight, fontFamily);
    const pillW = textW + padX * 2;
    const pillH = fontSize + padY * 2;

    const offsetY = nodeOffsetY ? nodeOffsetY(node, projected) : 10;
    const left = projected.x - pillW * 0.5;
    const top = projected.y + offsetY;

    if (!collisionGrid.tryPlace(left, top, pillW, pillH, isActive ? 2 : 4)) {
      return false;
    }

    drawRoundedRectScreen(ctx, left, top, pillW, pillH, 4);
    ctx.fillStyle = themeTokens.labelBgColor;
    ctx.fill();
    ctx.lineWidth = isActive ? 1.5 : isNeighbor ? 1.1 : 0.75;
    ctx.strokeStyle = isActive || isNeighbor ? getNodeColor(node) : themeTokens.labelBorderColor;
    ctx.stroke();

    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = themeTokens.labelTextColor;
    ctx.fillText(text, projected.x, top + pillH * 0.5);
    return true;
  };

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Pass 1: Active focused node (highest priority)
  const visitedNodeIds = new Set<string>();
  if (focus.activeNodeId) {
    const activeNode = nodeById.get(focus.activeNodeId);
    if (activeNode) {
      visitedNodeIds.add(activeNode.id);
      if (tryDrawNodeLabel(activeNode, true, false)) {
        placedNodeLabels++;
      }
    }
  }

  // Pass 2: 1-hop neighbors of focused node (always revealed when focused)
  if (hasFocus && focus.highlightedNodeIds.size > 1) {
    const maxFocusedNeighbors = Math.max(24, maxNodeLabels);
    for (let i = 0; i < nodesByHubRank.length; i++) {
      if (placedNodeLabels >= maxFocusedNeighbors) break;
      const node = nodesByHubRank[i];
      if (visitedNodeIds.has(node.id) || !focus.highlightedNodeIds.has(node.id)) continue;
      visitedNodeIds.add(node.id);
      if (tryDrawNodeLabel(node, false, true)) {
        placedNodeLabels++;
      }
    }
  }

  // Pass 3: General node labels (when showNodeLabels is enabled and not dimmed by focus)
  if (showNodeLabels && !hasFocus && maxNodeLabels > 0) {
    for (let i = 0; i < nodesByHubRank.length; i++) {
      if (placedNodeLabels >= maxNodeLabels) break;
      const node = nodesByHubRank[i];
      if (visitedNodeIds.has(node.id)) continue;
      if (tryDrawNodeLabel(node, false, false)) {
        placedNodeLabels++;
      }
    }
  }

  // Pass 4: Edge labels (incident focused links first, then general visible long links)
  const shouldDrawFocusedEdges = hasFocus && focus.highlightedLinkIds.size > 0;
  const shouldDrawGeneralEdges = showEdgeLabels && !hasFocus && maxEdgeLabels > 0;

  if (shouldDrawFocusedEdges || shouldDrawGeneralEdges) {
    const fontSize = 9.5;
    const padX = 5;
    const padY = 2;
    ctx.font = `500 ${fontSize}px ${fontFamily}`;

    const tryDrawEdgeLabel = (link: VisualizerLink, isFocusedEdge: boolean): boolean => {
      const formatted = getEdgeLabel(link);
      const text = formatted.truncated;
      if (!text) return false;

      const projected = projectLink(link);
      if (!projected) return false;
      if (
        projected.midX < -margin
        || projected.midX > width + margin
        || projected.midY < -margin
        || projected.midY > height + margin
      ) {
        return false;
      }

      const textW = textWidthCache.measureCanvasText(ctx, text, fontSize, '500', fontFamily);
      const pillW = textW + padX * 2;
      const pillH = fontSize + padY * 2;

      if (!isFocusedEdge && projected.screenLength > 0 && projected.screenLength < pillW + 18) {
        return false;
      }

      const left = projected.midX - pillW * 0.5;
      const top = projected.midY - pillH * 0.5;
      if (!collisionGrid.tryPlace(left, top, pillW, pillH, 4)) {
        return false;
      }

      drawRoundedRectScreen(ctx, left, top, pillW, pillH, 3);
      ctx.fillStyle = themeTokens.edgeLabelBgColor;
      ctx.fill();
      ctx.lineWidth = isFocusedEdge ? 1 : 0.75;
      ctx.strokeStyle = isFocusedEdge
        ? themeTokens.linkHighlightColor
        : themeTokens.edgeLabelBorderColor;
      ctx.stroke();

      ctx.fillStyle = themeTokens.edgeLabelTextColor;
      ctx.fillText(text, projected.midX, projected.midY);
      return true;
    };

    const edgeCap = shouldDrawFocusedEdges ? Math.max(24, maxEdgeLabels) : maxEdgeLabels;
    for (let i = 0; i < links.length; i++) {
      if (placedEdgeLabels >= edgeCap) break;
      const link = links[i];
      if (shouldDrawFocusedEdges) {
        if (!focus.highlightedLinkIds.has(link.id)) continue;
        if (tryDrawEdgeLabel(link, true)) {
          placedEdgeLabels++;
        }
      } else if (shouldDrawGeneralEdges) {
        if (tryDrawEdgeLabel(link, false)) {
          placedEdgeLabels++;
        }
      }
    }
  }

  ctx.restore();
  return { placedNodeLabels, placedEdgeLabels };
}

/**
 * High-DPI 2D `<canvas>` label overlay mounted above a WebGL canvas.
 * Renders crisp non-overlapping node & edge labels with zero WebGL textures.
 */
export class OverlayLabelLayer {
  private readonly host: HTMLElement | null = null;
  private readonly canvas: HTMLCanvasElement | null = null;
  private readonly ctx: OverlayCanvasContextLike | null = null;
  private readonly mutatedHostPosition: boolean = false;
  private readonly previousInlinePosition: string = '';
  private width = 0;
  private height = 0;
  private dpr = 1;

  constructor(container: HTMLElement) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return;
    }

    // Mount inside three-render-objects' `.scene-container` when present so the
    // overlay shares its stacking context with `.float-tooltip-kap` without
    // modifying the caller's outer container element.
    const sceneContainer = typeof container.querySelector === 'function'
      ? (container.querySelector('.scene-container') as HTMLElement | null)
      : null;
    const host = sceneContainer ?? container;

    const computedPosition =
      typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
        ? window.getComputedStyle(host)?.position
        : host.style?.position;

    if (host.style && (!computedPosition || computedPosition === 'static')) {
      this.previousInlinePosition = host.style.position ?? '';
      this.mutatedHostPosition = true;
      host.style.position = 'relative';
    }

    const canvas = document.createElement('canvas');
    canvas.setAttribute?.('data-grafio-overlay', 'true');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';

    const ctx = canvas.getContext?.('2d') as OverlayCanvasContextLike | null;
    if (!ctx) {
      if (this.mutatedHostPosition && host.style) {
        host.style.position = this.previousInlinePosition;
      }
      return;
    }

    // Insert before `.float-tooltip-kap` (with z-index: auto) so CSS painting order
    // layers: static WebGL canvas -> positioned overlay canvas -> positioned tooltip.
    const tooltipEl = typeof host.querySelector === 'function'
      ? host.querySelector('.float-tooltip-kap')
      : null;

    if (tooltipEl && typeof host.insertBefore === 'function' && tooltipEl.parentNode === host) {
      host.insertBefore(canvas, tooltipEl);
    } else if (sceneContainer && typeof host.insertBefore === 'function' && host.firstChild) {
      host.insertBefore(canvas, host.firstChild);
    } else {
      host.appendChild(canvas);
    }

    this.host = host;
    this.canvas = canvas;
    this.ctx = ctx;
  }

  public resize(width: number, height: number, dpr: number = 1): boolean {
    if (!this.canvas) return false;
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const safeDpr = Math.max(1, Math.min(3, dpr || 1));

    if (safeW === this.width && safeH === this.height && safeDpr === this.dpr) {
      return false;
    }

    this.width = safeW;
    this.height = safeH;
    this.dpr = safeDpr;
    this.canvas.width = Math.round(safeW * safeDpr);
    this.canvas.height = Math.round(safeH * safeDpr);
    return true;
  }

  public clear(): void {
    if (!this.ctx || this.width <= 0 || this.height <= 0) return;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  public render(
    collisionGrid: LabelCollisionGrid,
    textWidthCache: TextWidthCache,
    params: Omit<OverlayRenderParams, 'width' | 'height' | 'dpr'>,
  ): { placedNodeLabels: number; placedEdgeLabels: number } {
    if (!this.ctx || this.width <= 0 || this.height <= 0) {
      return { placedNodeLabels: 0, placedEdgeLabels: 0 };
    }
    return renderOverlayLabelsToContext(this.ctx, collisionGrid, textWidthCache, {
      ...params,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
    });
  }

  public destroy(): void {
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    if (this.mutatedHostPosition && this.host?.style) {
      this.host.style.position = this.previousInlinePosition;
    }
  }
}
