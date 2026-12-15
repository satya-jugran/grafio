import {
  extractGraphData,
  enrichGraphMetrics,
  isVisualizerEdgeData,
  isVisualizerNodeData,
} from './extractGraphData';
import {
  DEFAULT_MAX_LABEL_LENGTH,
  LabelCollisionGrid,
  TextWidthCache,
  formatEdgeLabel,
  formatNodeLabel,
  resolveRawNodeDisplayLabel,
  truncateLabel,
  type FormattedLabel,
} from './labelEngine';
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
  VisualizerThemeMode,
  VisualizerThemeTokens,
} from './types';

export {
  extractGraphData,
  enrichGraphMetrics,
  isVisualizerEdgeData,
  isVisualizerNodeData,
  DEFAULT_MAX_LABEL_LENGTH,
  LabelCollisionGrid,
  TextWidthCache,
  formatEdgeLabel,
  formatNodeLabel,
  resolveRawNodeDisplayLabel,
  truncateLabel,
  computePhysicsPreset,
  NODE_COLOR_PALETTE,
  LIGHT_THEME_TOKENS,
  DARK_THEME_TOKENS,
  getContrastTextColor,
  getThemeTokens,
  hexToRgba,
  resolveThemeMode,
  type FormattedLabel,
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

interface SpriteTextInstance {
  color: string;
  textHeight: number;
  backgroundColor?: string | false;
  padding?: number;
  borderRadius?: number;
  position: { x: number; y: number; z: number };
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
  linkLabel(callback: (link: VisualizerLink) => string | null): GraphInstance;
  linkCurvature?(callback: (link: VisualizerLink) => number): GraphInstance;
  onNodeClick(callback: (node: VisualizerNode) => void): GraphInstance;
  onLinkClick(callback: (link: VisualizerLink) => void): GraphInstance;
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
  nodeThreeObjectExtend?(enabled: boolean): GraphInstance;
  nodeThreeObject?(callback: (node: VisualizerNode) => SpriteTextInstance | false): GraphInstance;
  linkThreeObjectExtend?(enabled: boolean): GraphInstance;
  linkThreeObject?(callback: (link: VisualizerLink) => SpriteTextInstance | false): GraphInstance;
  linkPositionUpdate?(
    callback: (
      sprite: SpriteTextInstance | null,
      position: { start: Position3D; end: Position3D },
      link?: InternalLink,
    ) => void,
  ): GraphInstance;
  linkDirectionalArrowLength?(length: number): GraphInstance;
  linkDirectionalArrowRelPos?(position: number): GraphInstance;
  linkDirectionalArrowColor?(callback: (link: VisualizerLink) => string): GraphInstance;
  linkDirectionalArrowResolution?(resolution: number): GraphInstance;
  onRenderFramePost?(callback: (ctx: CanvasRenderingContext2D, globalScale: number) => void): GraphInstance;
  screen2GraphCoords?(x: number, y: number): { x: number; y: number };
  zoomToFit?(durationMs?: number, padding?: number): GraphInstance;
  refresh?(): GraphInstance;
  _destructor?(): void;
}

type ForceGraph2DFactory = () => (container: HTMLElement) => GraphInstance;
type ForceGraph3DFactory = (
  config?: { rendererConfig?: { antialias?: boolean; powerPreference?: string } },
) => (container: HTMLElement) => GraphInstance;
type SpriteTextConstructor = new (text?: string, textHeight?: number, color?: string) => SpriteTextInstance;

const LABEL_FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const NODE_REL_SIZE = 4;

const DEFAULT_OPTIONS: ResolvedVisualizerOptions = {
  mode: '2d',
  theme: 'auto',
  showArrows: false,
  showTooltips: true,
  showNodeLabels: false,
  showEdgeLabels: false,
  nodeSizeByDegree: false,
  focusOnHover: false,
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
  private spriteTextCtor: SpriteTextConstructor | null = null;
  private currentData: VisualizerGraphData | null = null;
  private nodesByHubRank: VisualizerNode[] = [];
  private pendingData: VisualizerGraphData | null = null;
  private lastCypherResult: CypherVisualizerResult | null | undefined = null;
  private currentPreset: PhysicsPreset;

  private readonly labelColorMap = new Map<string, string>();
  private nextColorIndex = 0;

  private readonly collisionGrid = new LabelCollisionGrid(64);
  private readonly textWidthCache = new TextWidthCache(10_000);
  private readonly nodeLabelCache = new Map<string, FormattedLabel>();
  private readonly edgeLabelCache = new Map<string, FormattedLabel>();
  private readonly eligible3DEdgeLabelIds = new Set<string>();

  private resizeObserver: ResizeObserver | null = null;
  private resizeRafId: number | null = null;
  private pendingSize: { width: number; height: number } | null = null;
  private lastWidth = 0;
  private lastHeight = 0;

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

    this.disposeGraphInstance();
    this.currentData = null;
    this.nodesByHubRank = [];
    this.pendingData = null;
    this.nodeLabelCache.clear();
    this.edgeLabelCache.clear();
    this.eligible3DEdgeLabelIds.clear();
    this.textWidthCache.clear();
  }

  public setMode(mode: VisualizerMode): void {
    if (this.destroyed || this.options.mode === mode) return;
    this.options.mode = mode;
    this.reinitWithCurrentData();
  }

  public updateOptions(partial: Partial<VisualizerOptions>): void {
    if (this.destroyed) return;

    const prevMode = this.options.mode;
    const prevPreset = this.currentPreset;
    const prevPerformanceMode = this.options.performanceMode;
    const prevForceEngine = this.options.forceEngine;
    const formatterChanged =
      (partial.maxLabelLength !== undefined && partial.maxLabelLength !== this.options.maxLabelLength)
      || 'nodeLabelFormatter' in partial
      || 'edgeLabelFormatter' in partial;

    const { mode: nextMode, ...rest } = partial;
    this.options = mergeOptions(this.options, rest);
    this.options.mode = prevMode;

    this.themeTokens = getThemeTokens(resolveThemeMode(this.options.theme, this.container));

    if (formatterChanged) {
      this.rebuildFormattedLabelCaches();
    }

    const activeData = this.currentData ?? this.pendingData;
    const nextPreset = computePhysicsPreset(
      activeData?.nodes.length ?? 0,
      activeData?.links.length ?? 0,
      this.options.performanceMode,
      this.options.forceEngine,
    );
    this.currentPreset = nextPreset;
    this.rebuildEligible3DEdgeLabelIds();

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

    this.applyVisualOptionsToInstance(this.graphInstance, true);

    if (physicsChanged) {
      this.graphInstance.d3ReheatSimulation?.();
    }
  }

  public zoomToFit(durationMs: number = 400, padding: number = 40): void {
    if (this.destroyed || !this.graphInstance) return;
    this.graphInstance.zoomToFit?.(durationMs, padding);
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
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      this.resizeRafId = requestAnimationFrame(runResize);
    } else {
      runResize();
    }
  }

  private disposeGraphInstance(): void {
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

  private getNodeVal(node: VisualizerNode): number {
    if (!this.options.nodeSizeByDegree) return 1;
    return Math.min(6, 1 + Math.log1p(node.degree) * 0.55);
  }

  private getNodeRadius(node: VisualizerNode): number {
    return Math.sqrt(Math.max(0.25, this.getNodeVal(node))) * NODE_REL_SIZE;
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
    // Re-extract or clone clean data so mutated force-graph / 3d-force-graph objects
    // are never shared across different rendering backends or re-initialized instances.
    if (this.lastCypherResult && this.lastCypherResult.rows) {
      this.pendingData = this.extractGraphData(this.lastCypherResult.rows);
    } else if (this.pendingData) {
      this.pendingData = this.cloneGraphData(this.pendingData);
    } else if (this.currentData) {
      this.pendingData = this.cloneGraphData(this.currentData);
    }

    this.launchInitGraph();
  }

  private rebuildEligible3DEdgeLabelIds(): void {
    this.eligible3DEdgeLabelIds.clear();
    const data = this.currentData;
    const preset = this.currentPreset;
    if (!data || preset.autoSuppressEdgeLabels || preset.maxEdgeSpriteLabels3D <= 0) {
      return;
    }

    if (data.links.length <= preset.maxEdgeSpriteLabels3D) {
      for (let i = 0; i < data.links.length; i++) {
        this.eligible3DEdgeLabelIds.add(data.links[i].id);
      }
      return;
    }

    const hubRankById = new Map<string, number>();
    for (let i = 0; i < data.nodes.length; i++) {
      hubRankById.set(data.nodes[i].id, data.nodes[i].hubRank);
    }

    const fallbackRank = data.nodes.length;
    const prioritized = data.links.slice().sort((a, b) => {
      const aSrcId = typeof a.source === 'string' ? a.source : a.source.id;
      const aTgtId = typeof a.target === 'string' ? a.target : a.target.id;
      const bSrcId = typeof b.source === 'string' ? b.source : b.source.id;
      const bTgtId = typeof b.target === 'string' ? b.target : b.target.id;

      const aSrcRank = hubRankById.get(aSrcId) ?? fallbackRank;
      const aTgtRank = hubRankById.get(aTgtId) ?? fallbackRank;
      const bSrcRank = hubRankById.get(bSrcId) ?? fallbackRank;
      const bTgtRank = hubRankById.get(bTgtId) ?? fallbackRank;

      const sumDiff = (aSrcRank + aTgtRank) - (bSrcRank + bTgtRank);
      if (sumDiff !== 0) return sumDiff;

      const minDiff = Math.min(aSrcRank, aTgtRank) - Math.min(bSrcRank, bTgtRank);
      if (minDiff !== 0) return minDiff;

      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const limit = Math.min(prioritized.length, preset.maxEdgeSpriteLabels3D);
    for (let i = 0; i < limit; i++) {
      this.eligible3DEdgeLabelIds.add(prioritized[i].id);
    }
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

    if (this.options.mode === '3d') {
      const [ForceGraph3DModule, SpriteTextModule] = await Promise.all([
        import('3d-force-graph'),
        import('three-spritetext'),
      ]);

      if (this.destroyed || token !== this.initToken) return;

      const ForceGraph3D = resolveDefault<ForceGraph3DFactory>(ForceGraph3DModule);
      this.spriteTextCtor = resolveDefault<SpriteTextConstructor>(SpriteTextModule);

      const instance = ForceGraph3D({
        rendererConfig: {
          antialias: initialPreset.antialias3D,
          powerPreference: 'high-performance',
        },
      })(this.container)
        .width(width)
        .height(height)
        .onNodeClick((node: VisualizerNode) => {
          this.options.onNodeClick?.(node);
        })
        .onLinkClick((link: VisualizerLink) => {
          this.options.onLinkClick?.(link);
        });
      instance.nodeRelSize?.(NODE_REL_SIZE);

      this.graphInstance = instance;
      this.applyPhysicsPresetToInstance(instance, initialPreset);
      this.applyVisualOptionsToInstance(instance, false);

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
      .onNodeClick((node: VisualizerNode) => {
        this.options.onNodeClick?.(node);
      })
      .onLinkClick((link: VisualizerLink) => {
        this.options.onLinkClick?.(link);
      });
    instance.nodeRelSize?.(NODE_REL_SIZE);
    instance.autoPauseRedraw?.(true);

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
    const effectiveShowEdgeLabels = this.options.showEdgeLabels && !preset.autoSuppressEdgeLabels;

    instance.backgroundColor?.(tokens.background);
    instance.nodeVal?.((node: VisualizerNode) => this.getNodeVal(node));
    instance.nodeColor((node: VisualizerNode) => this.getNodeColor(node));
    instance.nodeLabel((node: VisualizerNode) => (
      this.options.showTooltips ? this.buildNodeTooltip(node) : null
    ));
    instance.linkColor?.(() => tokens.linkColor);
    instance.linkLabel((link: VisualizerLink) => (
      this.options.showTooltips ? this.buildLinkTooltip(link) : null
    ));
    instance.linkCurvature?.((link: VisualizerLink) => link.curvature || 0);

    if (effectiveShowArrows) {
      instance
        .linkDirectionalArrowLength?.(4)
        ?.linkDirectionalArrowRelPos?.(1)
        ?.linkDirectionalArrowColor?.(() => tokens.arrowColor);
    } else {
      instance.linkDirectionalArrowLength?.(0);
    }

    if (this.options.mode === '3d') {
      this.apply3DLabelOptions(instance, effectiveShowEdgeLabels);
      if (refresh3D) {
        instance.refresh?.();
      }
    }
  }

  private apply3DLabelOptions(instance: GraphInstance, effectiveShowEdgeLabels: boolean): void {
    const SpriteText = this.spriteTextCtor;
    const preset = this.currentPreset;

    if (this.options.showNodeLabels && SpriteText) {
      instance.nodeThreeObjectExtend?.(true);
      instance.nodeThreeObject?.((node: VisualizerNode) => {
        // Phase 1 safety cap on 3D SpriteText objects (Phase 2 replaces SpriteText with 2D overlay)
        if (node.hubRank >= preset.maxSpriteLabels3D) {
          return false;
        }
        const formatted = this.getFormattedNodeLabel(node);
        const bgColor = this.getNodeColor(node);
        const sprite = new SpriteText(formatted.truncated);
        sprite.color = getContrastTextColor(bgColor);
        sprite.textHeight = 3.2;
        sprite.backgroundColor = hexToRgba(bgColor, 0.9);
        sprite.padding = 1.6;
        sprite.borderRadius = 2;
        sprite.position.y = -(this.getNodeRadius(node) + 4.5);
        return sprite;
      });
    } else {
      instance.nodeThreeObjectExtend?.(false);
      instance.nodeThreeObject?.(() => false);
    }

    if (effectiveShowEdgeLabels && SpriteText) {
      instance.linkThreeObjectExtend?.(true);
      instance.linkThreeObject?.((link: VisualizerLink) => {
        if (!this.eligible3DEdgeLabelIds.has(link.id)) {
          return false;
        }
        const formatted = this.getFormattedEdgeLabel(link);
        if (!formatted.truncated) return false;
        const sprite = new SpriteText(formatted.truncated);
        sprite.color = this.themeTokens.edgeLabelTextColor;
        sprite.backgroundColor = this.themeTokens.edgeLabelBgColor;
        sprite.textHeight = 2.2;
        sprite.padding = 1;
        sprite.borderRadius = 1.5;
        return sprite;
      });
      instance.linkPositionUpdate?.((sprite, { start, end }, link) => {
        if (!sprite) return;
        const curve = link?.__curve;
        if (curve && typeof curve.getPoint === 'function') {
          const mid = curve.getPoint(0.5);
          sprite.position.x = mid.x;
          sprite.position.y = mid.y;
          sprite.position.z = mid.z;
          return;
        }
        sprite.position.x = start.x + (end.x - start.x) / 2;
        sprite.position.y = start.y + (end.y - start.y) / 2;
        sprite.position.z = start.z + (end.z - start.z) / 2;
      });
    } else {
      instance.linkThreeObjectExtend?.(false);
      instance.linkThreeObject?.(() => false);
    }
  }

  private applyGraphData(data: VisualizerGraphData): void {
    this.currentData = data;
    this.nodesByHubRank = data.nodes.slice().sort((a, b) => a.hubRank - b.hubRank);
    this.rebuildFormattedLabelCaches();
    this.currentPreset = computePhysicsPreset(
      data.nodes.length,
      data.links.length,
      this.options.performanceMode,
      this.options.forceEngine,
    );
    this.rebuildEligible3DEdgeLabelIds();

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
   * Single-pass priority-ordered 2D label renderer executed in `onRenderFramePost`.
   * Features:
   * - Viewport frustum culling in O(1) per node/link
   * - Zoom-based Level of Detail (hub-only far out, full + subtitle up close)
   * - Screen-space spatial-hash collision avoidance (zero overlapping labels)
   * - Cached text widths (zero `ctx.measureText()` calls per frame)
   */
  private render2DOverlayLabels(ctx: CanvasRenderingContext2D, globalScale: number): void {
    if (!this.currentData || !this.graphInstance || globalScale <= 0) return;

    const showNodes = this.options.showNodeLabels;
    const showEdges =
      this.options.showEdgeLabels
      && !this.currentPreset.autoSuppressEdgeLabels
      && globalScale >= this.options.edgeLabelZoomThreshold;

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

    if (showNodes) {
      const isZoomedOut = globalScale < this.options.labelZoomThreshold;
      const showSubtitles = globalScale >= 2.0;
      const screenFontSize = isZoomedOut ? 11 : Math.max(10.5, Math.min(13, 10 + globalScale * 0.9));
      const worldFontSize = screenFontSize / globalScale;
      const padXScreen = 6;
      const padYScreen = 2.5;
      const subFontSizeScreen = 9.5;
      const maxZoomedOutLabels = this.currentPreset.maxHubLabelsZoomedOut;
      let placedNodeLabels = 0;

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < this.nodesByHubRank.length; i++) {
        if (isZoomedOut && placedNodeLabels >= maxZoomedOutLabels) break;

        const node = this.nodesByHubRank[i];
        const x = node.x;
        const y = node.y;
        if (typeof x !== 'number' || typeof y !== 'number') continue;
        if (x < minX || x > maxX || y < minY || y > maxY) continue;

        const formatted = this.getFormattedNodeLabel(node);
        const text = showSubtitles ? formatted.full : formatted.truncated;
        if (!text) continue;

        const hasSubtitle =
          showSubtitles
          && node.primaryLabel !== 'Node'
          && node.primaryLabel !== text;

        const screenTextW = this.textWidthCache.measureCanvasText(
          ctx,
          text,
          screenFontSize,
          '500',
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

        if (!this.collisionGrid.tryPlace(sx - screenPillW / 2, syTop, screenPillW, screenPillH, 4)) {
          continue;
        }
        placedNodeLabels++;

        const worldPillW = screenPillW / globalScale;
        const worldPillH = screenPillH / globalScale;
        const worldTopY = y + nodeRadius + 3 / globalScale;
        const worldRadius = 4 / globalScale;

        drawRoundedRect(ctx, x - worldPillW / 2, worldTopY, worldPillW, worldPillH, worldRadius);
        ctx.fillStyle = tokens.labelBgColor;
        ctx.fill();
        ctx.lineWidth = 0.75 / globalScale;
        ctx.strokeStyle = tokens.labelBorderColor;
        ctx.stroke();

        ctx.font = `500 ${worldFontSize}px ${LABEL_FONT_FAMILY}`;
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

        // Compute exact midpoint (accounting for quadratic/cubic Bezier curvature)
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

        // Skip short edges where the label would overflow the link span
        const isSelfLoop = start.id === end.id;
        if (!isSelfLoop) {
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
        ctx.lineWidth = 0.75 / globalScale;
        ctx.strokeStyle = tokens.edgeLabelBorderColor;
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
