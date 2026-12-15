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
  OverlayLabelLayer,
  multiplyMat4ColumnMajor,
  projectWorld3DToScreen,
  renderOverlayLabelsToContext,
  computePhysicsPreset,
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
  type Camera3DLike,
  type OverlayCanvasContextLike,
  type OverlayRenderParams,
  type ProjectedEdge,
  type ProjectedPoint,
  type GraphSizeTier,
  type PhysicsPreset,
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
  __controlPoints?: number[] | null;
  __curve?: { getPoint(t: number): Position3D } | null;
}

interface GraphInstance {
  width(value: number): GraphInstance;
  height(value: number): GraphInstance;
  backgroundColor?(color: string): GraphInstance;
  nodeRelSize?(size: number): GraphInstance;
  nodeVal?(callback: (node: VisualizerNode) => number): GraphInstance;
  nodeColor(callback: (node: VisualizerNode) => string): GraphInstance;
  nodeLabel(callback: (node: VisualizerNode) => string | null): GraphInstance;
  linkColor?(callback: (link: VisualizerLink) => string): GraphInstance;
  linkOpacity?(opacity: number): GraphInstance;
  linkWidth?(callback: (link: VisualizerLink) => number): GraphInstance;
  linkLabel(callback: (link: VisualizerLink) => string | null): GraphInstance;
  linkCurvature?(callback: (link: VisualizerLink) => number): GraphInstance;
  onNodeClick(callback: (node: VisualizerNode) => void): GraphInstance;
  onNodeHover?(callback: (node: VisualizerNode | null, prevNode?: VisualizerNode | null) => void): GraphInstance;
  onNodeDrag?(callback: (node: VisualizerNode) => void): GraphInstance;
  onNodeDragEnd?(callback: (node: VisualizerNode) => void): GraphInstance;
  onLinkClick(callback: (link: VisualizerLink) => void): GraphInstance;
  onBackgroundClick?(callback: () => void): GraphInstance;
  onEngineTick?(callback: () => void): GraphInstance;
  graphData(data: { nodes: VisualizerNode[]; links: VisualizerLink[] }): GraphInstance;
  autoPauseRedraw?(enable: boolean): GraphInstance;
  warmupTicks?(ticks: number): GraphInstance;
  cooldownTicks?(ticks: number): GraphInstance;
  cooldownTime?(ms: number): GraphInstance;
  d3AlphaDecay?(decay: number): GraphInstance;
  d3VelocityDecay?(decay: number): GraphInstance;
  d3Force?(name: string): ForceControl | undefined;
  d3ReheatSimulation?(): GraphInstance;
  forceEngine?(engine: 'd3' | 'ngraph'): GraphInstance;
  nodeResolution?(resolution: number): GraphInstance;
  linkDirectionalArrowLength?(length: number): GraphInstance;
  linkDirectionalArrowRelPos?(position: number): GraphInstance;
  linkDirectionalArrowColor?(callback: (link: VisualizerLink) => string): GraphInstance;
  linkDirectionalArrowResolution?(resolution: number): GraphInstance;
  onRenderFramePost?(callback: (ctx: CanvasRenderingContext2D, globalScale: number) => void): GraphInstance;
  screen2GraphCoords?(x: number, y: number): { x: number; y: number };
  graph2ScreenCoords?(x: number, y: number, z?: number): { x: number; y: number };
  camera?(): Camera3DLike | undefined;
  zoomToFit?(durationMs?: number, padding?: number): GraphInstance;
  refresh?(): GraphInstance;
  _destructor?(): void;
}

type ForceGraph2DFactory = () => (container: HTMLElement) => GraphInstance;
type ForceGraph3DFactory = (
  config?: { rendererConfig?: { antialias?: boolean; powerPreference?: string } },
) => (container: HTMLElement) => GraphInstance;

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

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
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

export class CypherVisualizer {
  private readonly container: HTMLElement;
  private options: ResolvedVisualizerOptions;
  private themeTokens: VisualizerThemeTokens;
  private graphInstance: GraphInstance | null = null;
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
  private has3DMaterialFocusDimming = false;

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
    this.disposeGraphInstance();

    this.currentData = null;
    this.nodesByHubRank = [];
    this.nodeById.clear();
    this.pendingData = null;
    this.hoveredNodeId = null;
    this.selectedNodeId = null;
    this.focusState = EMPTY_FOCUS_NEIGHBORHOOD;
    this.has3DMaterialFocusDimming = false;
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
        this.has3DMaterialFocusDimming = false;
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

    if (!this.graphInstance) return;

    const physicsChanged =
      this.options.performanceMode !== prevPerformanceMode
      || this.options.forceEngine !== prevForceEngine
      || didPhysicsPresetChange(prevPreset, nextPreset);

    if (
      this.options.mode === '3d'
      && (prevPreset.antialias3D !== nextPreset.antialias3D
        || prevPreset.forceEngine3D !== nextPreset.forceEngine3D)
    ) {
      this.reinitWithCurrentData();
      return;
    }

    if (physicsChanged) {
      this.applyPhysicsPresetToInstance(this.graphInstance, nextPreset);
    }

    const requires3DSceneRefresh =
      this.options.mode === '3d'
      && (this.themeTokens.mode !== prevResolvedTheme
        || this.options.nodeSizeByDegree !== prevNodeSizeByDegree
        || this.options.showArrows !== prevShowArrows
        || this.options.showTooltips !== prevShowTooltips
        || this.options.focusOnHover !== prevFocusOnHover
        || prevPreset.autoSuppressArrows !== nextPreset.autoSuppressArrows
        || physicsChanged);

    // In 3D, label-only toggles only redraw the lightweight 2D overlay canvas without flushing 3D meshes
    if (this.options.mode === '2d' || requires3DSceneRefresh) {
      this.applyVisualOptionsToInstance(this.graphInstance, false);
    }

    if (physicsChanged) {
      this.graphInstance.d3ReheatSimulation?.();
    }
  }

  public zoomToFit(durationMs: number = 400, padding: number = 40): void {
    if (this.destroyed || !this.graphInstance) return;
    this.graphInstance.zoomToFit?.(durationMs, padding);
    this.overlay3DDirty = true;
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
      if (this.graphInstance) {
        this.applyVisualOptionsToInstance(this.graphInstance, false);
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
      if (this.destroyed || !this.pendingSize || !this.graphInstance) return;
      const { width: w, height: h } = this.pendingSize;
      this.pendingSize = null;
      if (w !== this.lastWidth || h !== this.lastHeight) {
        this.lastWidth = w;
        this.lastHeight = h;
        this.graphInstance.width(w).height(h);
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
    this.has3DMaterialFocusDimming = false;
    if (this.overlayLayer) {
      this.overlayLayer.destroy();
      this.overlayLayer = null;
    }
  }

  private disposeGraphInstance(): void {
    this.stop3DOverlayLoop();
    if (this.graphInstance) {
      try {
        this.graphInstance._destructor?.();
      } catch {
        // Ignore destructor errors during rapid unmount/mode switch
      }
      this.graphInstance = null;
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

  private shouldApply3DMaterialDimming(): boolean {
    if (this.options.mode !== '3d') return true;
    // On large 3D graphs (>= 1000 nodes), hovering skips full-scene material
    // updates so Three.js doesn't re-parse all node/link colors per hover;
    // the 2D overlay still reveals the focused 1-hop neighborhood immediately,
    // and click selection still applies full 3D material dimming.
    if (this.currentPreset.tier === 'large' && this.selectedNodeId === null) {
      return false;
    }
    return true;
  }

  private getEffectiveNodeColor(node: VisualizerNode): string {
    const baseColor = this.getNodeColor(node);
    if (
      this.focusState.activeNodeId === null
      || !this.shouldApply3DMaterialDimming()
      || this.focusState.highlightedNodeIds.has(node.id)
    ) {
      return baseColor;
    }
    return hexToRgba(baseColor, 0.16);
  }

  private getEffectiveLinkColor(link: VisualizerLink): string {
    if (this.focusState.activeNodeId === null || !this.shouldApply3DMaterialDimming()) {
      return this.themeTokens.linkColor;
    }
    return this.focusState.highlightedLinkIds.has(link.id)
      ? this.themeTokens.linkHighlightColor
      : this.themeTokens.linkDimColor;
  }

  private getEffectiveLinkWidth(link: VisualizerLink): number {
    if (
      this.focusState.activeNodeId !== null
      && this.focusState.highlightedLinkIds.has(link.id)
    ) {
      return 2.2;
    }
    return 1;
  }

  private getEffectiveArrowColor(link: VisualizerLink): string {
    if (this.focusState.activeNodeId === null || !this.shouldApply3DMaterialDimming()) {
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

    const want3DDimming =
      this.options.mode === '3d'
      && next.activeNodeId !== null
      && this.shouldApply3DMaterialDimming();
    const materialDimmingChanged =
      this.options.mode === '3d' && want3DDimming !== this.has3DMaterialFocusDimming;

    if (unchanged && !materialDimmingChanged) return;

    this.focusState = next;
    this.overlay3DDirty = true;

    if (!this.graphInstance) return;

    if (this.options.mode === '3d') {
      if (!want3DDimming && !this.has3DMaterialFocusDimming) {
        return;
      }
      this.has3DMaterialFocusDimming = want3DDimming;
    }

    this.applyFocusVisuals(this.graphInstance);
  }

  private applyFocusVisuals(instance: GraphInstance): void {
    instance.nodeColor((node: VisualizerNode) => this.getEffectiveNodeColor(node));
    instance.linkColor?.((link: VisualizerLink) => this.getEffectiveLinkColor(link));
    if (this.options.mode === '2d') {
      // Only vary linkWidth in 2D Canvas; in 3D linkWidth > 0 triggers heavy CylinderGeometry rebuilds
      instance.linkWidth?.((link: VisualizerLink) => this.getEffectiveLinkWidth(link));
    }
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
      }
    });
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
    this.disposeGraphInstance();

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

      this.graphInstance = instance;
      this.applyPhysicsPresetToInstance(instance, initialPreset);
      this.applyVisualOptionsToInstance(instance, false);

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

    const ForceGraphModule = await import('force-graph');
    if (this.destroyed || token !== this.initToken) return;

    const ForceGraph = resolveDefault<ForceGraph2DFactory>(ForceGraphModule);

    const instance = ForceGraph()(this.container)
      .width(width)
      .height(height)
      .onNodeClick(handleNodeClick)
      .onLinkClick((link: VisualizerLink) => {
        this.options.onLinkClick?.(link);
      });
    instance.nodeRelSize?.(NODE_REL_SIZE);
    instance.autoPauseRedraw?.(true);
    instance.onNodeHover?.(handleNodeHover);
    instance.onBackgroundClick?.(handleBackgroundClick);

    instance.onRenderFramePost?.((ctx, globalScale) => {
      this.render2DOverlayLabels(ctx, globalScale);
    });

    this.graphInstance = instance;
    this.applyPhysicsPresetToInstance(instance, initialPreset);
    this.applyVisualOptionsToInstance(instance, false);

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
        || !this.graphInstance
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

      const cam = this.graphInstance.camera?.();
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
    if (!this.overlayLayer || !this.graphInstance || !this.currentData) return;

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

    const instance = this.graphInstance;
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

  private applyPhysicsPresetToInstance(instance: GraphInstance, preset: PhysicsPreset): void {
    instance.warmupTicks?.(preset.warmupTicks);
    instance.cooldownTicks?.(preset.cooldownTicks);
    instance.cooldownTime?.(preset.cooldownTime);
    instance.d3AlphaDecay?.(preset.d3AlphaDecay);
    instance.d3VelocityDecay?.(preset.d3VelocityDecay);

    if (this.options.mode === '3d') {
      instance.forceEngine?.(preset.forceEngine3D);
      instance.nodeResolution?.(preset.nodeResolution3D);
      instance.linkDirectionalArrowResolution?.(preset.arrowResolution3D);
    }

    if (this.options.mode === '2d' || preset.forceEngine3D === 'd3') {
      const charge = instance.d3Force?.('charge');
      charge?.strength?.(preset.chargeStrength);
      charge?.distanceMax?.(preset.chargeDistanceMax);
      charge?.theta?.(preset.chargeTheta);

      const linkForce = instance.d3Force?.('link');
      linkForce?.distance?.(preset.linkDistance);
    }
  }

  private applyVisualOptionsToInstance(instance: GraphInstance, refresh3D: boolean = true): void {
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
    if (this.options.mode === '2d') {
      instance.linkWidth?.((link: VisualizerLink) => this.getEffectiveLinkWidth(link));
    }
    instance.linkLabel((link: VisualizerLink) => (
      this.options.showTooltips ? this.buildLinkTooltip(link) : null
    ));
    instance.linkCurvature?.((link: VisualizerLink) => link.curvature || 0);

    if (this.options.mode === '3d') {
      // three-forcegraph defaults linkOpacity to 0.2 and multiplies it with link/arrow RGBA alpha
      instance.linkOpacity?.(0.85);
    }

    if (effectiveShowArrows) {
      const arrowLength = this.options.mode === '3d' ? 6.5 : 4.5;
      instance
        .linkDirectionalArrowLength?.(arrowLength)
        ?.linkDirectionalArrowRelPos?.(1)
        ?.linkDirectionalArrowColor?.((link: VisualizerLink) => this.getEffectiveArrowColor(link));
    } else {
      instance.linkDirectionalArrowLength?.(0);
    }

    if (this.options.mode === '3d') {
      this.overlay3DDirty = true;
      if (refresh3D) {
        instance.refresh?.();
      }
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
    this.has3DMaterialFocusDimming =
      this.options.mode === '3d'
      && this.focusState.activeNodeId !== null
      && this.shouldApply3DMaterialDimming();

    this.rebuildFormattedLabelCaches();
    this.currentPreset = computePhysicsPreset(
      data.nodes.length,
      data.links.length,
      this.options.performanceMode,
      this.options.forceEngine,
    );
    this.overlay3DDirty = true;

    if (!this.graphInstance) {
      this.pendingData = data;
      return;
    }

    this.applyPhysicsPresetToInstance(this.graphInstance, this.currentPreset);
    this.applyVisualOptionsToInstance(this.graphInstance, false);
    this.graphInstance.graphData({
      nodes: data.nodes,
      links: data.links,
    });
  }

  /**
   * Single-pass priority-ordered 2D label & focus-ring renderer executed in
   * `onRenderFramePost`.
   * Features:
   * - Viewport frustum culling in O(1) per node/link
   * - Focus mode ring + automatic 1-hop neighbor label reveal
   * - Zoom-based Level of Detail (viewport-local top hubs far out, full + subtitle up close)
   * - Screen-space spatial-hash collision avoidance (zero overlapping labels)
   * - Cached text widths (zero `ctx.measureText()` calls per frame)
   */
  private render2DOverlayLabels(ctx: CanvasRenderingContext2D, globalScale: number): void {
    if (!this.currentData || !this.graphInstance || globalScale <= 0) return;

    const focus = this.focusState;
    const hasFocus = focus.activeNodeId !== null;
    const showNodes = this.options.showNodeLabels || hasFocus;
    const showGeneralEdges =
      this.options.showEdgeLabels
      && !this.currentPreset.autoSuppressEdgeLabels
      && globalScale >= this.options.edgeLabelZoomThreshold;
    const showFocusedEdges = hasFocus && focus.highlightedLinkIds.size > 0;
    const showEdges = showFocusedEdges || (!hasFocus && showGeneralEdges);

    if (!showNodes && !showEdges) return;

    const width = this.lastWidth || this.container.clientWidth || 800;
    const height = this.lastHeight || this.container.clientHeight || 500;
    const topLeft = this.graphInstance.screen2GraphCoords?.(0, 0);
    const bottomRight = this.graphInstance.screen2GraphCoords?.(width, height);
    if (!topLeft || !bottomRight) return;

    const worldMargin = 64 / globalScale;
    const minX = Math.min(topLeft.x, bottomRight.x) - worldMargin;
    const maxX = Math.max(topLeft.x, bottomRight.x) + worldMargin;
    const minY = Math.min(topLeft.y, bottomRight.y) - worldMargin;
    const maxY = Math.max(topLeft.y, bottomRight.y) + worldMargin;
    const originX = Math.min(topLeft.x, bottomRight.x);
    const originY = Math.min(topLeft.y, bottomRight.y);

    this.collisionGrid.reset();

    const tokens = this.themeTokens;

    // Draw crisp highlight ring around the active focused node
    if (focus.activeNodeId) {
      const activeNode = this.nodeById.get(focus.activeNodeId);
      if (
        activeNode
        && typeof activeNode.x === 'number'
        && typeof activeNode.y === 'number'
      ) {
        const radius = this.getNodeRadius(activeNode) + 2.5 / globalScale;
        ctx.save();
        ctx.beginPath();
        ctx.arc(activeNode.x, activeNode.y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = this.getNodeColor(activeNode);
        ctx.lineWidth = 2 / globalScale;
        ctx.stroke();
        ctx.restore();
      }
    }

    if (showNodes) {
      const isZoomedOut = globalScale < this.options.labelZoomThreshold;
      const showSubtitles = globalScale >= 2.0;
      const baseScreenFont = isZoomedOut ? 11 : Math.max(10.5, Math.min(13, 10 + globalScale * 0.9));
      const padXScreen = 6;
      const padYScreen = 2.5;
      const subFontSizeScreen = 9.5;
      const maxZoomedOutLabels = this.currentPreset.maxHubLabelsZoomedOut;
      let placedNodeLabels = 0;

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const tryDraw2DNodeLabel = (
        node: VisualizerNode,
        isActive: boolean,
        isNeighbor: boolean,
      ): boolean => {
        const x = node.x;
        const y = node.y;
        if (typeof x !== 'number' || typeof y !== 'number') return false;
        if (x < minX || x > maxX || y < minY || y > maxY) return false;

        const formatted = this.getFormattedNodeLabel(node);
        const text = isActive || showSubtitles ? formatted.full : formatted.truncated;
        if (!text) return false;

        const screenFontSize = isActive ? Math.max(12, baseScreenFont) : baseScreenFont;
        const worldFontSize = screenFontSize / globalScale;
        const fontWeight = isActive ? '600' : '500';
        const hasSubtitle =
          (isActive || showSubtitles)
          && node.primaryLabel !== 'Node'
          && node.primaryLabel !== text;

        const screenTextW = this.textWidthCache.measureCanvasText(
          ctx,
          text,
          screenFontSize,
          fontWeight,
          LABEL_FONT_FAMILY,
        );
        const screenSubW = hasSubtitle
          ? this.textWidthCache.measureCanvasText(
              ctx,
              node.primaryLabel,
              subFontSizeScreen,
              '500',
              LABEL_FONT_FAMILY,
            )
          : 0;

        const screenPillW = Math.max(screenTextW, screenSubW) + padXScreen * 2;
        const screenPillH = hasSubtitle
          ? screenFontSize + subFontSizeScreen + padYScreen * 2 + 2
          : screenFontSize + padYScreen * 2;

        const nodeRadius = this.getNodeRadius(node);
        const sx = (x - originX) * globalScale;
        const syTop = (y + nodeRadius - originY) * globalScale + 3;

        if (
          !this.collisionGrid.tryPlace(
            sx - screenPillW / 2,
            syTop,
            screenPillW,
            screenPillH,
            isActive ? 2 : 4,
          )
        ) {
          return false;
        }

        const worldPillW = screenPillW / globalScale;
        const worldPillH = screenPillH / globalScale;
        const worldTopY = y + nodeRadius + 3 / globalScale;
        const worldRadius = 4 / globalScale;

        drawRoundedRect(ctx, x - worldPillW / 2, worldTopY, worldPillW, worldPillH, worldRadius);
        ctx.fillStyle = tokens.labelBgColor;
        ctx.fill();
        ctx.lineWidth = (isActive ? 1.5 : isNeighbor ? 1.1 : 0.75) / globalScale;
        ctx.strokeStyle = isActive || isNeighbor ? this.getNodeColor(node) : tokens.labelBorderColor;
        ctx.stroke();

        ctx.font = `${fontWeight} ${worldFontSize}px ${LABEL_FONT_FAMILY}`;
        ctx.fillStyle = tokens.labelTextColor;
        if (hasSubtitle) {
          const primaryCenterY = worldTopY + (padYScreen + screenFontSize * 0.5) / globalScale;
          ctx.fillText(text, x, primaryCenterY);

          const subWorldFont = subFontSizeScreen / globalScale;
          ctx.font = `500 ${subWorldFont}px ${LABEL_FONT_FAMILY}`;
          ctx.fillStyle = tokens.labelSecondaryColor;
          const subCenterY =
            worldTopY + (padYScreen + screenFontSize + 2 + subFontSizeScreen * 0.5) / globalScale;
          ctx.fillText(node.primaryLabel, x, subCenterY);
        } else {
          ctx.fillText(text, x, worldTopY + worldPillH / 2);
        }

        return true;
      };

      if (hasFocus) {
        // Active node first, then its 1-hop neighbors (dimmed nodes hide labels to keep focus crisp)
        const activeNode = focus.activeNodeId ? this.nodeById.get(focus.activeNodeId) : undefined;
        if (activeNode && tryDraw2DNodeLabel(activeNode, true, false)) {
          placedNodeLabels++;
        }
        for (let i = 0; i < this.nodesByHubRank.length; i++) {
          const node = this.nodesByHubRank[i];
          if (node.id === focus.activeNodeId || !focus.highlightedNodeIds.has(node.id)) continue;
          if (tryDraw2DNodeLabel(node, false, true)) {
            placedNodeLabels++;
          }
        }
      } else {
        for (let i = 0; i < this.nodesByHubRank.length; i++) {
          if (isZoomedOut && placedNodeLabels >= maxZoomedOutLabels) break;
          if (tryDraw2DNodeLabel(this.nodesByHubRank[i], false, false)) {
            placedNodeLabels++;
          }
        }
      }

      ctx.restore();
    }

    if (showEdges) {
      const screenFontSize = 9.5;
      const worldFontSize = screenFontSize / globalScale;
      const padXScreen = 5;
      const padYScreen = 2;
      const links = this.currentData.links as InternalLink[];

      ctx.save();
      ctx.font = `500 ${worldFontSize}px ${LABEL_FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < links.length; i++) {
        const link = links[i];
        const isFocusedEdge = showFocusedEdges && focus.highlightedLinkIds.has(link.id);
        if (hasFocus && !isFocusedEdge) continue;

        const start = typeof link.source === 'string' ? undefined : link.source;
        const end = typeof link.target === 'string' ? undefined : link.target;
        if (
          !start || !end
          || typeof start.x !== 'number' || typeof start.y !== 'number'
          || typeof end.x !== 'number' || typeof end.y !== 'number'
        ) {
          continue;
        }

        const formatted = this.getFormattedEdgeLabel(link);
        const text = formatted.truncated;
        if (!text) continue;

        let midX: number;
        let midY: number;
        const cp = link.__controlPoints;
        if (cp && cp.length === 2) {
          midX = 0.25 * start.x + 0.5 * cp[0] + 0.25 * end.x;
          midY = 0.25 * start.y + 0.5 * cp[1] + 0.25 * end.y;
        } else if (cp && cp.length === 4) {
          midX = 0.125 * start.x + 0.375 * cp[0] + 0.375 * cp[2] + 0.125 * end.x;
          midY = 0.125 * start.y + 0.375 * cp[1] + 0.375 * cp[3] + 0.125 * end.y;
        } else {
          midX = (start.x + end.x) * 0.5;
          midY = (start.y + end.y) * 0.5;
        }

        if (midX < minX || midX > maxX || midY < minY || midY > maxY) continue;

        const screenTextW = this.textWidthCache.measureCanvasText(
          ctx,
          text,
          screenFontSize,
          '500',
          LABEL_FONT_FAMILY,
        );
        const screenPillW = screenTextW + padXScreen * 2;
        const screenPillH = screenFontSize + padYScreen * 2;

        const isSelfLoop = start.id === end.id;
        if (!isSelfLoop && !isFocusedEdge) {
          const edgeScreenLen = Math.hypot(end.x - start.x, end.y - start.y) * globalScale;
          if (edgeScreenLen < screenPillW + 18) continue;
        }

        const sx = (midX - originX) * globalScale;
        const sy = (midY - originY) * globalScale;
        if (
          !this.collisionGrid.tryPlace(
            sx - screenPillW / 2,
            sy - screenPillH / 2,
            screenPillW,
            screenPillH,
            4,
          )
        ) {
          continue;
        }

        const worldPillW = screenPillW / globalScale;
        const worldPillH = screenPillH / globalScale;
        const worldRadius = 3 / globalScale;

        drawRoundedRect(
          ctx,
          midX - worldPillW / 2,
          midY - worldPillH / 2,
          worldPillW,
          worldPillH,
          worldRadius,
        );
        ctx.fillStyle = tokens.edgeLabelBgColor;
        ctx.fill();
        ctx.lineWidth = (isFocusedEdge ? 1 : 0.75) / globalScale;
        ctx.strokeStyle = isFocusedEdge ? tokens.linkHighlightColor : tokens.edgeLabelBorderColor;
        ctx.stroke();

        ctx.fillStyle = tokens.edgeLabelTextColor;
        ctx.fillText(text, midX, midY);
      }

      ctx.restore();
    }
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
