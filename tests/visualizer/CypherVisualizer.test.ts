import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { extractGraphData } from '../../visualizer/src/extractGraphData';
import {
  EMPTY_FOCUS_NEIGHBORHOOD,
  computeFocusNeighborhood,
} from '../../visualizer/src/focusState';
import {
  LabelCollisionGrid,
  TextWidthCache,
  formatEdgeLabel,
  formatNodeLabel,
  resolveRawNodeDisplayLabel,
  truncateLabel,
} from '../../visualizer/src/labelEngine';
import {
  OverlayLabelLayer,
  multiplyMat4ColumnMajor,
  projectWorld3DToScreen,
  renderOverlayLabelsToContext,
  type OverlayCanvasContextLike,
} from '../../visualizer/src/overlayLabels';
import { computePhysicsPreset } from '../../visualizer/src/physicsPresets';
import {
  DARK_THEME_TOKENS,
  LIGHT_THEME_TOKENS,
  getContrastTextColor,
  getThemeTokens,
  hexToRgba,
} from '../../visualizer/src/theme';
import { CypherVisualizer } from '../../visualizer/src/index';
import type { VisualizerLink, VisualizerNode } from '../../visualizer/src/types';

// --- Virtual mocks for dynamic renderer imports ---

type AnyMock = jest.Mock<(...args: any[]) => any>;

interface MockForceControl {
  strength: AnyMock;
  distanceMax: AnyMock;
  theta: AnyMock;
  distance: AnyMock;
}

interface MockGraphInstance {
  kind: '2d' | '3d';
  rendererConfig?: { antialias?: boolean; powerPreference?: string };
  chargeForce: MockForceControl;
  linkForce: MockForceControl;
  mockCamera: {
    position: { x: number; y: number; z: number };
    quaternion: { x: number; y: number; z: number; w: number };
    projectionMatrix: { elements: number[] };
    matrixWorldInverse: { elements: number[] };
    updateMatrixWorld: AnyMock;
  };
  width: AnyMock;
  height: AnyMock;
  backgroundColor: AnyMock;
  nodeRelSize: AnyMock;
  nodeVal: AnyMock;
  nodeColor: AnyMock;
  nodeLabel: AnyMock;
  linkColor: AnyMock;
  linkOpacity: AnyMock;
  linkWidth: AnyMock;
  linkLabel: AnyMock;
  linkCurvature: AnyMock;
  onNodeClick: AnyMock;
  onNodeHover: AnyMock;
  onNodeDrag: AnyMock;
  onNodeDragEnd: AnyMock;
  onLinkClick: AnyMock;
  onBackgroundClick: AnyMock;
  onEngineTick: AnyMock;
  graphData: AnyMock;
  autoPauseRedraw: AnyMock;
  warmupTicks: AnyMock;
  cooldownTicks: AnyMock;
  cooldownTime: AnyMock;
  d3AlphaDecay: AnyMock;
  d3VelocityDecay: AnyMock;
  d3Force: AnyMock;
  d3ReheatSimulation: AnyMock;
  forceEngine: AnyMock;
  nodeResolution: AnyMock;
  linkDirectionalArrowLength: AnyMock;
  linkDirectionalArrowRelPos: AnyMock;
  linkDirectionalArrowColor: AnyMock;
  linkDirectionalArrowResolution: AnyMock;
  onRenderFramePost: AnyMock;
  screen2GraphCoords: AnyMock;
  graph2ScreenCoords: AnyMock;
  camera: AnyMock;
  zoomToFit: AnyMock;
  refresh: AnyMock;
  _destructor: AnyMock;
}

const IDENTITY_MAT4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const created2DInstances: MockGraphInstance[] = [];
const created3DInstances: MockGraphInstance[] = [];

let gate2D: Promise<void> | null = null;
let gate3D: Promise<void> | null = null;
let fail2DImport = false;

function createMockGraphInstance(
  kind: '2d' | '3d',
  rendererConfig?: { antialias?: boolean; powerPreference?: string },
): MockGraphInstance {
  const chargeForce: MockForceControl = {
    strength: jest.fn(),
    distanceMax: jest.fn(),
    theta: jest.fn(),
    distance: jest.fn(),
  };
  chargeForce.strength.mockReturnValue(chargeForce);
  chargeForce.distanceMax.mockReturnValue(chargeForce);
  chargeForce.theta.mockReturnValue(chargeForce);

  const linkForce: MockForceControl = {
    strength: jest.fn(),
    distanceMax: jest.fn(),
    theta: jest.fn(),
    distance: jest.fn(),
  };
  linkForce.distance.mockReturnValue(linkForce);

  const mockCamera = {
    position: { x: 0, y: 0, z: 200 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    projectionMatrix: { elements: IDENTITY_MAT4.slice() },
    matrixWorldInverse: { elements: IDENTITY_MAT4.slice() },
    updateMatrixWorld: jest.fn(),
  };

  const inst = {
    kind,
    rendererConfig,
    chargeForce,
    linkForce,
    mockCamera,
  } as unknown as MockGraphInstance;

  const chainable = (): AnyMock => jest.fn(() => inst);

  inst.width = chainable();
  inst.height = chainable();
  inst.backgroundColor = chainable();
  inst.nodeRelSize = chainable();
  inst.nodeVal = chainable();
  inst.nodeColor = chainable();
  inst.nodeLabel = chainable();
  inst.linkColor = chainable();
  inst.linkOpacity = chainable();
  inst.linkWidth = chainable();
  inst.linkLabel = chainable();
  inst.linkCurvature = chainable();
  inst.onNodeClick = chainable();
  inst.onNodeHover = chainable();
  inst.onNodeDrag = chainable();
  inst.onNodeDragEnd = chainable();
  inst.onLinkClick = chainable();
  inst.onBackgroundClick = chainable();
  inst.onEngineTick = chainable();
  inst.graphData = chainable();
  inst.autoPauseRedraw = chainable();
  inst.warmupTicks = chainable();
  inst.cooldownTicks = chainable();
  inst.cooldownTime = chainable();
  inst.d3AlphaDecay = chainable();
  inst.d3VelocityDecay = chainable();
  inst.d3Force = jest.fn((name: string) => {
    if (name === 'charge') return chargeForce;
    if (name === 'link') return linkForce;
    return undefined;
  });
  inst.d3ReheatSimulation = chainable();
  inst.forceEngine = chainable();
  inst.nodeResolution = chainable();
  inst.linkDirectionalArrowLength = chainable();
  inst.linkDirectionalArrowRelPos = chainable();
  inst.linkDirectionalArrowColor = chainable();
  inst.linkDirectionalArrowResolution = chainable();
  inst.onRenderFramePost = chainable();
  inst.screen2GraphCoords = jest.fn((x: number, y: number) => ({ x, y }));
  inst.graph2ScreenCoords = jest.fn((x: number, y: number) => ({ x: x + 400, y: 300 - y }));
  inst.camera = jest.fn(() => mockCamera);
  inst.zoomToFit = chainable();
  inst.refresh = chainable();
  inst._destructor = jest.fn();

  return inst;
}

const mockForceGraph2D = jest.fn(() => (_container: HTMLElement) => {
  const inst = createMockGraphInstance('2d');
  created2DInstances.push(inst);
  return inst;
});

const mockForceGraph3D = jest.fn(
  (config?: { rendererConfig?: { antialias?: boolean; powerPreference?: string } }) =>
    (_container: HTMLElement) => {
      const inst = createMockGraphInstance('3d', config?.rendererConfig);
      created3DInstances.push(inst);
      return inst;
    },
);

jest.mock(
  'force-graph',
  () => ({
    __esModule: true,
    default: mockForceGraph2D,
    get then() {
      if (fail2DImport) {
        return (_resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
          reject(new Error('Simulated 2D chunk load failure'));
        };
      }
      if (!gate2D) return undefined;
      const activeGate = gate2D;
      return (resolve: (v: unknown) => void) => {
        activeGate.then(() => resolve({ __esModule: true, default: mockForceGraph2D }));
      };
    },
  }),
  { virtual: true },
);

jest.mock(
  '3d-force-graph',
  () => ({
    __esModule: true,
    default: mockForceGraph3D,
    get then() {
      if (!gate3D) return undefined;
      const activeGate = gate3D;
      return (resolve: (v: unknown) => void) => {
        activeGate.then(() => resolve({ __esModule: true, default: mockForceGraph3D }));
      };
    },
  }),
  { virtual: true },
);

async function flushMicrotasks(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeSyntheticResult(nodeCount: number, linkCount: number) {
  const nodes = Array.from({ length: nodeCount }, (_, i) => ({
    id: `n${i}`,
    labels: ['NodeType'],
    properties: { name: `Node_${i}` },
  }));
  const rows: Array<Record<string, unknown>> = [];
  for (let e = 0; e < linkCount; e++) {
    const src = nodes[e % nodeCount];
    const tgt = nodes[(e * 7 + 1) % nodeCount];
    rows.push({
      a: src,
      b: tgt,
      r: {
        id: `e${e}`,
        sourceId: src.id,
        targetId: tgt.id,
        type: 'LINKS_TO',
        properties: {},
      },
    });
  }
  return { rows };
}

function createMockOverlayCtx(): {
  ctx: OverlayCanvasContextLike;
  drawnTexts: string[];
  clearCount: () => number;
} {
  const drawnTexts: string[] = [];
  let clears = 0;
  const ctx: OverlayCanvasContextLike = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: '',
    textBaseline: '',
    save: jest.fn(),
    restore: jest.fn(),
    setTransform: jest.fn(),
    clearRect: jest.fn(() => {
      clears++;
    }),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    quadraticCurveTo: jest.fn(),
    closePath: jest.fn(),
    fill: jest.fn(),
    stroke: jest.fn(),
    measureText: jest.fn((t: string) => ({ width: t.length * 6 })),
    fillText: jest.fn((t: string) => {
      drawnTexts.push(t);
    }),
  };
  return { ctx, drawnTexts, clearCount: () => clears };
}

describe('@grafio/visualizer extractGraphData', () => {
  it('synthesizes minimal stub nodes for dangling edge-only projections', () => {
    const result = extractGraphData([
      {
        r: {
          id: 'e1',
          sourceId: 'n1',
          targetId: 'n2',
          type: 'SYNAPSE',
          properties: { weight: 0.9 },
        },
      },
    ]);

    expect(result.links).toHaveLength(1);
    expect(result.links[0]).toMatchObject({
      id: 'e1',
      source: 'n1',
      target: 'n2',
      type: 'SYNAPSE',
      curvature: 0,
    });
    expect(result.nodes).toEqual([
      { id: 'n1', labels: [], primaryLabel: 'Node', displayLabel: 'n1', degree: 1, hubRank: 0 },
      { id: 'n2', labels: [], primaryLabel: 'Node', displayLabel: 'n2', degree: 1, hubRank: 1 },
    ]);
    expect(result.adjacency.get('n1')).toEqual(new Set(['n2']));
    expect(result.adjacency.get('n2')).toEqual(new Set(['n1']));
    expect(result.incidentLinks.get('n1')).toEqual(new Set(['e1']));
  });

  it('preserves hydrated nodes, resolves displayLabel from properties, and synthesizes missing stubs', () => {
    const nodeA = { id: 'a', labels: ['Memory', 'Entity'], properties: { title: 'Root Memory' } };
    const result = extractGraphData([
      {
        a: nodeA,
        r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'SYNAPSE', properties: {} },
      },
    ]);

    expect(result.nodes).toEqual([
      {
        id: 'a',
        labels: ['Memory', 'Entity'],
        primaryLabel: 'Memory',
        displayLabel: 'Root Memory',
        degree: 1,
        hubRank: 0,
        data: nodeA,
      },
      {
        id: 'b',
        labels: [],
        primaryLabel: 'Node',
        displayLabel: 'b',
        degree: 1,
        hubRank: 1,
      },
    ]);
  });

  it('deduplicates stub nodes across self-loops and shared missing endpoints with proper curvature', () => {
    const result = extractGraphData([
      { r: { id: 'e1', sourceId: 'x', targetId: 'x', type: 'SELF', properties: {} } },
      { r: { id: 'e2', sourceId: 'x', targetId: 'y', type: 'NEXT', properties: {} } },
    ]);

    expect(result.nodes).toEqual([
      { id: 'x', labels: [], primaryLabel: 'Node', displayLabel: 'x', degree: 3, hubRank: 0 },
      { id: 'y', labels: [], primaryLabel: 'Node', displayLabel: 'y', degree: 1, hubRank: 1 },
    ]);
    expect(result.links).toHaveLength(2);
    expect(result.links[0].curvature).toBe(0.4);
    expect(result.links[1].curvature).toBe(0);
  });

  it('prefers real nodes appearing in later rows over stub synthesis', () => {
    const nodeB = { id: 'b', labels: ['LTM'], properties: { name: 'Target' } };
    const result = extractGraphData([
      { r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'LINKS', properties: {} } },
      { b: nodeB },
    ]);

    expect(result.nodes).toEqual([
      {
        id: 'b',
        labels: ['LTM'],
        primaryLabel: 'LTM',
        displayLabel: 'Target',
        degree: 1,
        hubRank: 1,
        data: nodeB,
      },
      {
        id: 'a',
        labels: [],
        primaryLabel: 'Node',
        displayLabel: 'a',
        degree: 1,
        hubRank: 0,
      },
    ]);
  });

  it('handles circular nested projection objects safely without stack overflow', () => {
    const cyclic: Record<string, unknown> = {
      node: { id: 'n1', labels: ['Person'], properties: { name: 'Alice' } },
    };
    cyclic.self = cyclic;

    const result = extractGraphData([{ nested: cyclic }]);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].displayLabel).toBe('Alice');
  });

  it('computes symmetric curvature for parallel and bidirectional edges and deterministic hub ranks', () => {
    const result = extractGraphData([
      { r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'CALLS', properties: {} } },
      { r: { id: 'e2', sourceId: 'b', targetId: 'a', type: 'REPLIES', properties: {} } },
      { r: { id: 'e3', sourceId: 'a', targetId: 'c', type: 'CALLS', properties: {} } },
      { r: { id: 'e4', sourceId: 'a', targetId: 'c', type: 'CALLS', properties: {} } },
      { r: { id: 'e5', sourceId: 'a', targetId: 'c', type: 'CALLS', properties: {} } },
    ]);

    expect(result.links[0].curvature).toBe(-0.17);
    expect(result.links[1].curvature).toBe(-0.17);
    expect(result.links[2].curvature).toBe(-0.24);
    expect(result.links[3].curvature).toBe(0);
    expect(result.links[4].curvature).toBe(0.24);

    const byId = new Map(result.nodes.map((n) => [n.id, n]));
    expect(byId.get('a')?.hubRank).toBe(0);
    expect(byId.get('c')?.hubRank).toBe(1);
    expect(byId.get('b')?.hubRank).toBe(2);
  });
});

describe('@grafio/visualizer labelEngine & focusState', () => {
  it('resolves display labels in priority order: name -> title -> label -> id', () => {
    expect(resolveRawNodeDisplayLabel('id1', {
      id: 'id1',
      labels: ['Person'],
      properties: { name: 'Alice', title: 'Engineer', label: 'A' },
    })).toBe('Alice');

    expect(resolveRawNodeDisplayLabel('id2', {
      id: 'id2',
      labels: ['Doc'],
      properties: { name: '   ', title: 'Architecture Spec', label: 'Doc2' },
    })).toBe('Architecture Spec');

    expect(resolveRawNodeDisplayLabel('id3', {
      id: 'id3',
      labels: ['Tag'],
      properties: { label: 'priority-high' },
    })).toBe('priority-high');

    expect(resolveRawNodeDisplayLabel('raw-uuid-999', {
      id: 'raw-uuid-999',
      labels: ['Node'],
      properties: { count: 42 },
    })).toBe('raw-uuid-999');
  });

  it('truncates long labels cleanly with ellipsis and supports custom formatters', () => {
    expect(truncateLabel('short', 24)).toBe('short');
    expect(truncateLabel('This is a very long node identifier string', 16)).toBe('This is a very…');
    expect(truncateLabel('abc', 1)).toBe('…');
    expect(truncateLabel('abc', 0)).toBe('');

    const node = {
      id: 'n1',
      labels: ['Service'],
      primaryLabel: 'Service',
      displayLabel: 'AuthGatewayServicePrimaryCluster',
      degree: 4,
      hubRank: 0,
    };

    const formatted = formatNodeLabel(node, undefined, 14);
    expect(formatted.full).toBe('AuthGatewayServicePrimaryCluster');
    expect(formatted.truncated).toBe('AuthGatewaySe…');

    const custom = formatNodeLabel(node, (n) => `[${n.primaryLabel}] ${n.id}`, 24);
    expect(custom.full).toBe('[Service] n1');
    expect(custom.truncated).toBe('[Service] n1');

    const edgeFormatted = formatEdgeLabel(
      { id: 'e1', source: 'a', target: 'b', type: 'VERY_LONG_RELATIONSHIP_TYPE_NAME', curvature: 0 },
      undefined,
      12,
    );
    expect(edgeFormatted.truncated).toBe('VERY_LONG_R…');
  });

  it('prevents overlapping rectangles in LabelCollisionGrid and resets cleanly', () => {
    const grid = new LabelCollisionGrid(64);
    expect(grid.tryPlace(10, 10, 80, 20, 4)).toBe(true);
    expect(grid.tryPlace(50, 15, 80, 20, 4)).toBe(false);
    expect(grid.tryPlace(92, 10, 50, 20, 4)).toBe(false);
    expect(grid.tryPlace(100, 10, 50, 20, 4)).toBe(true);
    expect(grid.count).toBe(2);

    grid.reset();
    expect(grid.count).toBe(0);
    expect(grid.tryPlace(10, 10, 80, 20, 4)).toBe(true);
  });

  it('caches text widths at reference size and scales linearly without re-measuring', () => {
    const cache = new TextWidthCache(100);
    let calls = 0;
    const measure = (value: string) => {
      calls++;
      return value.length * 6;
    };

    expect(cache.getWidth('Alice', 10, '500:sans', measure)).toBe(30);
    expect(cache.getWidth('Alice', 20, '500:sans', measure)).toBe(60);
    expect(cache.getWidth('Alice', 5, '500:sans', measure)).toBe(15);
    expect(calls).toBe(1);
  });

  it('computes 1-hop focus neighborhood with hover taking precedence over selection', () => {
    const data = extractGraphData([
      { r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'KNOWS', properties: {} } },
      { r: { id: 'e2', sourceId: 'b', targetId: 'c', type: 'LIKES', properties: {} } },
    ]);

    expect(computeFocusNeighborhood(null, null, data, true)).toBe(EMPTY_FOCUS_NEIGHBORHOOD);
    expect(computeFocusNeighborhood('a', null, data, false)).toBe(EMPTY_FOCUS_NEIGHBORHOOD);

    const selectedOnly = computeFocusNeighborhood(null, 'a', data, true);
    expect(selectedOnly.activeNodeId).toBe('a');
    expect(selectedOnly.highlightedNodeIds).toEqual(new Set(['a', 'b']));
    expect(selectedOnly.highlightedLinkIds).toEqual(new Set(['e1']));

    const hoverOverridesSelection = computeFocusNeighborhood('b', 'a', data, true);
    expect(hoverOverridesSelection.activeNodeId).toBe('b');
    expect(hoverOverridesSelection.highlightedNodeIds).toEqual(new Set(['a', 'b', 'c']));
    expect(hoverOverridesSelection.highlightedLinkIds).toEqual(new Set(['e1', 'e2']));
  });
});

describe('@grafio/visualizer overlayLabels', () => {
  it('projects in-frustum 3D coordinates and rejects behind-camera / clipped points', () => {
    const out = new Float64Array(16);
    // Perspective-like matrix: w = -z (camera looking down -Z), x' = x, y' = y, z' = -z
    const proj = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, -0.5, -1,
      0, 0, 0, 0,
    ];
    multiplyMat4ColumnMajor(proj, IDENTITY_MAT4, out);

    // Point in front of camera (z = -2 => cw = 2, ndcX = 0.5, ndcY = 0, ndcZ = 0.5)
    const visible = projectWorld3DToScreen(1, 0, -2, out, 800, 600);
    expect(visible).not.toBeNull();
    expect(visible!.x).toBeCloseTo(600, 5);
    expect(visible!.y).toBeCloseTo(300, 5);

    // Point behind camera (z = +2 => cw = -2 <= 0) must be culled
    expect(projectWorld3DToScreen(0, 0, 2, out, 800, 600)).toBeNull();

    // Point way outside frustum (ndcX = 5) must be culled
    expect(projectWorld3DToScreen(10, 0, -2, out, 800, 600)).toBeNull();
  });

  it('prioritizes focused node + 1-hop neighbors, reveals labels on focus, and culls overlaps', () => {
    const data = extractGraphData([
      {
        a: { id: 'a', labels: ['Person'], properties: { name: 'Alice_Focused_Long_Name_For_Full_Display' } },
        b: { id: 'b', labels: ['Person'], properties: { name: 'Bob_Neighbor' } },
        r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'KNOWS', properties: {} },
      },
      {
        c: { id: 'c', labels: ['Person'], properties: { name: 'Carol_Unrelated' } },
      },
    ]);

    const positions = new Map<string, { x: number; y: number }>([
      ['a', { x: 200, y: 200 }],
      ['b', { x: 420, y: 200 }],
      ['c', { x: 600, y: 200 }],
    ]);
    const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
    const focus = computeFocusNeighborhood('a', null, data, true);
    const grid = new LabelCollisionGrid(64);
    const cache = new TextWidthCache(100);
    const { ctx, drawnTexts } = createMockOverlayCtx();

    // Even with showNodeLabels: false and showEdgeLabels: false, focusing 'a' reveals 'a', neighbor 'b', and incident edge 'KNOWS'
    const result = renderOverlayLabelsToContext(ctx, grid, cache, {
      width: 800,
      height: 600,
      dpr: 2,
      nodesByHubRank: data.nodes,
      links: data.links,
      nodeById,
      focus,
      showNodeLabels: false,
      showEdgeLabels: false,
      maxNodeLabels: 50,
      maxEdgeLabels: 20,
      themeTokens: DARK_THEME_TOKENS,
      fontFamily: 'sans-serif',
      getNodeLabel: (n) => formatNodeLabel(n, undefined, 16),
      getEdgeLabel: (l) => formatEdgeLabel(l, undefined, 16),
      getNodeColor: () => '#3b82f6',
      projectNode: (n) => positions.get(n.id) ?? null,
      projectLink: () => ({ midX: 310, midY: 160, screenLength: 220 }),
    });

    expect(result.placedNodeLabels).toBe(2);
    expect(result.placedEdgeLabels).toBe(1);
    // Active node gets full untruncated label; unrelated 'Carol' is suppressed during focus
    expect(drawnTexts).toEqual([
      'Alice_Focused_Long_Name_For_Full_Display',
      'Bob_Neighbor',
      'KNOWS',
    ]);
  });
});

describe('@grafio/visualizer physicsPresets & theme', () => {
  it('adapts simulation presets and overlay budgets by graph volume and performanceMode', () => {
    const small = computePhysicsPreset(80, 100, 'auto', 'auto');
    expect(small.tier).toBe('small');
    expect(small.forceEngine3D).toBe('d3');
    expect(small.autoSuppressEdgeLabels).toBe(false);
    expect(small.maxOverlayLabels3D).toBe(180);
    expect(small.maxOverlayEdgeLabels3D).toBe(80);

    const medium = computePhysicsPreset(400, 700, 'auto', 'auto');
    expect(medium.tier).toBe('medium');
    expect(medium.forceEngine3D).toBe('ngraph');
    expect(medium.warmupTicks).toBeGreaterThan(small.warmupTicks);
    expect(medium.maxOverlayLabels3D).toBe(120);
    expect(medium.maxOverlayEdgeLabels3D).toBe(50);

    const large = computePhysicsPreset(2000, 4000, 'auto', 'auto');
    expect(large.tier).toBe('large');
    expect(large.antialias3D).toBe(false);
    expect(large.autoSuppressEdgeLabels).toBe(true);
    expect(large.cooldownTime).toBeLessThan(small.cooldownTime);
    expect(large.maxOverlayLabels3D).toBe(80);
    expect(large.maxOverlayEdgeLabels3D).toBe(30);

    const qualityLarge = computePhysicsPreset(1200, 2000, 'quality', 'd3');
    expect(qualityLarge.tier).toBe('small');
    expect(qualityLarge.forceEngine3D).toBe('d3');
  });

  it('selects accessible contrast foreground colors and valid theme tokens', () => {
    expect(getContrastTextColor('#0f172a')).toBe('#ffffff');
    expect(getContrastTextColor('#84cc16')).toBe('#0f172a');
    expect(getContrastTextColor('#f59e0b')).toBe('#0f172a');
    expect(hexToRgba('#3b82f6', 0.5)).toBe('rgba(59, 130, 246, 0.5)');
    expect(getThemeTokens('dark').mode).toBe('dark');
    expect(getThemeTokens('light').mode).toBe('light');
  });
});

describe('@grafio/visualizer CypherVisualizer lifecycle, focus, theme observer & 3D overlay', () => {
  const originalGlobals = {
    window: (globalThis as Record<string, unknown>).window,
    document: (globalThis as Record<string, unknown>).document,
    ResizeObserver: (globalThis as Record<string, unknown>).ResizeObserver,
    MutationObserver: (globalThis as Record<string, unknown>).MutationObserver,
    requestAnimationFrame: (globalThis as Record<string, unknown>).requestAnimationFrame,
    cancelAnimationFrame: (globalThis as Record<string, unknown>).cancelAnimationFrame,
  };

  let resizeObserveSpy: AnyMock;
  let resizeDisconnectSpy: AnyMock;
  let mutationCallback: (() => void) | null;
  let mutationDisconnectSpy: AnyMock;
  let mediaListeners: Set<() => void>;
  let currentDocTheme: string | null;
  let prefersDarkScheme: boolean;
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelRafSpy: AnyMock;
  let mockContainer: HTMLElement;
  let overlayCanvasCtx: ReturnType<typeof createMockOverlayCtx>;
  let appendedChildren: unknown[];
  let computedPositions: WeakMap<object, string>;

  beforeEach(() => {
    created2DInstances.length = 0;
    created3DInstances.length = 0;
    gate2D = null;
    gate3D = null;
    fail2DImport = false;
    mockForceGraph2D.mockClear();
    mockForceGraph3D.mockClear();

    resizeObserveSpy = jest.fn();
    resizeDisconnectSpy = jest.fn();
    mutationCallback = null;
    mutationDisconnectSpy = jest.fn();
    mediaListeners = new Set();
    currentDocTheme = 'light';
    prefersDarkScheme = false;
    rafCallbacks = new Map();
    nextRafId = 1;
    cancelRafSpy = jest.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    overlayCanvasCtx = createMockOverlayCtx();
    appendedChildren = [];
    computedPositions = new WeakMap();

    class MockResizeObserver {
      public observe = resizeObserveSpy;
      public disconnect = resizeDisconnectSpy;
    }

    class MockMutationObserver {
      constructor(cb: () => void) {
        mutationCallback = cb;
      }
      public observe = jest.fn();
      public disconnect = mutationDisconnectSpy;
    }

    (globalThis as Record<string, unknown>).window = {
      devicePixelRatio: 2,
      getComputedStyle: jest.fn((el: Record<string, unknown>) => ({
        position: computedPositions.get(el) ?? ((el.style as Record<string, string>)?.position || 'static'),
        backgroundColor: 'rgba(0, 0, 0, 0)',
      })),
      matchMedia: jest.fn(() => ({
        get matches() {
          return prefersDarkScheme;
        },
        addEventListener: (_ev: string, fn: () => void) => mediaListeners.add(fn),
        removeEventListener: (_ev: string, fn: () => void) => mediaListeners.delete(fn),
      })),
    };

    (globalThis as Record<string, unknown>).document = {
      documentElement: {
        getAttribute: (name: string) => (name === 'data-theme' ? currentDocTheme : null),
        classList: { contains: () => false },
      },
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          const canvasEl: Record<string, unknown> = {
            width: 0,
            height: 0,
            style: {},
            attributes: {} as Record<string, string>,
            parentNode: null,
            setAttribute: function (k: string, v: string) {
              (this.attributes as Record<string, string>)[k] = v;
            },
            getContext: () => overlayCanvasCtx.ctx,
          };
          return canvasEl;
        }
        return { style: {} };
      },
    };

    (globalThis as Record<string, unknown>).ResizeObserver = MockResizeObserver;
    (globalThis as Record<string, unknown>).MutationObserver = MockMutationObserver;
    (globalThis as Record<string, unknown>).requestAnimationFrame = jest.fn(
      (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      },
    );
    (globalThis as Record<string, unknown>).cancelAnimationFrame = cancelRafSpy;

    mockContainer = {
      clientWidth: 800,
      clientHeight: 600,
      innerHTML: '',
      style: {},
      parentElement: null,
      appendChild: (child: Record<string, unknown>) => {
        child.parentNode = mockContainer;
        appendedChildren.push(child);
        return child;
      },
      removeChild: (child: Record<string, unknown>) => {
        const idx = appendedChildren.indexOf(child);
        if (idx >= 0) appendedChildren.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
    } as unknown as HTMLElement;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalGlobals)) {
      if (value === undefined) {
        delete (globalThis as Record<string, unknown>)[key];
      } else {
        (globalThis as Record<string, unknown>)[key] = value;
      }
    }
    jest.restoreAllMocks();
  });

  function runOneRafTick(): void {
    const entries = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of entries) {
      cb(16);
    }
  }

  it('calls _destructor on the previous instance when setMode switches 2D <-> 3D and cleans up overlay', async () => {
    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'dark' });
    await flushMicrotasks();

    expect(created2DInstances).toHaveLength(1);
    const first2D = created2DInstances[0];
    expect(first2D._destructor).not.toHaveBeenCalled();

    viz.setMode('3d');
    await flushMicrotasks();

    expect(first2D._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(1);
    expect(appendedChildren).toHaveLength(1); // 3D overlay canvas mounted
    const first3D = created3DInstances[0];

    viz.setMode('2d');
    await flushMicrotasks();

    expect(first3D._destructor).toHaveBeenCalledTimes(1);
    expect(appendedChildren).toHaveLength(0); // 3D overlay canvas removed cleanly
    expect(created2DInstances).toHaveLength(2);

    viz.destroy();
    expect(created2DInstances[1]._destructor).toHaveBeenCalledTimes(1);
    expect(resizeDisconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('discards stale initToken result when setMode("3d") is superseded by setMode("2d") before 3D import resolves', async () => {
    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'light' });
    await flushMicrotasks();
    expect(created2DInstances).toHaveLength(1);

    const deferred3D = createDeferred();
    gate3D = deferred3D.promise;

    viz.setMode('3d');
    viz.setMode('2d');
    await flushMicrotasks();

    expect(created2DInstances[0]._destructor).toHaveBeenCalledTimes(1);
    expect(created2DInstances).toHaveLength(2);
    expect(created3DInstances).toHaveLength(0);

    gate3D = null;
    deferred3D.resolve();
    await flushMicrotasks();

    expect(created3DInstances).toHaveLength(0);
    expect(created2DInstances).toHaveLength(2);
    expect(created2DInstances[1]._destructor).not.toHaveBeenCalled();

    viz.destroy();
  });

  it('buffers render() calls during pending async init and delivers data once initialized', async () => {
    const deferred2D = createDeferred();
    gate2D = deferred2D.promise;

    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'light' });
    viz.render({
      rows: [
        {
          n: { id: 'a', labels: ['Person'], properties: { name: 'Alice' } },
          m: { id: 'b', labels: ['Person'], properties: { name: 'Bob' } },
          r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'KNOWS', properties: {} },
        },
      ],
    });

    expect(created2DInstances).toHaveLength(0);

    gate2D = null;
    deferred2D.resolve();
    await flushMicrotasks();

    expect(created2DInstances).toHaveLength(1);
    expect(created2DInstances[0].graphData).toHaveBeenCalledTimes(1);
    const passed = created2DInstances[0].graphData.mock.calls[0][0] as {
      nodes: VisualizerNode[];
      links: VisualizerLink[];
    };
    expect(passed.nodes).toHaveLength(2);
    expect(passed.links).toHaveLength(1);

    viz.destroy();
  });

  it('creates no instance when destroy() is called while async import is pending', async () => {
    const deferred2D = createDeferred();
    gate2D = deferred2D.promise;

    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'light' });
    viz.destroy();

    gate2D = null;
    deferred2D.resolve();
    await flushMicrotasks();

    expect(created2DInstances).toHaveLength(0);
    expect(resizeDisconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('updates visual options live without recreating instance and re-applies physics + reheats on performanceMode change', async () => {
    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'light', showNodeLabels: false });
    await flushMicrotasks();

    expect(created2DInstances).toHaveLength(1);
    const inst = created2DInstances[0];

    viz.updateOptions({ showNodeLabels: true, showArrows: true });
    expect(created2DInstances).toHaveLength(1);
    expect(inst._destructor).not.toHaveBeenCalled();
    expect(inst.d3ReheatSimulation).not.toHaveBeenCalled();

    inst.d3AlphaDecay.mockClear();
    inst.chargeForce.strength.mockClear();
    viz.updateOptions({ performanceMode: 'fast' });

    expect(created2DInstances).toHaveLength(1);
    expect(inst._destructor).not.toHaveBeenCalled();
    expect(inst.d3AlphaDecay).toHaveBeenCalledWith(0.055);
    expect(inst.chargeForce.strength).toHaveBeenCalledWith(-90);
    expect(inst.d3ReheatSimulation).toHaveBeenCalledTimes(1);

    viz.destroy();
  });

  it('re-initializes 3D instance when forceEngine or antialias3D changes and avoids linkWidth cylinders in 3D', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '3d',
      theme: 'dark',
      showEdgeLabels: true,
    });
    await flushMicrotasks();

    expect(created3DInstances).toHaveLength(1);
    const first3D = created3DInstances[0];

    viz.render(makeSyntheticResult(400, 600));
    expect(first3D.refresh).not.toHaveBeenCalled();
    expect(first3D.forceEngine).toHaveBeenLastCalledWith('ngraph');
    expect(first3D.linkWidth).not.toHaveBeenCalled();
    expect(first3D.linkOpacity).toHaveBeenLastCalledWith(0.85);

    viz.updateOptions({ forceEngine: 'd3' });
    await flushMicrotasks();

    expect(first3D._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(2);
    const second3D = created3DInstances[1];
    expect(second3D.forceEngine).toHaveBeenLastCalledWith('d3');
    expect(second3D.rendererConfig?.antialias).toBe(true);

    viz.updateOptions({ performanceMode: 'fast' });
    await flushMicrotasks();

    expect(second3D._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(3);
    const third3D = created3DInstances[2];
    expect(third3D.rendererConfig?.antialias).toBe(false);

    viz.destroy();
  });

  it('enables degree-based node sizing by default and supports focus dimming + click selection + clearSelection', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '2d',
      theme: 'light',
      showNodeLabels: false,
    });
    await flushMicrotasks();

    viz.render({
      rows: [
        {
          a: { id: 'a', labels: ['Person'], properties: { name: 'Alice' } },
          b: { id: 'b', labels: ['Person'], properties: { name: 'Bob' } },
          r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'KNOWS', properties: {} },
        },
        {
          c: { id: 'c', labels: ['Person'], properties: { name: 'Carol' } },
          d: { id: 'd', labels: ['Person'], properties: { name: 'Dave' } },
          r2: { id: 'e2', sourceId: 'c', targetId: 'd', type: 'WORKS_WITH', properties: {} },
        },
      ],
    });

    const inst2D = created2DInstances[0];
    const passed = inst2D.graphData.mock.calls[0][0] as {
      nodes: VisualizerNode[];
      links: VisualizerLink[];
    };
    const [nodeA, , nodeC] = passed.nodes;
    const [linkE1, linkE2] = passed.links;

    // Default degree-based sizing scales nodeVal > 1 for connected nodes
    const nodeValFn = inst2D.nodeVal.mock.calls[inst2D.nodeVal.mock.calls.length - 1][0] as (
      n: VisualizerNode,
    ) => number;
    expect(nodeValFn(nodeA)).toBeGreaterThan(1);

    // Hover nodeA -> nodeC is dimmed to rgba(..., 0.16), linkE1 is highlighted & widened
    const onNodeHover = inst2D.onNodeHover.mock.calls[0][0] as (n: VisualizerNode | null) => void;
    onNodeHover(nodeA);

    const nodeColorFn = inst2D.nodeColor.mock.calls[inst2D.nodeColor.mock.calls.length - 1][0] as (
      n: VisualizerNode,
    ) => string;
    const linkColorFn = inst2D.linkColor.mock.calls[inst2D.linkColor.mock.calls.length - 1][0] as (
      l: VisualizerLink,
    ) => string;
    const linkWidthFn = inst2D.linkWidth.mock.calls[inst2D.linkWidth.mock.calls.length - 1][0] as (
      l: VisualizerLink,
    ) => number;

    expect(nodeColorFn(nodeA)).toMatch(/^#/);
    expect(nodeColorFn(nodeC)).toContain('0.16');
    expect(linkColorFn(linkE1)).toBe(LIGHT_THEME_TOKENS.linkHighlightColor);
    expect(linkColorFn(linkE2)).toBe(LIGHT_THEME_TOKENS.linkDimColor);
    expect(linkWidthFn(linkE1)).toBe(2.2);
    expect(linkWidthFn(linkE2)).toBe(1);

    // Leaving hover clears dimming; clicking nodeA locks selection until clearSelection()
    onNodeHover(null);
    const onNodeClick = inst2D.onNodeClick.mock.calls[0][0] as (n: VisualizerNode) => void;
    onNodeClick(nodeA);
    const afterClickLinkColor = inst2D.linkColor.mock.calls[inst2D.linkColor.mock.calls.length - 1][0] as (
      l: VisualizerLink,
    ) => string;
    expect(afterClickLinkColor(linkE1)).toBe(LIGHT_THEME_TOKENS.linkHighlightColor);

    viz.clearSelection();
    const afterClearLinkColor = inst2D.linkColor.mock.calls[inst2D.linkColor.mock.calls.length - 1][0] as (
      l: VisualizerLink,
    ) => string;
    expect(afterClearLinkColor(linkE1)).toBe(LIGHT_THEME_TOKENS.linkColor);

    // Disabling degree sizing resets nodeVal to 1
    viz.updateOptions({ nodeSizeByDegree: false });
    const flatNodeValFn = inst2D.nodeVal.mock.calls[inst2D.nodeVal.mock.calls.length - 1][0] as (
      n: VisualizerNode,
    ) => number;
    expect(flatNodeValFn(nodeA)).toBe(1);

    viz.destroy();
  });

  it('observes live document data-theme changes in auto theme mode and cleans up watchers on destroy()', async () => {
    currentDocTheme = 'light';
    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'auto' });
    await flushMicrotasks();

    const inst2D = created2DInstances[0];
    expect(inst2D.backgroundColor).toHaveBeenLastCalledWith(LIGHT_THEME_TOKENS.background);
    expect(mutationCallback).not.toBeNull();
    expect(mediaListeners.size).toBe(1);

    // Simulate user clicking Docusaurus dark-mode toggle
    currentDocTheme = 'dark';
    mutationCallback!();

    expect(inst2D.backgroundColor).toHaveBeenLastCalledWith(DARK_THEME_TOKENS.background);

    // Switching to an explicit theme immediately disconnects MutationObserver and matchMedia listener
    viz.updateOptions({ theme: 'light' });
    expect(mutationDisconnectSpy).toHaveBeenCalledTimes(1);
    expect(mediaListeners.size).toBe(0);
    expect(inst2D.backgroundColor).toHaveBeenLastCalledWith(LIGHT_THEME_TOKENS.background);

    // Switching back to auto with no data-theme attribute responds live to matchMedia change events
    currentDocTheme = null;
    prefersDarkScheme = false;
    viz.updateOptions({ theme: 'auto' });
    expect(mediaListeners.size).toBe(1);
    expect(inst2D.backgroundColor).toHaveBeenLastCalledWith(LIGHT_THEME_TOKENS.background);

    prefersDarkScheme = true;
    for (const listener of mediaListeners) {
      listener();
    }
    expect(inst2D.backgroundColor).toHaveBeenLastCalledWith(DARK_THEME_TOKENS.background);

    viz.destroy();
    expect(mutationDisconnectSpy).toHaveBeenCalledTimes(2);
    expect(mediaListeners.size).toBe(0);
  });

  it('mounts OverlayLabelLayer inside .scene-container before .float-tooltip-kap without z-index and preserves stylesheet positioning', () => {
    const createMockEl = (className: string, inlinePos = '') => {
      const children: Array<Record<string, unknown>> = [];
      const el: Record<string, unknown> = {
        className,
        style: { position: inlinePos },
        parentNode: null,
        children,
        get firstChild() {
          return children[0] ?? null;
        },
        appendChild(child: Record<string, unknown>) {
          child.parentNode = el;
          children.push(child);
          return child;
        },
        insertBefore(child: Record<string, unknown>, ref: Record<string, unknown> | null) {
          child.parentNode = el;
          const idx = ref ? children.indexOf(ref) : -1;
          if (idx >= 0) {
            children.splice(idx, 0, child);
          } else {
            children.push(child);
          }
          return child;
        },
        removeChild(child: Record<string, unknown>) {
          const idx = children.indexOf(child);
          if (idx >= 0) children.splice(idx, 1);
          child.parentNode = null;
          return child;
        },
        querySelector(selector: string): Record<string, unknown> | null {
          const cls = selector.replace(/^\./, '');
          for (const c of children) {
            if (c.className === cls) return c;
          }
          return null;
        },
      };
      return el;
    };

    // Case 1: 3D `.scene-container` with `.float-tooltip-kap` and stylesheet-positioned outer host
    const outerHost = createMockEl('graph-wrapper', '');
    computedPositions.set(outerHost, 'absolute'); // from stylesheet, inline style.position is ''

    const sceneContainer = createMockEl('scene-container', 'relative');
    computedPositions.set(sceneContainer, 'relative');
    const navInfo = createMockEl('scene-nav-info');
    const tooltipEl = createMockEl('float-tooltip-kap');
    const webglCanvas = createMockEl('webgl-canvas');
    (sceneContainer.appendChild as (c: Record<string, unknown>) => void)(navInfo);
    (sceneContainer.appendChild as (c: Record<string, unknown>) => void)(tooltipEl);
    (sceneContainer.appendChild as (c: Record<string, unknown>) => void)(webglCanvas);
    (outerHost.appendChild as (c: Record<string, unknown>) => void)(sceneContainer);

    const layer = new OverlayLabelLayer(outerHost as unknown as HTMLElement);
    const sceneChildren = sceneContainer.children as Array<Record<string, unknown>>;
    const overlayIdx = sceneChildren.findIndex(
      (c) => (c.attributes as Record<string, string> | undefined)?.['data-grafio-overlay'] === 'true',
    );
    const tooltipIdx = sceneChildren.indexOf(tooltipEl);

    expect(overlayIdx).toBeGreaterThanOrEqual(0);
    expect(overlayIdx).toBeLessThan(tooltipIdx); // Overlay sits strictly before tooltip in DOM order
    expect((sceneChildren[overlayIdx].style as Record<string, unknown>).zIndex).toBeUndefined();
    expect((outerHost.style as Record<string, string>).position).toBe(''); // Outer host untouched

    layer.destroy();
    expect(sceneChildren.some((c) => (c.attributes as Record<string, string> | undefined)?.['data-grafio-overlay'] === 'true')).toBe(false);

    // Case 2: Stylesheet `position: absolute` container without `.scene-container` is NOT overwritten
    const absHost = createMockEl('abs-host', '');
    computedPositions.set(absHost, 'absolute');
    const absLayer = new OverlayLabelLayer(absHost as unknown as HTMLElement);
    expect((absHost.style as Record<string, string>).position).toBe('');
    absLayer.destroy();
    expect((absHost.style as Record<string, string>).position).toBe('');

    // Case 3: `position: static` container gets temporary `relative` and restores original inline value on destroy()
    const staticHost = createMockEl('static-host', '');
    computedPositions.set(staticHost, 'static');
    const staticLayer = new OverlayLabelLayer(staticHost as unknown as HTMLElement);
    expect((staticHost.style as Record<string, string>).position).toBe('relative');
    staticLayer.destroy();
    expect((staticHost.style as Record<string, string>).position).toBe('');
  });

  it('supports end-to-end 3D hover dimming (without linkWidth), overlay focus reveal, large-graph hover guard, and live DPR updates', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '3d',
      theme: 'dark',
      showNodeLabels: false,
      showEdgeLabels: false,
    });
    await flushMicrotasks();

    viz.render({
      rows: [
        {
          a: { id: 'a', labels: ['Service'], properties: { name: 'Gateway' } },
          b: { id: 'b', labels: ['Service'], properties: { name: 'Database' } },
          r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'QUERIES', properties: {} },
        },
        {
          c: { id: 'c', labels: ['Service'], properties: { name: 'Isolated' } },
        },
      ],
    });

    const inst3D = created3DInstances[0];
    const passed = inst3D.graphData.mock.calls[0][0] as {
      nodes: VisualizerNode[];
      links: VisualizerLink[];
    };
    passed.nodes[0].x = -0.3;
    passed.nodes[0].y = 0;
    passed.nodes[0].z = 0;
    passed.nodes[1].x = 0.35;
    passed.nodes[1].y = 0;
    passed.nodes[1].z = 0;
    passed.nodes[2].x = 0.7;
    passed.nodes[2].y = 0;
    passed.nodes[2].z = 0;

    // Initial tick with labels off and no focus draws nothing
    runOneRafTick();
    expect(overlayCanvasCtx.drawnTexts).toEqual([]);

    // Hover node 'a' in 3D: dims 'c', highlights 'e1', never calls linkWidth, and reveals focused labels on overlay
    const onNodeHover = inst3D.onNodeHover.mock.calls[0][0] as (n: VisualizerNode | null) => void;
    onNodeHover(passed.nodes[0]);

    const nodeColorFn = inst3D.nodeColor.mock.calls[inst3D.nodeColor.mock.calls.length - 1][0] as (
      n: VisualizerNode,
    ) => string;
    const linkColorFn = inst3D.linkColor.mock.calls[inst3D.linkColor.mock.calls.length - 1][0] as (
      l: VisualizerLink,
    ) => string;
    expect(nodeColorFn(passed.nodes[2])).toContain('0.16');
    expect(linkColorFn(passed.links[0])).toBe(DARK_THEME_TOKENS.linkHighlightColor);
    expect(inst3D.linkWidth).not.toHaveBeenCalled();

    runOneRafTick();
    expect(overlayCanvasCtx.drawnTexts).toEqual(['Gateway', 'Database', 'QUERIES']);

    // Changing display scale (devicePixelRatio) triggers resize + redraw on the next RAF tick
    const clearsBeforeDpr = overlayCanvasCtx.clearCount();
    ((globalThis as Record<string, unknown>).window as Record<string, unknown>).devicePixelRatio = 1;
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(clearsBeforeDpr + 1);

    // On a large 3D graph (1,100 nodes), hovering skips full-scene 3D material updates while still updating overlay
    viz.render(makeSyntheticResult(1100, 1400));
    const largePassed = inst3D.graphData.mock.calls[1][0] as { nodes: VisualizerNode[] };
    inst3D.nodeColor.mockClear();
    inst3D.linkColor.mockClear();
    onNodeHover(largePassed.nodes[0]);
    expect(inst3D.nodeColor).not.toHaveBeenCalled();
    expect(inst3D.linkColor).not.toHaveBeenCalled();

    // Explicit click selection on a large 3D graph DOES apply 3D dimming
    const onNodeClick = inst3D.onNodeClick.mock.calls[0][0] as (n: VisualizerNode) => void;
    onNodeClick(largePassed.nodes[0]);
    expect(inst3D.nodeColor).toHaveBeenCalledTimes(1);

    viz.destroy();
  });

  it('emits onSelectionChange, exposes O(1) getStats(), and clears stale selection when focusOnHover is disabled', async () => {
    const selectionEvents: Array<string | null> = [];
    const viz = new CypherVisualizer(mockContainer, {
      mode: '2d',
      theme: 'light',
      onSelectionChange: (node) => selectionEvents.push(node ? node.id : null),
    });
    await flushMicrotasks();

    viz.render({
      rows: [
        {
          a: { id: 'a', labels: ['Person'], properties: { name: 'Alice' } },
          b: { id: 'b', labels: ['Person'], properties: { name: 'Bob' } },
          r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'KNOWS', properties: {} },
        },
      ],
    });

    expect(viz.getStats()).toEqual({ nodes: 2, links: 1 });

    const inst2D = created2DInstances[0];
    const passed = inst2D.graphData.mock.calls[0][0] as { nodes: VisualizerNode[] };
    const onNodeClick = inst2D.onNodeClick.mock.calls[0][0] as (n: VisualizerNode) => void;
    const onBgClick = inst2D.onBackgroundClick.mock.calls[0][0] as () => void;

    // Click selects 'a', clicking background clears
    onNodeClick(passed.nodes[0]);
    onBgClick();
    // Click selects 'a' again, then disabling focusOnHover clears selection so re-enabling does not resurrect it
    onNodeClick(passed.nodes[0]);
    viz.updateOptions({ focusOnHover: false });
    viz.updateOptions({ focusOnHover: true });

    expect(selectionEvents).toEqual(['a', null, 'a', null]);

    // After re-enabling focusOnHover, node 'b' is NOT dimmed (no stale selection resurrected)
    const nodeColorFn = inst2D.nodeColor.mock.calls[inst2D.nodeColor.mock.calls.length - 1][0] as (
      n: VisualizerNode,
    ) => string;
    expect(nodeColorFn(passed.nodes[1])).toMatch(/^#/);

    viz.destroy();
  });

  it('renders 3D labels on the projected 2D overlay canvas, skips idle frames, and redraws on camera move or node drag', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '3d',
      theme: 'dark',
      showNodeLabels: true,
      showEdgeLabels: true,
    });
    await flushMicrotasks();

    viz.render({
      rows: [
        {
          a: { id: 'a', labels: ['Service'], properties: { name: 'Gateway' } },
          b: { id: 'b', labels: ['Service'], properties: { name: 'Database' } },
          r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'QUERIES', properties: {} },
        },
      ],
    });

    const inst3D = created3DInstances[0];
    const passed = inst3D.graphData.mock.calls[0][0] as {
      nodes: VisualizerNode[];
      links: VisualizerLink[];
    };
    passed.nodes[0].x = -0.3;
    passed.nodes[0].y = 0;
    passed.nodes[0].z = 0;
    passed.nodes[1].x = 0.4;
    passed.nodes[1].y = 0;
    passed.nodes[1].z = 0;

    // First RAF frame renders projected labels to the 2D overlay canvas
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(1);
    expect(overlayCanvasCtx.drawnTexts).toContain('Gateway');
    expect(overlayCanvasCtx.drawnTexts).toContain('Database');
    expect(overlayCanvasCtx.drawnTexts).toContain('QUERIES');

    // Second RAF frame with stationary camera & clean dirty flag skips redraw completely
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(1);

    // Moving the 3D camera triggers a redraw on the next RAF tick
    inst3D.mockCamera.position.x = 25;
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(2);

    // Dragging a node while camera is stationary also marks the overlay dirty
    const onNodeDrag = inst3D.onNodeDrag.mock.calls[0][0] as (n: VisualizerNode) => void;
    onNodeDrag(passed.nodes[0]);
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(3);

    viz.destroy();
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(appendedChildren).toHaveLength(0);
  });

  it('ignores undefined scalar option overrides and culls viewport before applying zoomed-out hub cap in 2D', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '2d',
      theme: 'light',
      showNodeLabels: true,
      labelZoomThreshold: undefined,
    });
    await flushMicrotasks();

    viz.updateOptions({ labelZoomThreshold: undefined });

    const inst2D = created2DInstances[0];
    const rows: Array<Record<string, unknown>> = [];
    for (let i = 0; i < 20; i++) {
      rows.push({
        n: { id: `node_${String(i).padStart(2, '0')}`, labels: ['Item'], properties: { name: `Item_${i}` } },
      });
    }
    viz.render({ rows });

    const passedGraph = inst2D.graphData.mock.calls[0][0] as { nodes: VisualizerNode[] };
    for (let i = 0; i < passedGraph.nodes.length; i++) {
      if (i < 16) {
        passedGraph.nodes[i].x = -5000;
        passedGraph.nodes[i].y = -5000;
      } else {
        passedGraph.nodes[i].x = 100 + (i - 16) * 180;
        passedGraph.nodes[i].y = 200;
      }
    }

    const postRenderFn = inst2D.onRenderFramePost.mock.calls[0][0] as (
      ctx: CanvasRenderingContext2D,
      globalScale: number,
    ) => void;

    const drawnTexts: string[] = [];
    const mockCtx = {
      font: '',
      textAlign: '',
      textBaseline: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      save: jest.fn(),
      restore: jest.fn(),
      beginPath: jest.fn(),
      arc: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      quadraticCurveTo: jest.fn(),
      closePath: jest.fn(),
      fill: jest.fn(),
      stroke: jest.fn(),
      measureText: jest.fn((t: string) => ({ width: t.length * 6 })),
      fillText: jest.fn((t: string) => {
        drawnTexts.push(t);
      }),
    } as unknown as CanvasRenderingContext2D;

    postRenderFn(mockCtx, 0.4);
    expect(drawnTexts).toEqual(['Item_16', 'Item_17', 'Item_18', 'Item_19']);

    viz.destroy();
  });

  it('catches dynamic import failures without leaving an unhandled rejection', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fail2DImport = true;

    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'light' });
    await flushMicrotasks();

    expect(errorSpy).toHaveBeenCalledWith(
      '[CypherVisualizer] Failed to initialize renderer:',
      expect.any(Error),
    );
    expect(created2DInstances).toHaveLength(0);

    viz.destroy();
  });
});
