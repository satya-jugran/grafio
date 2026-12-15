import type * as ThreeNamespace from 'three';
import type { FocusNeighborhood } from '../focusState';
import {
  LabelCollisionGrid,
  TextWidthCache,
  type FormattedLabel,
} from '../labelEngine';
import type { BarnesHut2DParams } from '../layout/barnesHut2D';
import { ForceLayoutController } from '../layout/forceLayoutWorker';
import { SpatialGrid2D, type LinkGeometryRef } from '../layout/spatialIndex';
import {
  OverlayLabelLayer,
  type ProjectedEdge,
  type ProjectedPoint,
} from '../overlayLabels';
import type { PhysicsPreset } from '../physicsPresets';
import type {
  VisualizerGraphData,
  VisualizerLink,
  VisualizerNode,
  VisualizerThemeTokens,
} from '../types';

export type ThreeModuleLike = typeof ThreeNamespace;

export interface WebGL2DRendererCallbacks {
  getNodeColor: (node: VisualizerNode) => string;
  getEffectiveNodeColor: (node: VisualizerNode) => string;
  getEffectiveLinkColor: (link: VisualizerLink) => string;
  getEffectiveArrowColor: (link: VisualizerLink) => string;
  getNodeRadius: (node: VisualizerNode) => number;
  getFormattedNodeLabel: (node: VisualizerNode) => FormattedLabel;
  getFormattedEdgeLabel: (link: VisualizerLink) => FormattedLabel;
  buildNodeTooltip: (node: VisualizerNode) => string;
  buildLinkTooltip: (link: VisualizerLink) => string;
  getFocusState: () => FocusNeighborhood;
  getThemeTokens: () => VisualizerThemeTokens;
  getVisualFlags: () => {
    showArrows: boolean;
    showTooltips: boolean;
    showNodeLabels: boolean;
    showEdgeLabels: boolean;
    labelZoomThreshold: number;
    edgeLabelZoomThreshold: number;
    maxHubLabelsZoomedOut: number;
  };
  onNodeHover: (node: VisualizerNode | null) => void;
  onNodeClick: (node: VisualizerNode) => void;
  onLinkClick: (link: VisualizerLink) => void;
  onBackgroundClick: () => void;
}

const NODE_VERTEX_SHADER = `
attribute vec2 aCenter;
attribute float aRadius;
attribute vec4 aColor;
attribute float aHighlight;
varying vec2 vUv;
varying vec4 vColor;
varying float vHighlight;
void main() {
  vUv = position.xy;
  vColor = aColor;
  vHighlight = aHighlight;
  float expand = aHighlight > 0.5 ? 1.45 : 1.08;
  vec2 worldPos = aCenter + position.xy * (aRadius * expand);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0, 1.0);
}
`;

const NODE_FRAGMENT_SHADER = `
precision mediump float;
varying vec2 vUv;
varying vec4 vColor;
varying float vHighlight;
void main() {
  float dist = length(vUv);
  if (vHighlight > 0.5) {
    float innerR = 0.6896;
    float aa = max(fwidth(dist), 0.02);
    float bodyAlpha = 1.0 - smoothstep(innerR - aa, innerR + aa, dist);
    float ringAlpha = smoothstep(0.80 - aa, 0.80 + aa, dist) * (1.0 - smoothstep(0.96 - aa, 0.96 + aa, dist));
    float alpha = max(bodyAlpha, ringAlpha) * vColor.a;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb, alpha);
  } else {
    float circleR = 0.9259;
    float aa = max(fwidth(dist), 0.025);
    float alpha = (1.0 - smoothstep(circleR - aa, circleR + aa, dist)) * vColor.a;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb, alpha);
  }
}
`;

const LINK_VERTEX_SHADER = `
attribute vec4 aColor;
varying vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0);
}
`;

const LINK_FRAGMENT_SHADER = `
precision mediump float;
varying vec4 vColor;
void main() {
  if (vColor.a < 0.01) discard;
  gl_FragColor = vColor;
}
`;

const ARROW_VERTEX_SHADER = `
attribute vec2 aTip;
attribute vec2 aDir;
attribute float aScale;
attribute vec4 aColor;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec2 perp = vec2(-aDir.y, aDir.x);
  vec2 offset = (aDir * position.x + perp * position.y) * aScale;
  vec2 worldPos = aTip + offset;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 0.5, 1.0);
}
`;

const ARROW_FRAGMENT_SHADER = `
precision mediump float;
varying vec4 vColor;
void main() {
  if (vColor.a < 0.01) discard;
  gl_FragColor = vColor;
}
`;

const CURVED_EDGE_SEGMENTS = 8;
const SELF_LOOP_SEGMENTS = 12;
const LABEL_FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

export function parseCssColorToRgba(
  color: string,
  out: Float32Array,
  offset: number,
): void {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      out[offset] = parseInt(hex[0] + hex[0], 16) / 255;
      out[offset + 1] = parseInt(hex[1] + hex[1], 16) / 255;
      out[offset + 2] = parseInt(hex[2] + hex[2], 16) / 255;
      out[offset + 3] = 1;
      return;
    }
    if (hex.length === 6) {
      out[offset] = parseInt(hex.slice(0, 2), 16) / 255;
      out[offset + 1] = parseInt(hex.slice(2, 4), 16) / 255;
      out[offset + 2] = parseInt(hex.slice(4, 6), 16) / 255;
      out[offset + 3] = 1;
      return;
    }
  }

  const rgbaMatch = trimmed.match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i,
  );
  if (rgbaMatch) {
    out[offset] = Number(rgbaMatch[1]) / 255;
    out[offset + 1] = Number(rgbaMatch[2]) / 255;
    out[offset + 2] = Number(rgbaMatch[3]) / 255;
    out[offset + 3] = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    return;
  }

  out[offset] = 0.5;
  out[offset + 1] = 0.55;
  out[offset + 2] = 0.65;
  out[offset + 3] = 1;
}

/**
 * Unified Three.js WebGL 2D graph renderer using 2-3 GPU draw calls total:
 * - 1 instanced SDF circle draw call for all nodes + focus rings
 * - 1 batched `THREE.LineSegments` draw call for straight, curved, and self-loop edges
 * - 1 optional instanced triangle draw call for directional arrows
 *
 * Layout runs off the main thread in an inline Blob Web Worker (`ForceLayoutController`),
 * picking uses `SpatialGrid2D` (O(1) hover/click/drag), and labels render synchronously
 * through `OverlayLabelLayer` with zero frame lag.
 */
export class WebGL2DRenderer {
  private readonly THREE: ThreeModuleLike;
  private readonly outerContainer: HTMLElement;
  private readonly callbacks: WebGL2DRendererCallbacks;
  private readonly collisionGrid: LabelCollisionGrid;
  private readonly textWidthCache: TextWidthCache;

  private readonly wrapperEl: HTMLDivElement;
  private readonly tooltipEl: HTMLDivElement;
  private readonly renderer: ThreeNamespace.WebGLRenderer;
  private readonly scene: ThreeNamespace.Scene;
  private readonly camera: ThreeNamespace.OrthographicCamera;
  private readonly overlayLayer: OverlayLabelLayer;
  private readonly spatialGrid = new SpatialGrid2D(32);
  private readonly layout: ForceLayoutController;

  private width: number;
  private height: number;
  private dpr: number;

  // Camera state (pan in world units, zoom = screen pixels per world unit)
  private panX = 0;
  private panY = 0;
  private zoom = 1;

  // Smooth zoomToFit animation
  private zoomAnim: {
    startTime: number;
    durationMs: number;
    fromX: number;
    fromY: number;
    fromZoom: number;
    toX: number;
    toY: number;
    toZoom: number;
  } | null = null;
  private pendingInitialFit = false;

  // Graph data & flat typed-array mirrors
  private nodes: VisualizerNode[] = [];
  private nodesByHubRank: VisualizerNode[] = [];
  private nodeById = new Map<string, VisualizerNode>();
  private nodeIndexById = new Map<string, number>();
  private links: VisualizerLink[] = [];
  private linkRefs: LinkGeometryRef[] = [];
  private incidentLinkIndices: number[][] = [];
  private positions: Float32Array = new Float32Array(0);
  private radii: Float32Array = new Float32Array(0);
  private readonly rgbaCache = new Map<string, [number, number, number, number]>();
  private lastHighlightedIndex = -1;

  // GPU mesh handles
  private nodeMesh: ThreeNamespace.Mesh | null = null;
  private nodeCenterAttr: ThreeNamespace.InstancedBufferAttribute | null = null;
  private nodeRadiusAttr: ThreeNamespace.InstancedBufferAttribute | null = null;
  private nodeColorAttr: ThreeNamespace.InstancedBufferAttribute | null = null;
  private nodeHighlightAttr: ThreeNamespace.InstancedBufferAttribute | null = null;

  private linkLines: ThreeNamespace.LineSegments | null = null;
  private linkPosAttr: ThreeNamespace.BufferAttribute | null = null;
  private linkColorAttr: ThreeNamespace.BufferAttribute | null = null;
  private linkVertexOffsets: Int32Array = new Int32Array(0);
  private linkSegmentCounts: Uint8Array = new Uint8Array(0);

  private arrowMesh: ThreeNamespace.Mesh | null = null;
  private arrowTipAttr: ThreeNamespace.InstancedBufferAttribute | null = null;
  private arrowDirAttr: ThreeNamespace.InstancedBufferAttribute | null = null;
  private arrowScaleAttr: ThreeNamespace.InstancedBufferAttribute | null = null;
  private arrowColorAttr: ThreeNamespace.InstancedBufferAttribute | null = null;

  // Interaction state
  private dragNodeIdx = -1;
  private isPanning = false;
  private dragMoved = false;
  private capturedPointerId: number | null = null;
  private readonly activePointers = new Map<number, { sx: number; sy: number }>();
  private lastPinchDist: number | null = null;
  private lastPinchMid: { sx: number; sy: number } | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private hoveredNodeIdx = -1;
  private hoveredLinkIdx = -1;
  private readonly visibleIndicesScratch: number[] = [];

  // On-demand render loop
  private rafId: number | null = null;
  private needsRender = true;
  private destroyed = false;

  // Bound DOM listeners for deterministic cleanup
  private readonly onWheelBound: (ev: WheelEvent) => void;
  private readonly onPointerDownBound: (ev: PointerEvent) => void;
  private readonly onPointerMoveBound: (ev: PointerEvent) => void;
  private readonly onPointerUpBound: (ev: PointerEvent) => void;
  private readonly onPointerCancelBound: (ev: PointerEvent) => void;
  private readonly onPointerLeaveBound: () => void;

  constructor(
    threeModule: ThreeModuleLike,
    container: HTMLElement,
    width: number,
    height: number,
    antialias: boolean,
    collisionGrid: LabelCollisionGrid,
    textWidthCache: TextWidthCache,
    callbacks: WebGL2DRendererCallbacks,
  ) {
    this.THREE = threeModule;
    this.outerContainer = container;
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    this.collisionGrid = collisionGrid;
    this.textWidthCache = textWidthCache;
    this.callbacks = callbacks;

    // Self-contained positioning wrapper so we never mutate the caller's outer container
    this.wrapperEl = document.createElement('div');
    this.wrapperEl.className = 'grafio-webgl2d-container';
    this.wrapperEl.style.position = 'relative';
    this.wrapperEl.style.width = '100%';
    this.wrapperEl.style.height = '100%';
    this.wrapperEl.style.overflow = 'hidden';
    this.wrapperEl.style.userSelect = 'none';
    this.outerContainer.innerHTML = '';
    this.outerContainer.appendChild(this.wrapperEl);

    // Three.js renderer + scene + orthographic camera
    let glRenderer: ThreeNamespace.WebGLRenderer;
    try {
      glRenderer = new threeModule.WebGLRenderer({
        antialias,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      if (this.wrapperEl.parentNode) {
        this.wrapperEl.parentNode.removeChild(this.wrapperEl);
      }
      throw err;
    }
    this.renderer = glRenderer;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    const glCanvas = this.renderer.domElement;
    glCanvas.style.display = 'block';
    glCanvas.style.width = '100%';
    glCanvas.style.height = '100%';
    glCanvas.style.touchAction = 'none';
    this.wrapperEl.appendChild(glCanvas);

    this.scene = new threeModule.Scene();
    this.camera = new threeModule.OrthographicCamera(
      -this.width / 2,
      this.width / 2,
      this.height / 2,
      -this.height / 2,
      -100,
      100,
    );
    this.camera.position.set(0, 0, 10);
    this.syncBackgroundColor();

    // Shared high-DPI 2D label overlay mounted directly above static WebGL canvas
    this.overlayLayer = new OverlayLabelLayer(this.wrapperEl);
    this.overlayLayer.resize(this.width, this.height, this.dpr);

    // Tooltip sits strictly AFTER overlay in DOM so tooltips always paint above labels
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'grafio-tooltip';
    this.tooltipEl.style.position = 'absolute';
    this.tooltipEl.style.top = '0';
    this.tooltipEl.style.left = '0';
    this.tooltipEl.style.pointerEvents = 'none';
    this.tooltipEl.style.display = 'none';
    this.wrapperEl.appendChild(this.tooltipEl);

    // Background Blob Web Worker force layout (with automatic main-thread fallback)
    this.layout = new ForceLayoutController({
      onPositions: (update) => {
        if (this.destroyed) return;
        this.applyPositionsFromLayout(update.positions);
      },
    });

    // Attach pointer & wheel listeners
    this.onWheelBound = (ev) => this.handleWheel(ev);
    this.onPointerDownBound = (ev) => this.handlePointerDown(ev);
    this.onPointerMoveBound = (ev) => this.handlePointerMove(ev);
    this.onPointerUpBound = (ev) => this.handlePointerUp(ev);
    this.onPointerCancelBound = (ev) => this.handlePointerCancel(ev);
    this.onPointerLeaveBound = () => this.handlePointerLeave();

    glCanvas.addEventListener?.('wheel', this.onWheelBound, { passive: false });
    glCanvas.addEventListener?.('pointerdown', this.onPointerDownBound);
    glCanvas.addEventListener?.('pointermove', this.onPointerMoveBound);
    glCanvas.addEventListener?.('pointerup', this.onPointerUpBound);
    glCanvas.addEventListener?.('pointercancel', this.onPointerCancelBound);
    glCanvas.addEventListener?.('pointerleave', this.onPointerLeaveBound);

    this.requestRender();
  }

  public setSize(width: number, height: number): void {
    if (this.destroyed) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;

    if (w === this.width && h === this.height && dpr === this.dpr) return;

    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.overlayLayer.resize(w, h, dpr);
    this.updateCameraProjection();
    this.requestRender();
  }

  public setData(
    data: VisualizerGraphData,
    nodesByHubRank: VisualizerNode[],
    nodeById: Map<string, VisualizerNode>,
    preset: PhysicsPreset,
  ): void {
    if (this.destroyed) return;

    this.nodes = data.nodes;
    this.nodesByHubRank = nodesByHubRank;
    this.nodeById = nodeById;
    this.links = data.links;
    this.hoveredNodeIdx = -1;
    this.hoveredLinkIdx = -1;
    this.dragNodeIdx = -1;
    this.hideTooltip();

    const n = this.nodes.length;
    this.nodeIndexById.clear();
    this.incidentLinkIndices = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      this.nodeIndexById.set(this.nodes[i].id, i);
    }

    const sources = new Uint32Array(data.links.length);
    const targets = new Uint32Array(data.links.length);
    const refs: LinkGeometryRef[] = [];
    const validLinkObjects: VisualizerLink[] = [];
    let validLinks = 0;

    for (let i = 0; i < data.links.length; i++) {
      const link = data.links[i];
      const srcId = typeof link.source === 'string' ? link.source : link.source.id;
      const tgtId = typeof link.target === 'string' ? link.target : link.target.id;
      const sIdx = this.nodeIndexById.get(srcId);
      const tIdx = this.nodeIndexById.get(tgtId);
      if (sIdx === undefined || tIdx === undefined) continue;

      sources[validLinks] = sIdx;
      targets[validLinks] = tIdx;
      refs.push({
        sourceIndex: sIdx,
        targetIndex: tIdx,
        curvature: link.curvature || 0,
      });
      this.incidentLinkIndices[sIdx].push(validLinks);
      if (tIdx !== sIdx) {
        this.incidentLinkIndices[tIdx].push(validLinks);
      }
      link.source = this.nodes[sIdx];
      link.target = this.nodes[tIdx];
      validLinkObjects.push(link);
      validLinks++;
    }

    this.links = validLinkObjects;
    this.linkRefs = refs;
    this.lastHighlightedIndex = -1;
    this.positions = new Float32Array(n * 2);
    this.radii = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.radii[i] = this.callbacks.getNodeRadius(this.nodes[i]);
    }

    this.rebuildGpuBuffers();
    this.syncBackgroundColor();
    this.pendingInitialFit = n > 0;

    const layoutParams: BarnesHut2DParams = {
      chargeStrength: preset.chargeStrength,
      chargeDistanceMax: preset.chargeDistanceMax,
      chargeTheta: preset.chargeTheta,
      linkDistance: preset.linkDistance,
      alphaDecay: preset.d3AlphaDecay,
      velocityDecay: preset.d3VelocityDecay,
      cooldownTicks: preset.cooldownTicks,
    };

    this.layout.init(
      n,
      validLinks === sources.length ? sources : sources.subarray(0, validLinks),
      validLinks === targets.length ? targets : targets.subarray(0, validLinks),
      layoutParams,
      preset.warmupTicks,
    );

    this.requestRender();
  }

  public updatePhysics(preset: PhysicsPreset, reheat: boolean = true): void {
    if (this.destroyed) return;
    this.layout.updateParams(
      {
        chargeStrength: preset.chargeStrength,
        chargeDistanceMax: preset.chargeDistanceMax,
        chargeTheta: preset.chargeTheta,
        linkDistance: preset.linkDistance,
        alphaDecay: preset.d3AlphaDecay,
        velocityDecay: preset.d3VelocityDecay,
        cooldownTicks: preset.cooldownTicks,
      },
      reheat,
    );
  }

  /**
   * O(1) hover update for very large graphs (> 10k nodes+links): updates only
   * the active node's focus ring attribute and redraws the 2D label overlay
   * without rewriting every node/edge GPU color buffer.
   */
  public updateHoverHighlightOnly(activeNodeId: string | null): void {
    if (this.destroyed) return;
    if (this.nodeHighlightAttr) {
      const hlArr = this.nodeHighlightAttr.array as Float32Array;
      if (this.lastHighlightedIndex >= 0 && this.lastHighlightedIndex < hlArr.length) {
        hlArr[this.lastHighlightedIndex] = 0;
      }
      const nextIdx = activeNodeId !== null ? (this.nodeIndexById.get(activeNodeId) ?? -1) : -1;
      if (nextIdx >= 0 && nextIdx < hlArr.length) {
        hlArr[nextIdx] = 1;
      }
      this.lastHighlightedIndex = nextIdx;
      this.nodeHighlightAttr.needsUpdate = true;
    }
    this.requestRender();
  }

  public refreshVisuals(radiiChanged: boolean = false): void {
    if (this.destroyed) return;
    this.syncBackgroundColor();

    if (radiiChanged) {
      for (let i = 0; i < this.nodes.length; i++) {
        this.radii[i] = this.callbacks.getNodeRadius(this.nodes[i]);
      }
      if (this.nodeRadiusAttr) {
        (this.nodeRadiusAttr.array as Float32Array).set(this.radii);
        this.nodeRadiusAttr.needsUpdate = true;
      }
      this.rebuildSpatialIndex();
      this.updateArrowGeometry();
    }

    this.updateVisualColors();
    if (this.arrowMesh) {
      this.arrowMesh.visible = this.callbacks.getVisualFlags().showArrows && this.linkRefs.length > 0;
    }

    if (!this.callbacks.getVisualFlags().showTooltips) {
      this.hideTooltip();
    }

    this.requestRender();
  }

  public zoomToFit(durationMs: number = 400, padding: number = 48): void {
    if (this.destroyed || this.nodes.length === 0) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const x = this.positions[i * 2];
      const y = this.positions[i * 2 + 1];
      const r = this.radii[i] || 4;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x - r < minX) minX = x - r;
      if (y - r < minY) minY = y - r;
      if (x + r > maxX) maxX = x + r;
      if (y + r > maxY) maxY = y + r;
    }

    if (!Number.isFinite(minX)) return;

    const graphW = Math.max(1, maxX - minX);
    const graphH = Math.max(1, maxY - minY);
    const availW = Math.max(32, this.width - padding * 2);
    const availH = Math.max(32, this.height - padding * 2);
    const targetZoom = Math.max(0.05, Math.min(4, Math.min(availW / graphW, availH / graphH)));
    const targetX = (minX + maxX) * 0.5;
    const targetY = (minY + maxY) * 0.5;

    if (durationMs <= 0) {
      this.zoomAnim = null;
      this.panX = targetX;
      this.panY = targetY;
      this.zoom = targetZoom;
      this.updateCameraProjection();
      this.requestRender();
      return;
    }

    this.zoomAnim = {
      startTime: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      durationMs,
      fromX: this.panX,
      fromY: this.panY,
      fromZoom: this.zoom,
      toX: targetX,
      toY: targetY,
      toZoom: targetZoom,
    };
    this.requestRender();
  }

  public screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.width * 0.5) / this.zoom + this.panX,
      y: this.panY - (sy - this.height * 0.5) / this.zoom,
    };
  }

  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.panX) * this.zoom + this.width * 0.5,
      y: (this.panY - wy) * this.zoom + this.height * 0.5,
    };
  }

  public destroy(): void {
    this.destroyed = true;

    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.layout.terminate();
    this.spatialGrid.clear();

    const glCanvas = this.renderer.domElement;
    glCanvas.removeEventListener?.('wheel', this.onWheelBound);
    glCanvas.removeEventListener?.('pointerdown', this.onPointerDownBound);
    glCanvas.removeEventListener?.('pointermove', this.onPointerMoveBound);
    glCanvas.removeEventListener?.('pointerup', this.onPointerUpBound);
    glCanvas.removeEventListener?.('pointercancel', this.onPointerCancelBound);
    glCanvas.removeEventListener?.('pointerleave', this.onPointerLeaveBound);

    this.disposeGpuBuffers();
    this.overlayLayer.destroy();
    this.renderer.forceContextLoss?.();
    this.renderer.dispose();

    if (this.wrapperEl.parentNode) {
      this.wrapperEl.parentNode.removeChild(this.wrapperEl);
    }

    this.nodes = [];
    this.nodesByHubRank = [];
    this.nodeIndexById.clear();
    this.links = [];
    this.linkRefs = [];
    this.incidentLinkIndices = [];
    this.activePointers.clear();
    this.rgbaCache.clear();
  }

  private writeCachedRgba(color: string, out: Float32Array, offset: number): void {
    let cached = this.rgbaCache.get(color);
    if (!cached) {
      if (this.rgbaCache.size >= 2048) {
        this.rgbaCache.clear();
      }
      const tmp = new Float32Array(4);
      parseCssColorToRgba(color, tmp, 0);
      cached = [tmp[0], tmp[1], tmp[2], tmp[3]];
      this.rgbaCache.set(color, cached);
    }
    out[offset] = cached[0];
    out[offset + 1] = cached[1];
    out[offset + 2] = cached[2];
    out[offset + 3] = cached[3];
  }

  private syncBackgroundColor(): void {
    const tokens = this.callbacks.getThemeTokens();
    const rgba = new Float32Array(4);
    parseCssColorToRgba(tokens.background, rgba, 0);
    const color = new this.THREE.Color(rgba[0], rgba[1], rgba[2]);
    this.renderer.setClearColor(color, 1);
  }

  private updateCameraProjection(): void {
    const halfW = (this.width * 0.5) / this.zoom;
    const halfH = (this.height * 0.5) / this.zoom;
    this.camera.left = this.panX - halfW;
    this.camera.right = this.panX + halfW;
    this.camera.top = this.panY + halfH;
    this.camera.bottom = this.panY - halfH;
    this.camera.updateProjectionMatrix();
  }

  private disposeGpuBuffers(): void {
    if (this.nodeMesh) {
      this.scene.remove(this.nodeMesh);
      this.nodeMesh.geometry.dispose();
      (this.nodeMesh.material as ThreeNamespace.Material).dispose();
      this.nodeMesh = null;
      this.nodeCenterAttr = null;
      this.nodeRadiusAttr = null;
      this.nodeColorAttr = null;
      this.nodeHighlightAttr = null;
    }
    if (this.linkLines) {
      this.scene.remove(this.linkLines);
      this.linkLines.geometry.dispose();
      (this.linkLines.material as ThreeNamespace.Material).dispose();
      this.linkLines = null;
      this.linkPosAttr = null;
      this.linkColorAttr = null;
    }
    if (this.arrowMesh) {
      this.scene.remove(this.arrowMesh);
      this.arrowMesh.geometry.dispose();
      (this.arrowMesh.material as ThreeNamespace.Material).dispose();
      this.arrowMesh = null;
      this.arrowTipAttr = null;
      this.arrowDirAttr = null;
      this.arrowScaleAttr = null;
      this.arrowColorAttr = null;
    }
  }

  private rebuildGpuBuffers(): void {
    this.disposeGpuBuffers();
    const THREE = this.THREE;
    const n = this.nodes.length;
    const e = this.linkRefs.length;

    // 1. Batched Edges (1 draw call)
    if (e > 0) {
      this.linkVertexOffsets = new Int32Array(e);
      this.linkSegmentCounts = new Uint8Array(e);
      let totalVertices = 0;

      for (let i = 0; i < e; i++) {
        this.linkVertexOffsets[i] = totalVertices;
        const ref = this.linkRefs[i];
        const segs = ref.sourceIndex === ref.targetIndex
          ? SELF_LOOP_SEGMENTS
          : Math.abs(ref.curvature) > 1e-4
            ? CURVED_EDGE_SEGMENTS
            : 1;
        this.linkSegmentCounts[i] = segs;
        totalVertices += segs * 2;
      }

      const linkGeom = new THREE.BufferGeometry();
      const posArr = new Float32Array(totalVertices * 3);
      const colArr = new Float32Array(totalVertices * 4);
      this.linkPosAttr = new THREE.BufferAttribute(posArr, 3);
      this.linkColorAttr = new THREE.BufferAttribute(colArr, 4);
      linkGeom.setAttribute('position', this.linkPosAttr);
      linkGeom.setAttribute('aColor', this.linkColorAttr);

      const linkMat = new THREE.ShaderMaterial({
        vertexShader: LINK_VERTEX_SHADER,
        fragmentShader: LINK_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });

      this.linkLines = new THREE.LineSegments(linkGeom, linkMat);
      this.linkLines.frustumCulled = false;
      this.linkLines.renderOrder = 0;
      this.scene.add(this.linkLines);
    }

    // 2. Instanced Directional Arrows (1 optional draw call)
    if (e > 0) {
      const arrowGeom = new THREE.InstancedBufferGeometry();
      const triPositions = new Float32Array([
        0, 0, 0,
        -1, 0.42, 0,
        -1, -0.42, 0,
      ]);
      arrowGeom.setAttribute('position', new THREE.BufferAttribute(triPositions, 3));
      arrowGeom.instanceCount = e;

      this.arrowTipAttr = new THREE.InstancedBufferAttribute(new Float32Array(e * 2), 2);
      this.arrowDirAttr = new THREE.InstancedBufferAttribute(new Float32Array(e * 2), 2);
      this.arrowScaleAttr = new THREE.InstancedBufferAttribute(new Float32Array(e), 1);
      this.arrowColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(e * 4), 4);
      arrowGeom.setAttribute('aTip', this.arrowTipAttr);
      arrowGeom.setAttribute('aDir', this.arrowDirAttr);
      arrowGeom.setAttribute('aScale', this.arrowScaleAttr);
      arrowGeom.setAttribute('aColor', this.arrowColorAttr);

      const arrowMat = new THREE.ShaderMaterial({
        vertexShader: ARROW_VERTEX_SHADER,
        fragmentShader: ARROW_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });

      this.arrowMesh = new THREE.Mesh(arrowGeom, arrowMat);
      this.arrowMesh.frustumCulled = false;
      this.arrowMesh.renderOrder = 1;
      this.arrowMesh.visible = this.callbacks.getVisualFlags().showArrows;
      this.scene.add(this.arrowMesh);
    }

    // 3. Instanced SDF Node Circles (1 draw call)
    if (n > 0) {
      const nodeGeom = new THREE.InstancedBufferGeometry();
      const quadVerts = new Float32Array([
        -1, -1, 0,
        1, -1, 0,
        1, 1, 0,
        -1, 1, 0,
      ]);
      nodeGeom.setAttribute('position', new THREE.BufferAttribute(quadVerts, 3));
      nodeGeom.setIndex([0, 1, 2, 0, 2, 3]);
      nodeGeom.instanceCount = n;

      this.nodeCenterAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      this.nodeRadiusAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.radii), 1);
      this.nodeColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      this.nodeHighlightAttr = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      nodeGeom.setAttribute('aCenter', this.nodeCenterAttr);
      nodeGeom.setAttribute('aRadius', this.nodeRadiusAttr);
      nodeGeom.setAttribute('aColor', this.nodeColorAttr);
      nodeGeom.setAttribute('aHighlight', this.nodeHighlightAttr);

      const nodeMat = new THREE.ShaderMaterial({
        vertexShader: NODE_VERTEX_SHADER,
        fragmentShader: NODE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });

      this.nodeMesh = new THREE.Mesh(nodeGeom, nodeMat);
      this.nodeMesh.frustumCulled = false;
      this.nodeMesh.renderOrder = 2;
      this.scene.add(this.nodeMesh);
    }

    this.updateVisualColors();
  }

  private applyPositionsFromLayout(nextPositions: Float32Array): void {
    const n = this.nodes.length;
    if (nextPositions.length !== n * 2) return;

    this.positions = nextPositions;
    for (let i = 0; i < n; i++) {
      this.nodes[i].x = nextPositions[i * 2];
      this.nodes[i].y = nextPositions[i * 2 + 1];
    }

    if (this.nodeCenterAttr) {
      (this.nodeCenterAttr.array as Float32Array).set(nextPositions);
      this.nodeCenterAttr.needsUpdate = true;
    }

    this.updateLinkGeometry();
    this.updateArrowGeometry();
    this.rebuildSpatialIndex();

    if (this.pendingInitialFit) {
      this.pendingInitialFit = false;
      this.zoomToFit(0, 48);
    }

    this.requestRender();
  }

  private updateSingleLinkGeometry(linkIdx: number): void {
    if (!this.linkPosAttr) return;
    const posOut = this.linkPosAttr.array as Float32Array;
    const nodePos = this.positions;
    const ref = this.linkRefs[linkIdx];
    const sOff = ref.sourceIndex * 2;
    const tOff = ref.targetIndex * 2;
    const sx = nodePos[sOff];
    const sy = nodePos[sOff + 1];
    const tx = nodePos[tOff];
    const ty = nodePos[tOff + 1];

    let vOff = this.linkVertexOffsets[linkIdx] * 3;
    const segs = this.linkSegmentCounts[linkIdx];

    if (ref.sourceIndex === ref.targetIndex) {
      const loopR = (ref.curvature || 0.4) * 32;
      const cx = sx;
      const cy = sy + loopR;
      let prevX = sx;
      let prevY = sy;
      for (let s = 1; s <= segs; s++) {
        const angle = -Math.PI * 0.5 + (s / segs) * Math.PI * 2;
        const nx = cx + Math.cos(angle) * loopR;
        const ny = cy + Math.sin(angle) * loopR;
        posOut[vOff++] = prevX;
        posOut[vOff++] = prevY;
        posOut[vOff++] = 0;
        posOut[vOff++] = nx;
        posOut[vOff++] = ny;
        posOut[vOff++] = 0;
        prevX = nx;
        prevY = ny;
      }
    } else if (segs === 1) {
      posOut[vOff++] = sx;
      posOut[vOff++] = sy;
      posOut[vOff++] = 0;
      posOut[vOff++] = tx;
      posOut[vOff++] = ty;
      posOut[vOff++] = 0;
    } else {
      const dx = tx - sx;
      const dy = ty - sy;
      const cpX = (sx + tx) * 0.5 - dy * ref.curvature;
      const cpY = (sy + ty) * 0.5 + dx * ref.curvature;
      let prevX = sx;
      let prevY = sy;
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        const mt = 1 - t;
        const nx = mt * mt * sx + 2 * mt * t * cpX + t * t * tx;
        const ny = mt * mt * sy + 2 * mt * t * cpY + t * t * ty;
        posOut[vOff++] = prevX;
        posOut[vOff++] = prevY;
        posOut[vOff++] = 0;
        posOut[vOff++] = nx;
        posOut[vOff++] = ny;
        posOut[vOff++] = 0;
        prevX = nx;
        prevY = ny;
      }
    }
  }

  private updateLinkGeometry(): void {
    if (!this.linkPosAttr || this.linkRefs.length === 0) return;
    for (let i = 0; i < this.linkRefs.length; i++) {
      this.updateSingleLinkGeometry(i);
    }
    this.linkPosAttr.needsUpdate = true;
  }

  private updateSingleArrowGeometry(linkIdx: number): void {
    if (!this.arrowTipAttr || !this.arrowDirAttr || !this.arrowScaleAttr) return;
    const tipArr = this.arrowTipAttr.array as Float32Array;
    const dirArr = this.arrowDirAttr.array as Float32Array;
    const scaleArr = this.arrowScaleAttr.array as Float32Array;
    const nodePos = this.positions;
    const arrowLen = 5.5;

    const ref = this.linkRefs[linkIdx];
    const sOff = ref.sourceIndex * 2;
    const tOff = ref.targetIndex * 2;
    const sx = nodePos[sOff];
    const sy = nodePos[sOff + 1];
    const tx = nodePos[tOff];
    const ty = nodePos[tOff + 1];
    const targetR = this.radii[ref.targetIndex] || 4;

    if (ref.sourceIndex === ref.targetIndex) {
      const loopR = (ref.curvature || 0.4) * 32;
      tipArr[linkIdx * 2] = sx + 2;
      tipArr[linkIdx * 2 + 1] = sy + loopR * 2;
      dirArr[linkIdx * 2] = 1;
      dirArr[linkIdx * 2 + 1] = 0;
      scaleArr[linkIdx] = arrowLen;
      return;
    }

    let dirX: number;
    let dirY: number;
    if (Math.abs(ref.curvature) > 1e-4) {
      const dx = tx - sx;
      const dy = ty - sy;
      const cpX = (sx + tx) * 0.5 - dy * ref.curvature;
      const cpY = (sy + ty) * 0.5 + dx * ref.curvature;
      dirX = tx - cpX;
      dirY = ty - cpY;
    } else {
      dirX = tx - sx;
      dirY = ty - sy;
    }

    const len = Math.hypot(dirX, dirY);
    if (len < targetR + 2) {
      scaleArr[linkIdx] = 0;
      return;
    }

    const ux = dirX / len;
    const uy = dirY / len;
    tipArr[linkIdx * 2] = tx - ux * (targetR + 0.6);
    tipArr[linkIdx * 2 + 1] = ty - uy * (targetR + 0.6);
    dirArr[linkIdx * 2] = ux;
    dirArr[linkIdx * 2 + 1] = uy;
    scaleArr[linkIdx] = arrowLen;
  }

  private updateArrowGeometry(): void {
    if (!this.arrowTipAttr || !this.arrowDirAttr || !this.arrowScaleAttr || this.linkRefs.length === 0) {
      return;
    }
    for (let i = 0; i < this.linkRefs.length; i++) {
      this.updateSingleArrowGeometry(i);
    }
    this.arrowTipAttr.needsUpdate = true;
    this.arrowDirAttr.needsUpdate = true;
    this.arrowScaleAttr.needsUpdate = true;
  }

  private updateVisualColors(): void {
    const focus = this.callbacks.getFocusState();
    const activeId = focus.activeNodeId;
    this.lastHighlightedIndex = activeId !== null ? (this.nodeIndexById.get(activeId) ?? -1) : -1;

    if (this.nodeColorAttr && this.nodeHighlightAttr) {
      const colArr = this.nodeColorAttr.array as Float32Array;
      const hlArr = this.nodeHighlightAttr.array as Float32Array;
      for (let i = 0; i < this.nodes.length; i++) {
        const node = this.nodes[i];
        this.writeCachedRgba(this.callbacks.getEffectiveNodeColor(node), colArr, i * 4);
        hlArr[i] = i === this.lastHighlightedIndex ? 1 : 0;
      }
      this.nodeColorAttr.needsUpdate = true;
      this.nodeHighlightAttr.needsUpdate = true;
    }

    if (this.linkColorAttr && this.linkRefs.length > 0) {
      const colArr = this.linkColorAttr.array as Float32Array;
      const scratch = new Float32Array(4);
      for (let i = 0; i < this.linkRefs.length; i++) {
        const link = this.links[i];
        this.writeCachedRgba(this.callbacks.getEffectiveLinkColor(link), scratch, 0);
        const startVert = this.linkVertexOffsets[i];
        const vertCount = this.linkSegmentCounts[i] * 2;
        for (let v = 0; v < vertCount; v++) {
          const cOff = (startVert + v) * 4;
          colArr[cOff] = scratch[0];
          colArr[cOff + 1] = scratch[1];
          colArr[cOff + 2] = scratch[2];
          colArr[cOff + 3] = scratch[3];
        }
      }
      this.linkColorAttr.needsUpdate = true;
    }

    if (this.arrowColorAttr && this.linkRefs.length > 0) {
      const colArr = this.arrowColorAttr.array as Float32Array;
      for (let i = 0; i < this.linkRefs.length; i++) {
        this.writeCachedRgba(this.callbacks.getEffectiveArrowColor(this.links[i]), colArr, i * 4);
      }
      this.arrowColorAttr.needsUpdate = true;
    }
  }

  private rebuildSpatialIndex(): void {
    const cellSize = this.nodes.length > 5000 ? 48 : 32;
    this.spatialGrid.rebuild(this.positions, this.radii, this.nodes.length, cellSize);
  }

  private requestRender(): void {
    if (this.destroyed) return;
    this.needsRender = true;
    if (this.rafId !== null) return;

    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame((now) => this.renderTick(now));
    } else {
      this.renderTick(Date.now());
    }
  }

  private renderTick(now: number): void {
    this.rafId = null;
    if (this.destroyed) return;

    // Live DPR check (in case window moved across displays)
    const nextDpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    if (nextDpr !== this.dpr) {
      this.dpr = nextDpr;
      this.renderer.setPixelRatio(nextDpr);
      this.renderer.setSize(this.width, this.height, false);
      this.overlayLayer.resize(this.width, this.height, nextDpr);
      this.needsRender = true;
    }

    // Advance smooth zoomToFit animation if active
    let animActive = false;
    if (this.zoomAnim) {
      const elapsed = now - this.zoomAnim.startTime;
      const t = Math.max(0, Math.min(1, elapsed / this.zoomAnim.durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      this.panX = this.zoomAnim.fromX + (this.zoomAnim.toX - this.zoomAnim.fromX) * eased;
      this.panY = this.zoomAnim.fromY + (this.zoomAnim.toY - this.zoomAnim.fromY) * eased;
      this.zoom = this.zoomAnim.fromZoom + (this.zoomAnim.toZoom - this.zoomAnim.fromZoom) * eased;
      this.updateCameraProjection();
      this.needsRender = true;
      if (t >= 1) {
        this.zoomAnim = null;
      } else {
        animActive = true;
      }
    }

    if (this.needsRender) {
      this.needsRender = false;
      this.updateCameraProjection();
      this.renderer.render(this.scene, this.camera);
      this.renderLabelsOverlay();
    }

    if (animActive) {
      this.requestRender();
    }
  }

  private renderLabelsOverlay(): void {
    const flags = this.callbacks.getVisualFlags();
    const focus = this.callbacks.getFocusState();
    const hasFocus = focus.activeNodeId !== null;
    const showNodes = flags.showNodeLabels || hasFocus;
    const showEdges =
      (flags.showEdgeLabels && this.zoom >= flags.edgeLabelZoomThreshold)
      || (hasFocus && focus.highlightedLinkIds.size > 0);

    if (!showNodes && !showEdges) {
      this.overlayLayer.clear();
      return;
    }

    const halfW = (this.width * 0.5) / this.zoom;
    const halfH = (this.height * 0.5) / this.zoom;
    const padWorld = 64 / this.zoom;
    const minX = this.panX - halfW - padWorld;
    const maxX = this.panX + halfW + padWorld;
    const minY = this.panY - halfH - padWorld;
    const maxY = this.panY + halfH + padWorld;

    const isZoomedOut = this.zoom < flags.labelZoomThreshold;

    // Collect viewport-culled candidate nodes ordered by hubRank
    let candidateNodes: readonly VisualizerNode[];
    if (isZoomedOut || hasFocus || this.nodes.length <= 2000) {
      candidateNodes = this.nodesByHubRank;
    } else {
      // On large zoomed-in graphs, use SpatialGrid2D range query instead of scanning all nodes
      this.spatialGrid.queryRect(minX, minY, maxX, maxY, this.visibleIndicesScratch);
      const visible: VisualizerNode[] = new Array(this.visibleIndicesScratch.length);
      for (let i = 0; i < this.visibleIndicesScratch.length; i++) {
        visible[i] = this.nodes[this.visibleIndicesScratch[i]];
      }
      visible.sort((a, b) => a.hubRank - b.hubRank);
      candidateNodes = visible;
    }

    const maxNodeLabels = isZoomedOut ? flags.maxHubLabelsZoomedOut : 250;
    const maxEdgeLabels = 120;

    const projectNode = (node: VisualizerNode): ProjectedPoint | null => {
      const x = node.x;
      const y = node.y;
      if (typeof x !== 'number' || typeof y !== 'number') return null;
      if (x < minX || x > maxX || y < minY || y > maxY) return null;
      return this.worldToScreen(x, y);
    };

    const projectLink = (link: VisualizerLink): ProjectedEdge | null => {
      const start = typeof link.source === 'string' ? this.nodeById.get(link.source) : link.source;
      const end = typeof link.target === 'string' ? this.nodeById.get(link.target) : link.target;
      if (
        !start || !end
        || typeof start.x !== 'number' || typeof start.y !== 'number'
        || typeof end.x !== 'number' || typeof end.y !== 'number'
      ) {
        return null;
      }

      let midX: number;
      let midY: number;
      let screenLength = 0;
      if (start.id === end.id) {
        const loopR = (link.curvature || 0.4) * 32;
        midX = start.x;
        midY = start.y + loopR * 2;
      } else {
        if (Math.abs(link.curvature) > 1e-4) {
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          const cpX = (start.x + end.x) * 0.5 - dy * link.curvature;
          const cpY = (start.y + end.y) * 0.5 + dx * link.curvature;
          midX = 0.25 * start.x + 0.5 * cpX + 0.25 * end.x;
          midY = 0.25 * start.y + 0.5 * cpY + 0.25 * end.y;
        } else {
          midX = (start.x + end.x) * 0.5;
          midY = (start.y + end.y) * 0.5;
        }
        screenLength = Math.hypot(end.x - start.x, end.y - start.y) * this.zoom;
      }

      if (midX < minX || midX > maxX || midY < minY || midY > maxY) return null;
      const projected = this.worldToScreen(midX, midY);
      return { midX: projected.x, midY: projected.y, screenLength };
    };

    this.overlayLayer.render(this.collisionGrid, this.textWidthCache, {
      nodesByHubRank: candidateNodes,
      links: this.links,
      nodeById: this.nodeById,
      focus,
      showNodeLabels: flags.showNodeLabels,
      showEdgeLabels: flags.showEdgeLabels && this.zoom >= flags.edgeLabelZoomThreshold,
      maxNodeLabels,
      maxEdgeLabels,
      themeTokens: this.callbacks.getThemeTokens(),
      fontFamily: LABEL_FONT_FAMILY,
      getNodeLabel: this.callbacks.getFormattedNodeLabel,
      getEdgeLabel: this.callbacks.getFormattedEdgeLabel,
      getNodeColor: this.callbacks.getNodeColor,
      projectNode,
      projectLink,
      nodeOffsetY: (node) => this.callbacks.getNodeRadius(node) * this.zoom + 3,
    });
  }

  private getLocalPointerCoords(ev: { clientX: number; clientY: number }): { sx: number; sy: number } {
    const rect = this.renderer.domElement.getBoundingClientRect?.();
    if (!rect) {
      return { sx: ev.clientX, sy: ev.clientY };
    }
    return {
      sx: ev.clientX - rect.left,
      sy: ev.clientY - rect.top,
    };
  }

  private handleWheel(ev: WheelEvent): void {
    ev.preventDefault();
    this.zoomAnim = null;

    const { sx, sy } = this.getLocalPointerCoords(ev);
    const before = this.screenToWorld(sx, sy);
    const factor = Math.exp(-ev.deltaY * 0.0015);
    const nextZoom = Math.max(0.04, Math.min(24, this.zoom * factor));
    if (nextZoom === this.zoom) return;

    this.zoom = nextZoom;
    // Keep world point under cursor anchored
    this.panX = before.x - (sx - this.width * 0.5) / this.zoom;
    this.panY = before.y + (sy - this.height * 0.5) / this.zoom;
    this.requestRender();
  }

  private releaseCapturedPointer(pointerId?: number): void {
    const idToRelease = pointerId ?? this.capturedPointerId;
    if (idToRelease !== null) {
      try {
        this.renderer.domElement.releasePointerCapture?.(idToRelease);
      } catch {
        // Ignore if capture was already released
      }
      if (this.capturedPointerId === idToRelease) {
        this.capturedPointerId = null;
      }
    }
  }

  private handlePointerDown(ev: PointerEvent): void {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    this.zoomAnim = null;

    const { sx, sy } = this.getLocalPointerCoords(ev);
    const pointerId = typeof ev.pointerId === 'number' ? ev.pointerId : 0;
    this.activePointers.set(pointerId, { sx, sy });

    // Two-finger touch pinch-to-zoom mode
    if (this.activePointers.size === 2) {
      if (this.dragNodeIdx >= 0 && this.dragMoved) {
        this.layout.unpinNode(this.dragNodeIdx);
      }
      this.dragNodeIdx = -1;
      this.isPanning = false;
      this.dragMoved = false;
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
      this.lastPinchMid = {
        sx: (pts[0].sx + pts[1].sx) * 0.5,
        sy: (pts[0].sy + pts[1].sy) * 0.5,
      };
      this.hideTooltip();
      return;
    }

    this.pointerDownX = sx;
    this.pointerDownY = sy;
    this.lastPointerX = sx;
    this.lastPointerY = sy;
    this.dragMoved = false;

    try {
      this.renderer.domElement.setPointerCapture?.(pointerId);
      this.capturedPointerId = pointerId;
    } catch {
      // Ignore synthetic events without active pointer capture
    }

    const world = this.screenToWorld(sx, sy);
    const hitPad = Math.max(2, 6 / this.zoom);
    const nodeIdx = this.spatialGrid.findNodeAt(world.x, world.y, hitPad);
    if (nodeIdx >= 0) {
      this.dragNodeIdx = nodeIdx;
      this.isPanning = false;
    } else {
      this.dragNodeIdx = -1;
      this.isPanning = true;
    }
  }

  private handlePointerMove(ev: PointerEvent): void {
    const { sx, sy } = this.getLocalPointerCoords(ev);
    const pointerId = typeof ev.pointerId === 'number' ? ev.pointerId : 0;
    if (this.activePointers.has(pointerId)) {
      this.activePointers.set(pointerId, { sx, sy });
    }

    // Two-finger pinch zoom & pan
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
      const mid = {
        sx: (pts[0].sx + pts[1].sx) * 0.5,
        sy: (pts[0].sy + pts[1].sy) * 0.5,
      };
      if (this.lastPinchDist && this.lastPinchDist > 1 && this.lastPinchMid) {
        const before = this.screenToWorld(this.lastPinchMid.sx, this.lastPinchMid.sy);
        const scaleFactor = dist / this.lastPinchDist;
        this.zoom = Math.max(0.04, Math.min(24, this.zoom * scaleFactor));
        this.panX = before.x - (mid.sx - this.width * 0.5) / this.zoom;
        this.panY = before.y + (mid.sy - this.height * 0.5) / this.zoom;
        this.requestRender();
      }
      this.lastPinchDist = dist;
      this.lastPinchMid = mid;
      return;
    }

    const dx = sx - this.lastPointerX;
    const dy = sy - this.lastPointerY;
    this.lastPointerX = sx;
    this.lastPointerY = sy;

    if (this.dragNodeIdx >= 0) {
      if (!this.dragMoved && Math.hypot(sx - this.pointerDownX, sy - this.pointerDownY) > 3) {
        this.dragMoved = true;
      }
      if (this.dragMoved) {
        const world = this.screenToWorld(sx, sy);
        const idx = this.dragNodeIdx;
        this.positions[idx * 2] = world.x;
        this.positions[idx * 2 + 1] = world.y;
        this.nodes[idx].x = world.x;
        this.nodes[idx].y = world.y;
        if (this.nodeCenterAttr) {
          const arr = this.nodeCenterAttr.array as Float32Array;
          arr[idx * 2] = world.x;
          arr[idx * 2 + 1] = world.y;
          this.nodeCenterAttr.needsUpdate = true;
        }
        // O(deg) incremental edge & arrow update instead of rebuilding all links/spatial grid
        const incident = this.incidentLinkIndices[idx];
        if (incident && incident.length > 0) {
          for (let i = 0; i < incident.length; i++) {
            const linkIdx = incident[i];
            this.updateSingleLinkGeometry(linkIdx);
            this.updateSingleArrowGeometry(linkIdx);
          }
          if (this.linkPosAttr) this.linkPosAttr.needsUpdate = true;
          if (this.arrowTipAttr) this.arrowTipAttr.needsUpdate = true;
          if (this.arrowDirAttr) this.arrowDirAttr.needsUpdate = true;
          if (this.arrowScaleAttr) this.arrowScaleAttr.needsUpdate = true;
        }
        this.layout.pinNode(idx, world.x, world.y);
        this.hideTooltip();
        this.requestRender();
      }
      return;
    }

    if (this.isPanning) {
      if (!this.dragMoved && Math.hypot(sx - this.pointerDownX, sy - this.pointerDownY) > 3) {
        this.dragMoved = true;
      }
      this.panX -= dx / this.zoom;
      this.panY += dy / this.zoom;
      this.hideTooltip();
      this.requestRender();
      return;
    }

    // Hover picking
    const world = this.screenToWorld(sx, sy);
    const hitPad = Math.max(2, 6 / this.zoom);
    const nodeIdx = this.spatialGrid.findNodeAt(world.x, world.y, hitPad);

    if (nodeIdx !== this.hoveredNodeIdx) {
      this.hoveredNodeIdx = nodeIdx;
      this.hoveredLinkIdx = -1;
      this.callbacks.onNodeHover(nodeIdx >= 0 ? this.nodes[nodeIdx] : null);
    }

    const flags = this.callbacks.getVisualFlags();
    if (nodeIdx >= 0) {
      this.renderer.domElement.style.cursor = 'pointer';
      if (flags.showTooltips) {
        this.showTooltip(this.callbacks.buildNodeTooltip(this.nodes[nodeIdx]), sx, sy);
      }
      return;
    }

    // Check link hover only for moderate edge counts so 50k-edge hover stays 60fps
    let linkIdx = -1;
    if (flags.showTooltips && this.linkRefs.length > 0 && this.linkRefs.length <= 8000) {
      linkIdx = this.spatialGrid.findLinkAt(world.x, world.y, Math.max(3, 6 / this.zoom), this.linkRefs);
    }
    this.hoveredLinkIdx = linkIdx;

    if (linkIdx >= 0) {
      this.renderer.domElement.style.cursor = 'pointer';
      this.showTooltip(this.callbacks.buildLinkTooltip(this.links[linkIdx]), sx, sy);
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      this.hideTooltip();
    }
  }

  private handlePointerUp(ev: PointerEvent): void {
    const { sx, sy } = this.getLocalPointerCoords(ev);
    const pointerId = typeof ev.pointerId === 'number' ? ev.pointerId : 0;
    this.activePointers.delete(pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
      this.lastPinchMid = null;
    }
    this.releaseCapturedPointer(pointerId);

    if (this.dragNodeIdx >= 0) {
      const idx = this.dragNodeIdx;
      this.dragNodeIdx = -1;
      if (this.dragMoved) {
        this.layout.unpinNode(idx);
        this.rebuildSpatialIndex();
      } else if (idx < this.nodes.length) {
        this.callbacks.onNodeClick(this.nodes[idx]);
      }
      this.dragMoved = false;
      return;
    }

    if (this.isPanning) {
      this.isPanning = false;
      if (!this.dragMoved) {
        const world = this.screenToWorld(sx, sy);
        const linkIdx = this.linkRefs.length <= 15000
          ? this.spatialGrid.findLinkAt(world.x, world.y, Math.max(3, 7 / this.zoom), this.linkRefs)
          : -1;
        if (linkIdx >= 0) {
          this.callbacks.onLinkClick(this.links[linkIdx]);
        } else {
          this.callbacks.onBackgroundClick();
        }
      }
      this.dragMoved = false;
    }
  }

  private handlePointerCancel(ev: PointerEvent): void {
    const pointerId = typeof ev.pointerId === 'number' ? ev.pointerId : 0;
    this.activePointers.delete(pointerId);
    this.lastPinchDist = null;
    this.lastPinchMid = null;
    this.releaseCapturedPointer(pointerId);

    if (this.dragNodeIdx >= 0 && this.dragMoved) {
      this.layout.unpinNode(this.dragNodeIdx);
      this.rebuildSpatialIndex();
    }
    this.dragNodeIdx = -1;
    this.isPanning = false;
    this.dragMoved = false;
    this.hideTooltip();
  }

  private handlePointerLeave(): void {
    // When pointer capture is active during a drag or pan, leaving the canvas
    // bounds must not cancel the active gesture.
    if (this.capturedPointerId !== null && (this.dragNodeIdx >= 0 || this.isPanning)) {
      return;
    }
    if (this.dragNodeIdx >= 0 && this.dragMoved) {
      this.layout.unpinNode(this.dragNodeIdx);
      this.rebuildSpatialIndex();
    }
    this.dragNodeIdx = -1;
    this.isPanning = false;
    this.dragMoved = false;
    if (this.hoveredNodeIdx >= 0) {
      this.hoveredNodeIdx = -1;
      this.callbacks.onNodeHover(null);
    }
    this.hoveredLinkIdx = -1;
    this.hideTooltip();
  }

  private showTooltip(html: string, sx: number, sy: number): void {
    this.tooltipEl.innerHTML = html;
    this.tooltipEl.style.display = 'block';
    const offset = 12;
    const tipW = this.tooltipEl.offsetWidth || 180;
    const tipH = this.tooltipEl.offsetHeight || 60;
    const left = sx + offset + tipW > this.width ? Math.max(4, sx - tipW - offset) : sx + offset;
    const top = sy + offset + tipH > this.height ? Math.max(4, sy - tipH - offset) : sy + offset;
    this.tooltipEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  private hideTooltip(): void {
    this.tooltipEl.style.display = 'none';
  }
}
