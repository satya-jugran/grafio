export interface VisualizerNodeData {
  id: string;
  labels: readonly string[];
  properties?: Readonly<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface VisualizerEdgeData {
  id: string;
  sourceId: string;
  targetId: string;
  type: string;
  properties?: Readonly<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface VisualizerNode {
  id: string;
  labels: readonly string[];
  primaryLabel: string;
  displayLabel: string;
  degree: number;
  hubRank: number;
  data?: VisualizerNodeData;
  x?: number;
  y?: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  fx?: number;
  fy?: number;
  fz?: number;
}

export interface VisualizerLink {
  id: string;
  source: string | VisualizerNode;
  target: string | VisualizerNode;
  type: string;
  curvature: number;
  data?: VisualizerEdgeData;
}

export interface VisualizerGraphData {
  nodes: VisualizerNode[];
  links: VisualizerLink[];
  adjacency: ReadonlyMap<string, ReadonlySet<string>>;
  incidentLinks: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface CypherVisualizerResult {
  rows?: ReadonlyArray<Readonly<Record<string, unknown>>>;
}

export type VisualizerMode = '2d' | '3d';
export type VisualizerThemeMode = 'light' | 'dark' | 'auto';
export type ResolvedThemeMode = 'light' | 'dark';
export type VisualizerPerformanceMode = 'auto' | 'quality' | 'fast';
export type VisualizerForceEngine = 'auto' | 'd3' | 'ngraph';

export interface VisualizerThemeTokens {
  mode: ResolvedThemeMode;
  background: string;
  linkColor: string;
  linkHighlightColor: string;
  linkDimColor: string;
  arrowColor: string;
  nodeStrokeColor: string;
  labelTextColor: string;
  labelSecondaryColor: string;
  labelBgColor: string;
  labelBorderColor: string;
  labelHaloColor: string;
  edgeLabelTextColor: string;
  edgeLabelBgColor: string;
  edgeLabelBorderColor: string;
  tooltipBgColor: string;
  tooltipTextColor: string;
  tooltipBorderColor: string;
  tooltipCodeBgColor: string;
}

export interface VisualizerOptions {
  mode?: VisualizerMode;
  theme?: VisualizerThemeMode;
  showArrows?: boolean;
  showTooltips?: boolean;
  showNodeLabels?: boolean;
  showEdgeLabels?: boolean;
  nodeSizeByDegree?: boolean;
  focusOnHover?: boolean;
  maxLabelLength?: number;
  labelZoomThreshold?: number;
  edgeLabelZoomThreshold?: number;
  nodeLabelFormatter?: (node: VisualizerNode) => string;
  edgeLabelFormatter?: (link: VisualizerLink) => string;
  forceEngine?: VisualizerForceEngine;
  performanceMode?: VisualizerPerformanceMode;
  onNodeClick?: (node: VisualizerNode) => void;
  onLinkClick?: (link: VisualizerLink) => void;
  onSelectionChange?: (node: VisualizerNode | null) => void;
}

export interface VisualizerStats {
  nodes: number;
  links: number;
}

export interface ResolvedVisualizerOptions {
  mode: VisualizerMode;
  theme: VisualizerThemeMode;
  showArrows: boolean;
  showTooltips: boolean;
  showNodeLabels: boolean;
  showEdgeLabels: boolean;
  nodeSizeByDegree: boolean;
  focusOnHover: boolean;
  maxLabelLength: number;
  labelZoomThreshold: number;
  edgeLabelZoomThreshold: number;
  nodeLabelFormatter?: (node: VisualizerNode) => string;
  edgeLabelFormatter?: (link: VisualizerLink) => string;
  forceEngine: VisualizerForceEngine;
  performanceMode: VisualizerPerformanceMode;
  onNodeClick?: (node: VisualizerNode) => void;
  onLinkClick?: (link: VisualizerLink) => void;
  onSelectionChange?: (node: VisualizerNode | null) => void;
}
