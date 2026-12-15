import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { extractGraphData } from '../../visualizer/src/extractGraphData';
import {
  LabelCollisionGrid,
  TextWidthCache,
  formatEdgeLabel,
  formatNodeLabel,
  resolveRawNodeDisplayLabel,
  truncateLabel,
} from '../../visualizer/src/labelEngine';
import { computePhysicsPreset } from '../../visualizer/src/physicsPresets';
import { getContrastTextColor, getThemeTokens, hexToRgba } from '../../visualizer/src/theme';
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
  width: AnyMock;
  height: AnyMock;
  backgroundColor: AnyMock;
  nodeRelSize: AnyMock;
  nodeVal: AnyMock;
  nodeColor: AnyMock;
  nodeLabel: AnyMock;
  linkColor: AnyMock;
  linkLabel: AnyMock;
  linkCurvature: AnyMock;
  onNodeClick: AnyMock;
  onLinkClick: AnyMock;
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
  nodeThreeObjectExtend: AnyMock;
  nodeThreeObject: AnyMock;
  linkThreeObjectExtend: AnyMock;
  linkThreeObject: AnyMock;
  linkPositionUpdate: AnyMock;
  linkDirectionalArrowLength: AnyMock;
  linkDirectionalArrowRelPos: AnyMock;
  linkDirectionalArrowColor: AnyMock;
  linkDirectionalArrowResolution: AnyMock;
  onRenderFramePost: AnyMock;
  screen2GraphCoords: AnyMock;
  zoomToFit: AnyMock;
  refresh: AnyMock;
  _destructor: AnyMock;
}

const created2DInstances: MockGraphInstance[] = [];
const created3DInstances: MockGraphInstance[] = [];
let spriteTextCreations = 0;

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

  const inst = {
    kind,
    rendererConfig,
    chargeForce,
    linkForce,
  } as unknown as MockGraphInstance;

  const chainable = () => jest.fn(() => inst);

  inst.width = chainable();
  inst.height = chainable();
  inst.backgroundColor = chainable();
  inst.nodeRelSize = chainable();
  inst.nodeVal = chainable();
  inst.nodeColor = chainable();
  inst.nodeLabel = chainable();
  inst.linkColor = chainable();
  inst.linkLabel = chainable();
  inst.linkCurvature = chainable();
  inst.onNodeClick = chainable();
  inst.onLinkClick = chainable();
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
  inst.nodeThreeObjectExtend = chainable();
  inst.nodeThreeObject = chainable();
  inst.linkThreeObjectExtend = chainable();
  inst.linkThreeObject = chainable();
  inst.linkPositionUpdate = chainable();
  inst.linkDirectionalArrowLength = chainable();
  inst.linkDirectionalArrowRelPos = chainable();
  inst.linkDirectionalArrowColor = chainable();
  inst.linkDirectionalArrowResolution = chainable();
  inst.onRenderFramePost = chainable();
  inst.screen2GraphCoords = jest.fn((x: number, y: number) => ({ x, y }));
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

class MockSpriteText {
  public text: string;
  public color = '#ffffff';
  public textHeight = 4;
  public backgroundColor?: string | false;
  public padding?: number;
  public borderRadius?: number;
  public position = { x: 0, y: 0, z: 0 };

  constructor(text = '') {
    this.text = text;
    spriteTextCreations++;
  }
}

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

jest.mock(
  'three-spritetext',
  () => ({
    __esModule: true,
    default: MockSpriteText,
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

function makeMediumResult(nodeCount: number, linkCount: number) {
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

    // Bidirectional a->b and b->a get matching signs so they arc to opposite sides
    expect(result.links[0].curvature).toBe(-0.17);
    expect(result.links[1].curvature).toBe(-0.17);

    // Three same-direction parallel edges a->c fan symmetrically (-0.24, 0, +0.24)
    expect(result.links[2].curvature).toBe(-0.24);
    expect(result.links[3].curvature).toBe(0);
    expect(result.links[4].curvature).toBe(0.24);

    // Node 'a' has degree 5 (hubRank 0), 'c' has degree 3 (hubRank 1), 'b' has degree 2 (hubRank 2)
    const byId = new Map(result.nodes.map((n) => [n.id, n]));
    expect(byId.get('a')?.hubRank).toBe(0);
    expect(byId.get('c')?.hubRank).toBe(1);
    expect(byId.get('b')?.hubRank).toBe(2);
  });
});

describe('@grafio/visualizer labelEngine', () => {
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
    // Overlapping box rejected
    expect(grid.tryPlace(50, 15, 80, 20, 4)).toBe(false);
    // Box violating padding rejected
    expect(grid.tryPlace(92, 10, 50, 20, 4)).toBe(false);
    // Non-overlapping box accepted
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
});

describe('@grafio/visualizer physicsPresets & theme', () => {
  it('adapts simulation presets by graph volume and performanceMode', () => {
    const small = computePhysicsPreset(80, 100, 'auto', 'auto');
    expect(small.tier).toBe('small');
    expect(small.forceEngine3D).toBe('d3');
    expect(small.autoSuppressEdgeLabels).toBe(false);
    expect(small.maxEdgeSpriteLabels3D).toBe(150);

    const medium = computePhysicsPreset(400, 700, 'auto', 'auto');
    expect(medium.tier).toBe('medium');
    expect(medium.forceEngine3D).toBe('ngraph');
    expect(medium.warmupTicks).toBeGreaterThan(small.warmupTicks);
    expect(medium.maxEdgeSpriteLabels3D).toBe(80);

    const large = computePhysicsPreset(2000, 4000, 'auto', 'auto');
    expect(large.tier).toBe('large');
    expect(large.antialias3D).toBe(false);
    expect(large.autoSuppressEdgeLabels).toBe(true);
    expect(large.cooldownTime).toBeLessThan(small.cooldownTime);
    expect(large.maxEdgeSpriteLabels3D).toBe(40);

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

describe('@grafio/visualizer CypherVisualizer lifecycle & options', () => {
  const originalGlobals = {
    window: (globalThis as Record<string, unknown>).window,
    ResizeObserver: (globalThis as Record<string, unknown>).ResizeObserver,
    requestAnimationFrame: (globalThis as Record<string, unknown>).requestAnimationFrame,
    cancelAnimationFrame: (globalThis as Record<string, unknown>).cancelAnimationFrame,
  };

  let resizeObserveSpy: AnyMock;
  let resizeDisconnectSpy: AnyMock;
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelRafSpy: AnyMock;
  let mockContainer: HTMLElement;

  beforeEach(() => {
    created2DInstances.length = 0;
    created3DInstances.length = 0;
    spriteTextCreations = 0;
    gate2D = null;
    gate3D = null;
    fail2DImport = false;
    mockForceGraph2D.mockClear();
    mockForceGraph3D.mockClear();

    resizeObserveSpy = jest.fn();
    resizeDisconnectSpy = jest.fn();
    rafCallbacks = new Map();
    nextRafId = 1;
    cancelRafSpy = jest.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    class MockResizeObserver {
      public observe = resizeObserveSpy;
      public disconnect = resizeDisconnectSpy;
    }

    (globalThis as Record<string, unknown>).window = {};
    (globalThis as Record<string, unknown>).ResizeObserver = MockResizeObserver;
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
      parentElement: null,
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

  it('calls _destructor on the previous instance when setMode switches 2D <-> 3D', async () => {
    const viz = new CypherVisualizer(mockContainer, { mode: '2d', theme: 'dark' });
    await flushMicrotasks();

    expect(created2DInstances).toHaveLength(1);
    const first2D = created2DInstances[0];
    expect(first2D._destructor).not.toHaveBeenCalled();

    viz.setMode('3d');
    await flushMicrotasks();

    expect(first2D._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(1);
    const first3D = created3DInstances[0];

    viz.setMode('2d');
    await flushMicrotasks();

    expect(first3D._destructor).toHaveBeenCalledTimes(1);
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

    // Trigger 3D import (stays pending), then immediately switch back to 2D
    viz.setMode('3d');
    viz.setMode('2d');
    await flushMicrotasks();

    // Only the new 2D instance should exist; old 2D was destroyed
    expect(created2DInstances[0]._destructor).toHaveBeenCalledTimes(1);
    expect(created2DInstances).toHaveLength(2);
    expect(created3DInstances).toHaveLength(0);

    // Now resolve the stale 3D import — it MUST be discarded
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

    // Changing performanceMode from auto (small) -> fast (medium) must re-apply physics and reheat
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

  it('re-initializes 3D instance when forceEngine or antialias3D changes via updateOptions and skips redundant refresh on render()', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '3d',
      theme: 'dark',
      showEdgeLabels: true,
    });
    await flushMicrotasks();

    expect(created3DInstances).toHaveLength(1);
    const first3D = created3DInstances[0];

    // Medium graph (400 nodes) -> auto picks ngraph + antialias true
    viz.render(makeMediumResult(400, 600));
    // render() must NOT invoke refresh() before graphData()
    expect(first3D.refresh).not.toHaveBeenCalled();
    expect(first3D.forceEngine).toHaveBeenLastCalledWith('ngraph');

    // Switching forceEngine to d3 triggers a clean 3D re-init
    viz.updateOptions({ forceEngine: 'd3' });
    await flushMicrotasks();

    expect(first3D._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(2);
    const second3D = created3DInstances[1];
    expect(second3D.forceEngine).toHaveBeenLastCalledWith('d3');
    expect(second3D.rendererConfig?.antialias).toBe(true);

    // Switching performanceMode to fast on 400 nodes moves tier medium -> large (antialias true -> false)
    viz.updateOptions({ performanceMode: 'fast' });
    await flushMicrotasks();

    expect(second3D._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(3);
    const third3D = created3DInstances[2];
    expect(third3D.rendererConfig?.antialias).toBe(false);

    viz.destroy();
  });

  it('strictly caps 3D edge SpriteText instances to maxEdgeSpriteLabels3D and positions curved links along __curve', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '3d',
      theme: 'dark',
      showEdgeLabels: true,
    });
    await flushMicrotasks();

    // 900 nodes + 1,600 links => effectiveVolume = Math.max(900, 960) = 960 (medium tier, maxEdgeSpriteLabels3D = 80)
    const mediumData = makeMediumResult(900, 1600);
    viz.render(mediumData);

    const inst3D = created3DInstances[0];
    const linkObjCalls = inst3D.linkThreeObject.mock.calls;
    const linkThreeObjFn = linkObjCalls[linkObjCalls.length - 1][0] as (
      link: VisualizerLink,
    ) => unknown;
    const passedGraph = inst3D.graphData.mock.calls[0][0] as { links: VisualizerLink[] };

    spriteTextCreations = 0;
    let nonFalseCount = 0;
    for (const link of passedGraph.links) {
      if (linkThreeObjFn(link) !== false) {
        nonFalseCount++;
      }
    }

    expect(passedGraph.links).toHaveLength(1600);
    expect(nonFalseCount).toBe(80);
    expect(spriteTextCreations).toBe(80);

    // Verify linkPositionUpdate uses link.__curve.getPoint(0.5) when present
    const posUpdateCalls = inst3D.linkPositionUpdate.mock.calls;
    const posUpdateFn = posUpdateCalls[posUpdateCalls.length - 1][0] as (
      sprite: MockSpriteText,
      coords: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number } },
      link?: { __curve?: { getPoint(t: number): { x: number; y: number; z: number } } },
    ) => void;

    const sprite = new MockSpriteText('CALLS');
    posUpdateFn(
      sprite,
      { start: { x: 0, y: 0, z: 0 }, end: { x: 10, y: 0, z: 0 } },
      { __curve: { getPoint: (t: number) => ({ x: 5 * t * 2, y: 4.5, z: -2 }) } },
    );
    expect(sprite.position).toEqual({ x: 5, y: 4.5, z: -2 });

    viz.destroy();
  });

  it('ignores undefined scalar option overrides and culls viewport before applying zoomed-out hub cap in 2D', async () => {
    const viz = new CypherVisualizer(mockContainer, {
      mode: '2d',
      theme: 'light',
      showNodeLabels: true,
      labelZoomThreshold: undefined,
    });
    await flushMicrotasks();

    // Explicit undefined in updateOptions must not turn labelZoomThreshold into undefined/NaN
    viz.updateOptions({ labelZoomThreshold: undefined });

    const inst2D = created2DInstances[0];
    // Create 20 nodes: hubRank 0..15 sit offscreen at x = -5000, while nodes 16..19 sit inside viewport [0..800, 0..600]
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

    // globalScale 0.4 < default labelZoomThreshold 0.65 (zoomed out)
    postRenderFn(mockCtx, 0.4);

    // Even though top 16 global hubs are offscreen, the 4 local visible hubs MUST still be labeled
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
