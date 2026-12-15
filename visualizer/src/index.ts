import {
  extractGraphData,
  enrichGraphMetrics,
  isVisualizerEdgeData,
  isVisualizerNodeData,
} from './extractGraphData';
import {
  EMPTY_FOCUS_NEIGHBORHOOD,
  computeFocusNeighborhood,
  type FocusNeighborhood,
} from './focusState';
import {
  DEFAULT_MAX_LABEL_LENGTH,
  LabelCollisionGrid,
  TextWidthCache,
  formatEdgeLabel,
  formatNodeLabel,
  resolveRawNodeDisplayLabel,
  truncateLabel,
  type CanvasTextMeasureContext,
  type FormattedLabel,
} from './labelEngine';
import {
  createBarnesHut2DEngine,
  type BarnesHut2DEngine,
  type BarnesHut2DParams,
} from './layout/barnesHut2D';
import {
  ForceLayoutController,
  buildForceLayoutWorkerSource,
  type ForceLayoutCallbacks,
  type ForceLayoutUpdate,
} from './layout/forceLayoutWorker';
import {
  SpatialGrid2D,
  pointToSegmentDistSq,
  type LinkGeometryRef,
} from './layout/spatialIndex';
import {
  OverlayLabelLayer,
  multiplyMat4ColumnMajor,
  projectWorld3DToScreen,
  renderOverlayLabelsToContext,
  type Camera3DLike,
  type OverlayCanvasContextLike,
  type OverlayRenderParams,
  type ProjectedEdge,
  type ProjectedPoint,
} from './overlayLabels';
import { computePhysicsPreset, type GraphSizeTier, type PhysicsPreset } from './physicsPresets';
import {
  WebGL2DRenderer,
  parseCssColorToRgba,
  type ThreeModuleLike,
  type WebGL2DRendererCallbacks,
} from './renderers/WebGL2DRenderer';
import {
  DARK_THEME_TOKENS,
  LIGHT_THEME_TOKENS,
  NODE_COLOR_PALETTE,
  getContrastTextColor,
  getThemeTokens,
  hexToRgba,
  resolveThemeMode,
} from './theme';
import type {
  CypherVisualizerResult,
  ResolvedThemeMode,
  ResolvedVisualizerOptions,
  VisualizerEdgeData,
  VisualizerForceEngine,
  VisualizerGraphData,
  VisualizerLink,
  VisualizerMode,
  VisualizerNode,
  VisualizerNodeData,
  VisualizerOptions,
  VisualizerPerformanceMode,
  VisualizerStats,
  VisualizerThemeMode,
  VisualizerThemeTokens,
} from './types';

export {
  extractGraphData,
  enrichGraphMetrics,
  isVisualizerEdgeData,
  isVisualizerNodeData,
  EMPTY_FOCUS_NEIGHBORHOOD,
  computeFocusNeighborhood,
  DEFAULT_MAX_LABEL_LENGTH,
  LabelCollisionGrid,
  TextWidthCache,
  formatEdgeLabel,
  formatNodeLabel,
  resolveRawNodeDisplayLabel,
  truncateLabel,
  createBarnesHut2DEngine,
  ForceLayoutController,
  buildForceLayoutWorkerSource,
  SpatialGrid2D,
  pointToSegmentDistSq,
  OverlayLabelLayer,
  multiplyMat4ColumnMajor,
  projectWorld3DToScreen,
  renderOverlayLabelsToContext,
  computePhysicsPreset,
  WebGL2DRenderer,
  parseCssColorToRgba,
  NODE_COLOR_PALETTE,
  LIGHT_THEME_TOKENS,
  DARK_THEME_TOKENS,
  getContrastTextColor,
  getThemeTokens,
  hexToRgba,
  resolveThemeMode,
  type FocusNeighborhood,
  type CanvasTextMeasureContext,
  type FormattedLabel,
  type BarnesHut2DEngine,
  type BarnesHut2DParams,
  type ForceLayoutCallbacks,
  type ForceLayoutUpdate,
  type LinkGeometryRef,
  type Camera3DLike,
  type OverlayCanvasContextLike,
  type OverlayRenderParams,
  type ProjectedEdge,
  type ProjectedPoint,
  type GraphSizeTier,
  type PhysicsPreset,
  type ThreeModuleLike,
  type WebGL2DRendererCallbacks,
  type CypherVisualizerResult,
  type ResolvedThemeMode,
  type ResolvedVisualizerOptions,
  type VisualizerEdgeData,
  type VisualizerForceEngine,
  type VisualizerGraphData,
  type VisualizerLink,
  type VisualizerMode,
  type VisualizerNode,
  type VisualizerNodeData,
  type VisualizerOptions,
  type VisualizerPerformanceMode,
  type VisualizerStats,
  type VisualizerThemeMode,
  type VisualizerThemeTokens,
};

interface Position3D {
  x: number;
  y: number;
  z: number;
}

interface ForceControl {
  strength?: (value: number) => ForceControl;
  distanceMax?: (value: number) => ForceControl;
  theta?: (value: number) => ForceControl;
  distance?: (value: number) => ForceControl;
}

interface InternalLink extends VisualizerLink {
  __curve?: { getPoint(t: number): Position3D } | null;
}

interface Graph3DInstance {
  width(value: number): Graph3DInstance;
  height(value: number): Graph3DInstance;
  backgroundColor?(color: string): Graph3DInstance;
  nodeRelSize?(size: number): Graph3DInstance;
  nodeVal?(callback: (node: VisualizerNode) => number): Graph3DInstance;
  nodeColor(callback: (node: VisualizerNode) => string): Graph3DInstance;
  nodeLabel(callback: (node: VisualizerNode) => string | null): Graph3DInstance;
  linkColor?(callback: (link: VisualizerLink) => string): Graph3DInstance;
  linkOpacity?(opacity: number): Graph3DInstance;
  linkLabel(callback: (link: VisualizerLink) => string | null): Graph3DInstance;
  linkCurvature?(callback: (link: VisualizerLink) => number): Graph3DInstance;
  onNodeClick(callback: (node: VisualizerNode) => void): Graph3DInstance;
  onNodeHover?(callback: (node: VisualizerNode | null, prevNode?: VisualizerNode | null) => void): Graph3DInstance;
  onNodeDrag?(callback: (node: VisualizerNode) => void): Graph3DInstance;
  onNodeDragEnd?(callback: (node: VisualizerNode) => void): Graph3DInstance;
  onLinkClick(callback: (link: VisualizerLink) => void): Graph3DInstance;
  onBackgroundClick?(callback: () => void): Graph3DInstance;
  onEngineTick?(callback: () => void): Graph3DInstance;
  graphData(data: { nodes: VisualizerNode[]; links: VisualizerLink[] }): Graph3DInstance;
  warmupTicks?(ticks: number): Graph3DInstance;
  cooldownTicks?(ticks: number): Graph3DInstance;
  cooldownTime?(ms: number): Graph3DInstance;
  d3AlphaDecay?(decay: number): Graph3DInstance;
  d3VelocityDecay?(decay: number): Graph3DInstance;
  d3Force?(name: string): ForceControl | undefined;
  d3ReheatSimulation?(): Graph3DInstance;
  forceEngine?(engine: 'd3' | 'ngraph'): Graph3DInstance;
  nodeResolution?(resolution: number): Graph3DInstance;
  linkDirectionalArrowLength?(length: number): Graph3DInstance;
  linkDirectionalArrowRelPos?(position: number): Graph3DInstance;
  linkDirectionalArrowColor?(callback: (link: VisualizerLink) => string): Graph3DInstance;
  linkDirectionalArrowResolution?(resolution: number): Graph3DInstance;
  graph2ScreenCoords?(x: number, y: number, z?: number): { x: number; y: number };
  camera?(): Camera3DLike | undefined;
  zoomToFit?(durationMs?: number, padding?: number): Graph3DInstance;
  refresh?(): Graph3DInstance;
  _destructor?(): void;
}

type ForceGraph3DFactory = (
  config?: { rendererConfig?: { antialias?: boolean; powerPreference?: string } },
) => (container: HTMLElement) => Graph3DInstance;

const LABEL_FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const NODE_REL_SIZE = 4;

const DEFAULT_OPTIONS: ResolvedVisualizerOptions = {
  mode: '2d',
  theme: 'auto',
  showArrows: false,
  showTooltips: true,
  showNodeLabels: false,
  showEdgeLabels: false,
  nodeSizeByDegree: true,
  focusOnHover: true,
  maxLabelLength: DEFAULT_MAX_LABEL_LENGTH,
  labelZoomThreshold: 0.65,
  edgeLabelZoomThreshold: 1.1,
  forceEngine: 'auto',
  performanceMode: 'auto',
};

const CLEARABLE_OPTIONAL_KEYS = new Set<keyof VisualizerOptions>([
  'nodeLabelFormatter',
  'edgeLabelFormatter',
  'onNodeClick',
  'onLinkClick',
  'onSelectionChange',
]);

function mergeOptions(
  base: ResolvedVisualizerOptions,
  patch: Partial<VisualizerOptions>,
): ResolvedVisualizerOptions {
  const next: ResolvedVisualizerOptions = { ...base };
  const target = next as unknown as Record<string, unknown>;
  for (const key of Object.keys(patch) as Array<keyof VisualizerOptions>) {
    const value = patch[key];
    if (value !== undefined || CLEARABLE_OPTIONAL_KEYS.has(key)) {
      target[key] = value;
    }
  }
  return next;
}

function didPhysicsPresetChange(prev: PhysicsPreset, next: PhysicsPreset): boolean {
  return prev.tier !== next.tier
    || prev.warmupTicks !== next.warmupTicks
    || prev.cooldownTicks !== next.cooldownTicks
    || prev.cooldownTime !== next.cooldownTime
    || prev.d3AlphaDecay !== next.d3AlphaDecay
    || prev.d3VelocityDecay !== next.d3VelocityDecay
    || prev.chargeStrength !== next.chargeStrength
    || prev.chargeDistanceMax !== next.chargeDistanceMax
    || prev.chargeTheta !== next.chargeTheta
    || prev.linkDistance !== next.linkDistance
    || prev.forceEngine3D !== next.forceEngine3D
    || prev.nodeResolution3D !== next.nodeResolution3D
    || prev.arrowResolution3D !== next.arrowResolution3D
    || prev.antialias3D !== next.antialias3D;
}

function resolveDefault<T>(module: unknown): T {
  if (typeof module === 'object' && module !== null && 'default' in module) {
    const candidate = module as { default?: unknown };
    if (candidate.default) return candidate.default as T;
  }
  return module as T;
}

export class CypherVisualizer {
  private readonly container: HTMLElement;
  private options: ResolvedVisualizerOptions;
  private themeTokens: VisualizerThemeTokens;
  private webgl2D: WebGL2DRenderer | null = null;
  private graph3D: Graph3DInstance | null = null;
  private overlayLayer: OverlayLabelLayer | null = null;
  private currentData: VisualizerGraphData | null = null;
  private nodesByHubRank: VisualizerNode[] = [];
  private readonly nodeById = new Map<string, VisualizerNode>();
  private pendingData: VisualizerGraphData | null = null;
  private lastCypherResult: CypherVisualizerResult | null | undefined = null;
  private currentPreset: PhysicsPreset;

  private hoveredNodeId: string | null = null;
  private selectedNodeId: string | null = null;
  private focusState: FocusNeighborhood = EMPTY_FOCUS_NEIGHBORHOOD;
  private hasMaterialFocusDimming = false;

  private readonly labelColorMap = new Map<string, string>();
  private nextColorIndex = 0;

  private readonly collisionGrid = new LabelCollisionGrid(64);
  private readonly textWidthCache = new TextWidthCache(10_000);
  private readonly nodeLabelCache = new Map<string, FormattedLabel>();
  private readonly edgeLabelCache = new Map<string, FormattedLabel>();

  private resizeObserver: ResizeObserver | null = null;
  private resizeRafId: number | null = null;
  private pendingSize: { width: number; height: number } | null = null;
  private lastWidth = 0;
  private lastHeight = 0;

  private themeObserver: MutationObserver | null = null;
  private colorSchemeMedia: MediaQueryList | null = null;
  private colorSchemeListener: (() => void) | null = null;

  private overlay3DRafId: number | null = null;
  private overlay3DDirty = true;
  private hasLastCameraState = false;
  private lastCamPx = 0;
  private lastCamPy = 0;
  private lastCamPz = 0;
  private lastCamQx = 0;
  private lastCamQy = 0;
  private lastCamQz = 0;
  private lastCamQw = 0;
  private readonly projViewMatrix = new Float64Array(16);

  private initToken = 0;
  private destroyed = false;

  constructor(container: HTMLElement, options: VisualizerOptions = {}) {
    if (typeof window === 'undefined') {
      throw new Error('CypherVisualizer can only be used in a browser environment.');
    }

    this.container = container;
    this.options = mergeOptions(DEFAULT_OPTIONS, options);
    this.themeTokens = getThemeTokens(resolveThemeMode(this.options.theme, this.container));
    this.currentPreset = computePhysicsPreset(
      0,
      0,
      this.options.performanceMode,
      this.options.forceEngine,
    );

    this.syncThemeWatchers();
    this.launchInitGraph();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const width = Math.round(entry.contentRect.width);
          const height = Math.round(entry.contentRect.height);
          if (width > 0 && height > 0) {
            this.scheduleResize(width, height);
          }
        }
      });
      this.resizeObserver.observe(this.container);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.initToken++;

    if (this.resizeRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }
    this.pendingSize = null;

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.disposeThemeWatchers();
    this.disposeActiveRenderer();

    this.currentData = null;
    this.nodesByHubRank = [];
    this.nodeById.clear();
    this.pendingData = null;
    this.hoveredNodeId = null;
    this.selectedNodeId = null;
    this.focusState = EMPTY_FOCUS_NEIGHBORHOOD;
    this.hasMaterialFocusDimming = false;
    this.nodeLabelCache.clear();
    this.edgeLabelCache.clear();
    this.textWidthCache.clear();
  }

  public setMode(mode: VisualizerMode): void {
    if (this.destroyed || this.options.mode === mode) return;
    this.options.mode = mode;
    this.reinitWithCurrentData();
  }

  public clearSelection(): void {
    if (this.destroyed || this.selectedNodeId === null) return;
    this.setSelectedNodeId(null);
    this.refreshFocusState();
  }

  public getStats(): VisualizerStats {
    const activeData = this.currentData ?? this.pendingData;
    return {
      nodes: activeData?.nodes.length ?? 0,
      links: activeData?.links.length ?? 0,
    };
  }

  public updateOptions(partial: Partial<VisualizerOptions>): void {
    if (this.destroyed) return;

    const prevMode = this.options.mode;
    const prevThemeOption = this.options.theme;
    const prevPreset = this.currentPreset;
    const prevPerformanceMode = this.options.performanceMode;
    const prevForceEngine = this.options.forceEngine;
    const prevFocusOnHover = this.options.focusOnHover;
    const prevNodeSizeByDegree = this.options.nodeSizeByDegree;
    const prevShowArrows = this.options.showArrows;
    const prevShowTooltips = this.options.showTooltips;
    const prevResolvedTheme = this.themeTokens.mode;

    const formatterChanged =
      (partial.maxLabelLength !== undefined && partial.maxLabelLength !== this.options.maxLabelLength)
      || 'nodeLabelFormatter' in partial
      || 'edgeLabelFormatter' in partial;

    const { mode: nextMode, ...rest } = partial;
    this.options = mergeOptions(this.options, rest);
    this.options.mode = prevMode;

    if (this.options.theme !== prevThemeOption) {
      this.syncThemeWatchers();
    }
    this.themeTokens = getThemeTokens(resolveThemeMode(this.options.theme, this.container));

    if (formatterChanged) {
      this.rebuildFormattedLabelCaches();
    }

    if (this.options.focusOnHover !== prevFocusOnHover) {
      if (!this.options.focusOnHover && this.selectedNodeId !== null) {
        this.setSelectedNodeId(null);
      }
      this.focusState = computeFocusNeighborhood(
        this.hoveredNodeId,
        this.selectedNodeId,
        this.currentData,
        this.options.focusOnHover,
      );
      if (!this.options.focusOnHover) {
        this.hasMaterialFocusDimming = false;
      }
    }

    const activeData = this.currentData ?? this.pendingData;
    const nextPreset = computePhysicsPreset(
      activeData?.nodes.length ?? 0,
      activeData?.links.length ?? 0,
      this.options.performanceMode,
      this.options.forceEngine,
    );
    this.currentPreset = nextPreset;
    this.overlay3DDirty = true;

    if (nextMode && nextMode !== prevMode) {
      this.setMode(nextMode);
      return;
    }

    const physicsChanged =
      this.options.performanceMode !== prevPerformanceMode
      || this.options.forceEngine !== prevForceEngine
      || didPhysicsPresetChange(prevPreset, nextPreset);

    if (this.webgl2D) {
      if (physicsChanged) {
        this.webgl2D.updatePhysics(nextPreset, true);
      }
      this.webgl2D.refreshVisuals(this.options.nodeSizeByDegree !== prevNodeSizeByDegree);
      return;
    }

    if (!this.graph3D) return;

    if (
      prevPreset.antialias3D !== nextPreset.antialias3D
      || prevPreset.forceEngine3D !== nextPreset.forceEngine3D
    ) {
      this.reinitWithCurrentData();
      return;
    }

    if (physicsChanged) {
      this.applyPhysicsPresetTo3D(this.graph3D, nextPreset);
    }

    const requires3DSceneRefresh =
      this.themeTokens.mode !== prevResolvedTheme
      || this.options.nodeSizeByDegree !== prevNodeSizeByDegree
      || this.options.showArrows !== prevShowArrows
      || this.options.showTooltips !== prevShowTooltips
      || this.options.focusOnHover !== prevFocusOnHover
      || prevPreset.autoSuppressArrows !== nextPreset.autoSuppressArrows
      || physicsChanged;

    if (requires3DSceneRefresh) {
      this.applyVisualOptionsTo3D(this.graph3D, false);
    }

    if (physicsChanged) {
      this.graph3D.d3ReheatSimulation?.();
    }
  }

  public zoomToFit(durationMs: number = 400, padding: number = 48): void {
    if (this.destroyed) return;
    if (this.webgl2D) {
      this.webgl2D.zoomToFit(durationMs, padding);
      return;
    }
    if (this.graph3D) {
      this.graph3D.zoomToFit?.(durationMs, padding);
      this.overlay3DDirty = true;
    }
  }

  public render(cypherResult: CypherVisualizerResult | null | undefined): void {
    if (this.destroyed) return;
    this.lastCypherResult = cypherResult;

    if (!cypherResult || !cypherResult.rows) {
      const empty = extractGraphData([]);
      this.applyGraphData(empty);
      return;
    }

    const freshData = this.extractGraphData(cypherResult.rows);
    this.applyGraphData(freshData);
  }

  public extractGraphData(
    rows: ReadonlyArray<Readonly<Record<string, unknown>>>,
  ): VisualizerGraphData {
    return extractGraphData(rows);
  }

  private syncThemeWatchers(): void {
    this.disposeThemeWatchers();
    if (this.destroyed || this.options.theme !== 'auto') return;

    const handleAutoChange = () => {
      if (this.destroyed || this.options.theme !== 'auto') return;
      const nextMode = resolveThemeMode('auto', this.container);
      if (nextMode === this.themeTokens.mode) return;
      this.themeTokens = getThemeTokens(nextMode);
      this.overlay3DDirty = true;
      if (this.webgl2D) {
        this.webgl2D.refreshVisuals(false);
      } else if (this.graph3D) {
        this.applyVisualOptionsTo3D(this.graph3D, false);
      }
    };

    if (
      typeof MutationObserver !== 'undefined'
      && typeof document !== 'undefined'
      && document.documentElement
    ) {
      this.themeObserver = new MutationObserver(handleAutoChange);
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      this.colorSchemeMedia = media;
      this.colorSchemeListener = handleAutoChange;
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', handleAutoChange);
      } else if (typeof media.addListener === 'function') {
        media.addListener(handleAutoChange);
      }
    }
  }

  private disposeThemeWatchers(): void {
    if (this.themeObserver) {
      this.themeObserver.disconnect();
      this.themeObserver = null;
    }
    if (this.colorSchemeMedia && this.colorSchemeListener) {
      if (typeof this.colorSchemeMedia.removeEventListener === 'function') {
        this.colorSchemeMedia.removeEventListener('change', this.colorSchemeListener);
      } else if (typeof this.colorSchemeMedia.removeListener === 'function') {
        this.colorSchemeMedia.removeListener(this.colorSchemeListener);
      }
    }
    this.colorSchemeMedia = null;
    this.colorSchemeListener = null;
  }

  private scheduleResize(width: number, height: number): void {
    this.pendingSize = { width, height };
    if (this.resizeRafId !== null) return;

    const runResize = () => {
      this.resizeRafId = null;
      if (this.destroyed || !this.pendingSize) return;
      const { width: w, height: h } = this.pendingSize;
      this.pendingSize = null;
      if (w === this.lastWidth && h === this.lastHeight) return;

      this.lastWidth = w;
      this.lastHeight = h;

      if (this.webgl2D) {
        this.webgl2D.setSize(w, h);
        return;
      }

      if (this.graph3D) {
        this.graph3D.width(w).height(h);
        if (this.overlayLayer) {
          const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
          this.overlayLayer.resize(w, h, dpr);
          this.overlay3DDirty = true;
        }
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      this.resizeRafId = requestAnimationFrame(runResize);
    } else {
      runResize();
    }
  }

  private stop3DOverlayLoop(): void {
    if (this.overlay3DRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.overlay3DRafId);
      this.overlay3DRafId = null;
    }
    this.hasLastCameraState = false;
    this.hasMaterialFocusDimming = false;
    if (this.overlayLayer) {
      this.overlayLayer.destroy();
      this.overlayLayer = null;
    }
  }

  private disposeActiveRenderer(): void {
    this.stop3DOverlayLoop();
    if (this.webgl2D) {
      try {
        this.webgl2D.destroy();
      } catch {
        // Ignore cleanup errors during rapid unmount/mode switch
      }
      this.webgl2D = null;
    }
    if (this.graph3D) {
      try {
        this.graph3D._destructor?.();
      } catch {
        // Ignore destructor errors during rapid unmount/mode switch
      }
      this.graph3D = null;
    }
    this.container.innerHTML = '';
  }

  private getNodeColor(node: VisualizerNode): string {
    const label = node.primaryLabel || 'Node';
    let color = this.labelColorMap.get(label);
    if (!color) {
      color = NODE_COLOR_PALETTE[this.nextColorIndex % NODE_COLOR_PALETTE.length];
      this.labelColorMap.set(label, color);
      this.nextColorIndex++;
    }
    return color;
  }

  private setSelectedNodeId(nextId: string | null): boolean {
    if (nextId === this.selectedNodeId) return false;
    this.selectedNodeId = nextId;
    const selectedNode = nextId !== null ? (this.nodeById.get(nextId) ?? null) : null;
    this.options.onSelectionChange?.(selectedNode);
    return true;
  }

  private shouldApplyFocusMaterialDimming(): boolean {
    if (this.selectedNodeId !== null) return true;
    if (this.options.mode === '3d') {
      // On large 3D graphs (>= 1000 nodes), hovering skips full-scene material
      // updates so Three.js doesn't re-parse all node/link colors per hover;
      // the 2D overlay still reveals the focused 1-hop neighborhood immediately,
      // and click selection still applies full 3D material dimming.
      return this.currentPreset.tier !== 'large';
    }
    // On very large 2D graphs (> 10,000 nodes + links), hovering skips full
    // GPU color-buffer re-uploads and instead updates the focus ring + 2D overlay
    // in O(1); click selection still applies full GPU dimming.
    const totalElements = (this.currentData?.nodes.length ?? 0) + (this.currentData?.links.length ?? 0);
    return totalElements <= 10_000;
  }

  private getEffectiveNodeColor(node: VisualizerNode): string {
    const baseColor = this.getNodeColor(node);
    if (
      this.focusState.activeNodeId === null
      || !this.shouldApplyFocusMaterialDimming()
      || this.focusState.highlightedNodeIds.has(node.id)
    ) {
      return baseColor;
    }
    return hexToRgba(baseColor, 0.16);
  }

  private getEffectiveLinkColor(link: VisualizerLink): string {
    if (this.focusState.activeNodeId === null || !this.shouldApplyFocusMaterialDimming()) {
      return this.themeTokens.linkColor;
    }
    return this.focusState.highlightedLinkIds.has(link.id)
      ? this.themeTokens.linkHighlightColor
      : this.themeTokens.linkDimColor;
  }

  private getEffectiveArrowColor(link: VisualizerLink): string {
    if (this.focusState.activeNodeId === null || !this.shouldApplyFocusMaterialDimming()) {
      return this.themeTokens.arrowColor;
    }
    return this.focusState.highlightedLinkIds.has(link.id)
      ? this.themeTokens.linkHighlightColor
      : this.themeTokens.linkDimColor;
  }

  private getNodeVal(node: VisualizerNode): number {
    if (!this.options.nodeSizeByDegree) return 1;
    return Math.min(6, 1 + Math.log1p(node.degree) * 0.55);
  }

  private getNodeRadius(node: VisualizerNode): number {
    return Math.sqrt(Math.max(0.25, this.getNodeVal(node))) * NODE_REL_SIZE;
  }

  private refreshFocusState(): void {
    const prev = this.focusState;
    const next = computeFocusNeighborhood(
      this.hoveredNodeId,
      this.selectedNodeId,
      this.currentData,
      this.options.focusOnHover,
    );

    const unchanged =
      prev.activeNodeId === next.activeNodeId
      && prev.highlightedNodeIds.size === next.highlightedNodeIds.size
      && prev.highlightedLinkIds.size === next.highlightedLinkIds.size;

    const wantDimming =
      next.activeNodeId !== null
      && this.shouldApplyFocusMaterialDimming();
    const materialDimmingChanged = wantDimming !== this.hasMaterialFocusDimming;

    if (unchanged && !materialDimmingChanged) return;

    this.focusState = next;
    this.overlay3DDirty = true;

    if (this.webgl2D) {
      if (!wantDimming && !this.hasMaterialFocusDimming) {
        this.webgl2D.updateHoverHighlightOnly(next.activeNodeId);
        return;
      }
      this.hasMaterialFocusDimming = wantDimming;
      this.webgl2D.refreshVisuals(false);
      return;
    }

    if (!this.graph3D) return;

    if (!wantDimming && !this.hasMaterialFocusDimming) {
      return;
    }
    this.hasMaterialFocusDimming = wantDimming;
    this.applyFocusVisuals3D(this.graph3D);
  }

  private applyFocusVisuals3D(instance: Graph3DInstance): void {
    instance.nodeColor((node: VisualizerNode) => this.getEffectiveNodeColor(node));
    instance.linkColor?.((link: VisualizerLink) => this.getEffectiveLinkColor(link));
    if (this.options.showArrows && !this.currentPreset.autoSuppressArrows) {
      instance.linkDirectionalArrowColor?.((link: VisualizerLink) => this.getEffectiveArrowColor(link));
    }
  }

  private cloneGraphData(data: VisualizerGraphData): VisualizerGraphData {
    const nodes: VisualizerNode[] = data.nodes.map((node) => ({
      id: node.id,
      labels: node.labels,
      primaryLabel: node.primaryLabel,
      displayLabel: node.displayLabel,
      degree: node.degree,
      hubRank: node.hubRank,
      data: node.data,
    }));
    const links: VisualizerLink[] = data.links.map((link) => ({
      id: link.id,
      source: typeof link.source === 'string' ? link.source : link.source.id,
      target: typeof link.target === 'string' ? link.target : link.target.id,
      type: link.type,
      curvature: link.curvature,
      data: link.data,
    }));
    return enrichGraphMetrics(nodes, links);
  }

  private rebuildFormattedLabelCaches(): void {
    this.nodeLabelCache.clear();
    this.edgeLabelCache.clear();
    if (!this.currentData) return;

    const { maxLabelLength, nodeLabelFormatter, edgeLabelFormatter } = this.options;
    for (let i = 0; i < this.currentData.nodes.length; i++) {
      const node = this.currentData.nodes[i];
      this.nodeLabelCache.set(
        node.id,
        formatNodeLabel(node, nodeLabelFormatter, maxLabelLength),
      );
    }
    for (let i = 0; i < this.currentData.links.length; i++) {
      const link = this.currentData.links[i];
      this.edgeLabelCache.set(
        link.id,
        formatEdgeLabel(link, edgeLabelFormatter, maxLabelLength),
      );
    }
  }

  private getFormattedNodeLabel(node: VisualizerNode): FormattedLabel {
    let cached = this.nodeLabelCache.get(node.id);
    if (!cached) {
      cached = formatNodeLabel(node, this.options.nodeLabelFormatter, this.options.maxLabelLength);
      this.nodeLabelCache.set(node.id, cached);
    }
    return cached;
  }

  private getFormattedEdgeLabel(link: VisualizerLink): FormattedLabel {
    let cached = this.edgeLabelCache.get(link.id);
    if (!cached) {
      cached = formatEdgeLabel(link, this.options.edgeLabelFormatter, this.options.maxLabelLength);
      this.edgeLabelCache.set(link.id, cached);
    }
    return cached;
  }

  private launchInitGraph(): void {
    this.initGraph().catch((error) => {
      if (!this.destroyed) {
        console.error('[CypherVisualizer] Failed to initialize renderer:', error);
        this.renderInitErrorState(error);
      }
    });
  }

  private renderInitErrorState(error: unknown): void {
    const tokens = this.themeTokens;
    const message = error instanceof Error && error.message
      ? error.message
      : 'WebGL context could not be created.';
    this.container.innerHTML = `<div data-grafio-error="true" style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 24px; box-sizing: border-box; text-align: center; background: ${tokens.background}; color: ${tokens.labelTextColor}; font-family: ${LABEL_FONT_FAMILY}; font-size: 13px;">
      <strong style="margin-bottom: 6px;">Graph renderer unavailable</strong>
      <span style="color: ${tokens.labelSecondaryColor}; max-width: 420px;">WebGL is required to render this visualization (${this.escapeHtml(message)}).</span>
    </div>`;
  }

  private reinitWithCurrentData(): void {
    if (this.lastCypherResult && this.lastCypherResult.rows) {
      this.pendingData = this.extractGraphData(this.lastCypherResult.rows);
    } else if (this.pendingData) {
      this.pendingData = this.cloneGraphData(this.pendingData);
    } else if (this.currentData) {
      this.pendingData = this.cloneGraphData(this.currentData);
    }

    this.launchInitGraph();
  }

  private async initGraph(): Promise<void> {
    const token = ++this.initToken;
    this.disposeActiveRenderer();

    const width = Math.round(this.container.clientWidth) || 800;
    const height = Math.round(this.container.clientHeight) || 500;
    this.lastWidth = width;
    this.lastHeight = height;

    const initialData = this.pendingData ?? this.currentData;
    const initialPreset = computePhysicsPreset(
      initialData?.nodes.length ?? 0,
      initialData?.links.length ?? 0,
      this.options.performanceMode,
      this.options.forceEngine,
    );
    this.currentPreset = initialPreset;

    const handleNodeHover = (node: VisualizerNode | null) => {
      const nextId = node ? node.id : null;
      if (nextId === this.hoveredNodeId) return;
      this.hoveredNodeId = nextId;
      this.refreshFocusState();
    };

    const handleNodeClick = (node: VisualizerNode) => {
      if (this.options.focusOnHover) {
        this.setSelectedNodeId(this.selectedNodeId === node.id ? null : node.id);
        this.refreshFocusState();
      }
      this.options.onNodeClick?.(node);
    };

    const handleBackgroundClick = () => {
      if (this.selectedNodeId !== null) {
        this.setSelectedNodeId(null);
        this.refreshFocusState();
      }
    };

    if (this.options.mode === '3d') {
      const ForceGraph3DModule = await import('3d-force-graph');
      if (this.destroyed || token !== this.initToken) return;

      const ForceGraph3D = resolveDefault<ForceGraph3DFactory>(ForceGraph3DModule);

      const instance = ForceGraph3D({
        rendererConfig: {
          antialias: initialPreset.antialias3D,
          powerPreference: 'high-performance',
        },
      })(this.container)
        .width(width)
        .height(height)
        .onNodeClick(handleNodeClick)
        .onLinkClick((link: VisualizerLink) => {
          this.options.onLinkClick?.(link);
        });
      instance.nodeRelSize?.(NODE_REL_SIZE);
      instance.onNodeHover?.(handleNodeHover);
      instance.onNodeDrag?.(() => {
        this.overlay3DDirty = true;
      });
      instance.onNodeDragEnd?.(() => {
        this.overlay3DDirty = true;
      });
      instance.onBackgroundClick?.(handleBackgroundClick);
      instance.onEngineTick?.(() => {
        this.overlay3DDirty = true;
      });

      this.graph3D = instance;
      this.applyPhysicsPresetTo3D(instance, initialPreset);
      this.applyVisualOptionsTo3D(instance, false);

      // Mount crisp high-DPI 2D canvas overlay for 3D labels (zero WebGL textures)
      const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
      this.overlayLayer = new OverlayLabelLayer(this.container);
      this.overlayLayer.resize(width, height, dpr);
      this.overlay3DDirty = true;
      this.start3DOverlayLoop();

      if (this.pendingData) {
        const dataToApply = this.pendingData;
        this.pendingData = null;
        this.applyGraphData(dataToApply);
      }
      return;
    }

    // Unified Three.js WebGL 2D Renderer + Blob Web Worker force layout
    const ThreeModule = await import('three');
    if (this.destroyed || token !== this.initToken) return;

    const THREE = resolveDefault<ThreeModuleLike>(ThreeModule);
    const webgl2D = new WebGL2DRenderer(
      THREE,
      this.container,
      width,
      height,
      initialPreset.antialias3D,
      this.collisionGrid,
      this.textWidthCache,
      {
        getNodeColor: (node) => this.getNodeColor(node),
        getEffectiveNodeColor: (node) => this.getEffectiveNodeColor(node),
        getEffectiveLinkColor: (link) => this.getEffectiveLinkColor(link),
        getEffectiveArrowColor: (link) => this.getEffectiveArrowColor(link),
        getNodeRadius: (node) => this.getNodeRadius(node),
        getFormattedNodeLabel: (node) => this.getFormattedNodeLabel(node),
        getFormattedEdgeLabel: (link) => this.getFormattedEdgeLabel(link),
        buildNodeTooltip: (node) => this.buildNodeTooltip(node),
        buildLinkTooltip: (link) => this.buildLinkTooltip(link),
        getFocusState: () => this.focusState,
        getThemeTokens: () => this.themeTokens,
        getVisualFlags: () => ({
          showArrows: this.options.showArrows && !this.currentPreset.autoSuppressArrows,
          showTooltips: this.options.showTooltips,
          showNodeLabels: this.options.showNodeLabels,
          showEdgeLabels: this.options.showEdgeLabels && !this.currentPreset.autoSuppressEdgeLabels,
          labelZoomThreshold: this.options.labelZoomThreshold,
          edgeLabelZoomThreshold: this.options.edgeLabelZoomThreshold,
          maxHubLabelsZoomedOut: this.currentPreset.maxHubLabelsZoomedOut,
        }),
        onNodeHover: handleNodeHover,
        onNodeClick: handleNodeClick,
        onLinkClick: (link) => this.options.onLinkClick?.(link),
        onBackgroundClick: handleBackgroundClick,
      },
    );

    this.webgl2D = webgl2D;

    if (this.pendingData) {
      const dataToApply = this.pendingData;
      this.pendingData = null;
      this.applyGraphData(dataToApply);
    }
  }

  private start3DOverlayLoop(): void {
    if (typeof requestAnimationFrame !== 'function') return;

    const EPS = 1e-4;
    const tick = () => {
      this.overlay3DRafId = null;
      if (
        this.destroyed
        || this.options.mode !== '3d'
        || !this.graph3D
        || !this.overlayLayer
      ) {
        return;
      }

      const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
      const w = this.lastWidth || this.container.clientWidth || 800;
      const h = this.lastHeight || this.container.clientHeight || 500;
      if (this.overlayLayer.resize(w, h, dpr)) {
        this.overlay3DDirty = true;
      }

      const cam = this.graph3D.camera?.();
      const pos = cam?.position;
      const quat = cam?.quaternion;
      let cameraMoved = false;
      if (pos && quat) {
        if (
          !this.hasLastCameraState
          || Math.abs(pos.x - this.lastCamPx) > EPS
          || Math.abs(pos.y - this.lastCamPy) > EPS
          || Math.abs(pos.z - this.lastCamPz) > EPS
          || Math.abs(quat.x - this.lastCamQx) > EPS
          || Math.abs(quat.y - this.lastCamQy) > EPS
          || Math.abs(quat.z - this.lastCamQz) > EPS
          || Math.abs(quat.w - this.lastCamQw) > EPS
        ) {
          cameraMoved = true;
          this.hasLastCameraState = true;
          this.lastCamPx = pos.x;
          this.lastCamPy = pos.y;
          this.lastCamPz = pos.z;
          this.lastCamQx = quat.x;
          this.lastCamQy = quat.y;
          this.lastCamQz = quat.z;
          this.lastCamQw = quat.w;
        }
      }

      if (this.overlay3DDirty || cameraMoved) {
        this.overlay3DDirty = false;
        this.render3DOverlayFrame(cam);
      }

      this.overlay3DRafId = requestAnimationFrame(tick);
    };

    this.overlay3DRafId = requestAnimationFrame(tick);
  }

  private render3DOverlayFrame(cam?: Camera3DLike): void {
    if (!this.overlayLayer || !this.graph3D || !this.currentData) return;

    const effectiveShowEdgeLabels =
      this.options.showEdgeLabels && !this.currentPreset.autoSuppressEdgeLabels;

    if (!this.options.showNodeLabels && !effectiveShowEdgeLabels && this.focusState.activeNodeId === null) {
      this.overlayLayer.clear();
      return;
    }

    const width = this.lastWidth || this.container.clientWidth || 800;
    const height = this.lastHeight || this.container.clientHeight || 500;
    const hasCameraMatrices = Boolean(
      cam?.projectionMatrix?.elements && cam?.matrixWorldInverse?.elements,
    );

    if (hasCameraMatrices && cam) {
      cam.updateMatrixWorld?.();
      multiplyMat4ColumnMajor(
        cam.projectionMatrix!.elements,
        cam.matrixWorldInverse!.elements,
        this.projViewMatrix,
      );
    }

    const instance = this.graph3D;
    const projectPoint = (x: number, y: number, z: number): ProjectedPoint | null => {
      if (hasCameraMatrices) {
        return projectWorld3DToScreen(x, y, z, this.projViewMatrix, width, height);
      }
      const screen = instance.graph2ScreenCoords?.(x, y, z);
      return screen ? { x: screen.x, y: screen.y } : null;
    };

    const projectNode = (node: VisualizerNode): ProjectedPoint | null => {
      if (typeof node.x !== 'number' || typeof node.y !== 'number') return null;
      return projectPoint(node.x, node.y, typeof node.z === 'number' ? node.z : 0);
    };

    const projectLink = (link: VisualizerLink): ProjectedEdge | null => {
      const internal = link as InternalLink;
      const start = typeof link.source === 'string' ? this.nodeById.get(link.source) : link.source;
      const end = typeof link.target === 'string' ? this.nodeById.get(link.target) : link.target;
      if (
        !start || !end
        || typeof start.x !== 'number' || typeof start.y !== 'number'
        || typeof end.x !== 'number' || typeof end.y !== 'number'
      ) {
        return null;
      }

      const sz = typeof start.z === 'number' ? start.z : 0;
      const ez = typeof end.z === 'number' ? end.z : 0;

      let midX: number;
      let midY: number;
      let midZ: number;
      if (internal.__curve && typeof internal.__curve.getPoint === 'function') {
        const pt = internal.__curve.getPoint(0.5);
        midX = pt.x;
        midY = pt.y;
        midZ = pt.z;
      } else {
        midX = (start.x + end.x) * 0.5;
        midY = (start.y + end.y) * 0.5;
        midZ = (sz + ez) * 0.5;
      }

      const midProjected = projectPoint(midX, midY, midZ);
      if (!midProjected) return null;

      let screenLength = 0;
      if (start.id !== end.id) {
        const pStart = projectPoint(start.x, start.y, sz);
        const pEnd = projectPoint(end.x, end.y, ez);
        if (pStart && pEnd) {
          screenLength = Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y);
        }
      }

      return {
        midX: midProjected.x,
        midY: midProjected.y,
        screenLength,
      };
    };

    this.overlayLayer.render(this.collisionGrid, this.textWidthCache, {
      nodesByHubRank: this.nodesByHubRank,
      links: this.currentData.links,
      nodeById: this.nodeById,
      focus: this.focusState,
      showNodeLabels: this.options.showNodeLabels,
      showEdgeLabels: effectiveShowEdgeLabels,
      maxNodeLabels: this.currentPreset.maxOverlayLabels3D,
      maxEdgeLabels: this.currentPreset.maxOverlayEdgeLabels3D,
      themeTokens: this.themeTokens,
      fontFamily: LABEL_FONT_FAMILY,
      getNodeLabel: (node) => this.getFormattedNodeLabel(node),
      getEdgeLabel: (link) => this.getFormattedEdgeLabel(link),
      getNodeColor: (node) => this.getNodeColor(node),
      projectNode,
      projectLink,
    });
  }

  private applyPhysicsPresetTo3D(instance: Graph3DInstance, preset: PhysicsPreset): void {
    instance.warmupTicks?.(preset.warmupTicks);
    instance.cooldownTicks?.(preset.cooldownTicks);
    instance.cooldownTime?.(preset.cooldownTime);
    instance.d3AlphaDecay?.(preset.d3AlphaDecay);
    instance.d3VelocityDecay?.(preset.d3VelocityDecay);
    instance.forceEngine?.(preset.forceEngine3D);
    instance.nodeResolution?.(preset.nodeResolution3D);
    instance.linkDirectionalArrowResolution?.(preset.arrowResolution3D);

    if (preset.forceEngine3D === 'd3') {
      const charge = instance.d3Force?.('charge');
      charge?.strength?.(preset.chargeStrength);
      charge?.distanceMax?.(preset.chargeDistanceMax);
      charge?.theta?.(preset.chargeTheta);

      const linkForce = instance.d3Force?.('link');
      linkForce?.distance?.(preset.linkDistance);
    }
  }

  private applyVisualOptionsTo3D(instance: Graph3DInstance, refresh3D: boolean = true): void {
    const tokens = this.themeTokens;
    const preset = this.currentPreset;
    const effectiveShowArrows = this.options.showArrows && !preset.autoSuppressArrows;

    instance.backgroundColor?.(tokens.background);
    instance.nodeVal?.((node: VisualizerNode) => this.getNodeVal(node));
    instance.nodeColor((node: VisualizerNode) => this.getEffectiveNodeColor(node));
    instance.nodeLabel((node: VisualizerNode) => (
      this.options.showTooltips ? this.buildNodeTooltip(node) : null
    ));
    instance.linkColor?.((link: VisualizerLink) => this.getEffectiveLinkColor(link));
    instance.linkOpacity?.(0.85);
    instance.linkLabel((link: VisualizerLink) => (
      this.options.showTooltips ? this.buildLinkTooltip(link) : null
    ));
    instance.linkCurvature?.((link: VisualizerLink) => link.curvature || 0);

    if (effectiveShowArrows) {
      instance
        .linkDirectionalArrowLength?.(6.5)
        ?.linkDirectionalArrowRelPos?.(1)
        ?.linkDirectionalArrowColor?.((link: VisualizerLink) => this.getEffectiveArrowColor(link));
    } else {
      instance.linkDirectionalArrowLength?.(0);
    }

    this.overlay3DDirty = true;
    if (refresh3D) {
      instance.refresh?.();
    }
  }

  private applyGraphData(data: VisualizerGraphData): void {
    this.currentData = data;
    this.nodesByHubRank = data.nodes.slice().sort((a, b) => a.hubRank - b.hubRank);
    this.nodeById.clear();
    for (let i = 0; i < data.nodes.length; i++) {
      this.nodeById.set(data.nodes[i].id, data.nodes[i]);
    }

    this.hoveredNodeId = null;
    if (this.selectedNodeId !== null && !this.nodeById.has(this.selectedNodeId)) {
      this.setSelectedNodeId(null);
    }
    this.focusState = computeFocusNeighborhood(
      this.hoveredNodeId,
      this.selectedNodeId,
      data,
      this.options.focusOnHover,
    );
    this.hasMaterialFocusDimming =
      this.focusState.activeNodeId !== null
      && this.shouldApplyFocusMaterialDimming();

    this.rebuildFormattedLabelCaches();
    this.currentPreset = computePhysicsPreset(
      data.nodes.length,
      data.links.length,
      this.options.performanceMode,
      this.options.forceEngine,
    );
    this.overlay3DDirty = true;

    if (this.webgl2D) {
      this.webgl2D.setData(data, this.nodesByHubRank, this.nodeById, this.currentPreset);
      return;
    }

    if (this.graph3D) {
      this.applyPhysicsPresetTo3D(this.graph3D, this.currentPreset);
      this.applyVisualOptionsTo3D(this.graph3D, false);
      this.graph3D.graphData({
        nodes: data.nodes,
        links: data.links,
      });
      return;
    }

    this.pendingData = data;
  }

  private escapeHtml(unsafe: string): string {
    if (typeof unsafe !== 'string') return String(unsafe);
    return unsafe
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private buildNodeTooltip(node: VisualizerNode): string {
    const tokens = this.themeTokens;
    const formatted = this.getFormattedNodeLabel(node);
    const badgeColor = this.getNodeColor(node);
    const badgeText = getContrastTextColor(badgeColor);
    const labelBadge = node.labels.length > 0 ? node.labels.join(', ') : node.primaryLabel;
    const props = node.data?.properties || {};
    const hasProps = Object.keys(props).length > 0;

    return `<div style="padding: 6px 8px; max-width: 320px; background: ${tokens.tooltipBgColor}; color: ${tokens.tooltipTextColor}; border: 1px solid ${tokens.tooltipBorderColor}; border-radius: 6px; font-family: ${LABEL_FONT_FAMILY}; font-size: 12px;">
      <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
        <span style="display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 600; background: ${badgeColor}; color: ${badgeText};">${this.escapeHtml(labelBadge)}</span>
        <strong style="word-break: break-word;">${this.escapeHtml(formatted.full)}</strong>
      </div>
      ${formatted.full !== node.id ? `<div style="margin-top: 2px; font-size: 10px; opacity: 0.72;">id: ${this.escapeHtml(node.id)} · degree: ${node.degree}</div>` : `<div style="margin-top: 2px; font-size: 10px; opacity: 0.72;">degree: ${node.degree}</div>`}
      ${hasProps ? `<pre style="margin: 6px 0 0 0; padding: 6px; font-size: 11px; max-height: 180px; overflow: auto; background: ${tokens.tooltipCodeBgColor}; color: ${tokens.tooltipTextColor}; border: 1px solid ${tokens.tooltipBorderColor}; border-radius: 4px;">${this.escapeHtml(JSON.stringify(props, null, 2))}</pre>` : ''}
    </div>`;
  }

  private buildLinkTooltip(link: VisualizerLink): string {
    const tokens = this.themeTokens;
    const formatted = this.getFormattedEdgeLabel(link);
    const props = link.data?.properties || {};
    const hasProps = Object.keys(props).length > 0;

    return `<div style="padding: 6px 8px; max-width: 320px; background: ${tokens.tooltipBgColor}; color: ${tokens.tooltipTextColor}; border: 1px solid ${tokens.tooltipBorderColor}; border-radius: 6px; font-family: ${LABEL_FONT_FAMILY}; font-size: 12px;">
      <strong>${this.escapeHtml(formatted.full || link.type || 'EDGE')}</strong>
      ${hasProps ? `<pre style="margin: 6px 0 0 0; padding: 6px; font-size: 11px; max-height: 180px; overflow: auto; background: ${tokens.tooltipCodeBgColor}; color: ${tokens.tooltipTextColor}; border: 1px solid ${tokens.tooltipBorderColor}; border-radius: 4px;">${this.escapeHtml(JSON.stringify(props, null, 2))}</pre>` : ''}
    </div>`;
  }
}
