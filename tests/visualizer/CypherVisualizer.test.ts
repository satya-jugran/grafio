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
import { createBarnesHut2DEngine } from '../../visualizer/src/layout/barnesHut2D';
import {
  ForceLayoutController,
  buildForceLayoutWorkerSource,
} from '../../visualizer/src/layout/forceLayoutWorker';
import { SpatialGrid2D } from '../../visualizer/src/layout/spatialIndex';
import {
  OverlayLabelLayer,
  multiplyMat4ColumnMajor,
  projectWorld3DToScreen,
  renderOverlayLabelsToContext,
  type OverlayCanvasContextLike,
} from '../../visualizer/src/overlayLabels';
import { computePhysicsPreset } from '../../visualizer/src/physicsPresets';
import { parseCssColorToRgba } from '../../visualizer/src/renderers/WebGL2DRenderer';
import {
  DARK_THEME_TOKENS,
  LIGHT_THEME_TOKENS,
  getContrastTextColor,
  getThemeTokens,
  hexToRgba,
} from '../../visualizer/src/theme';
import { CypherVisualizer } from '../../visualizer/src/index';
import type { VisualizerLink, VisualizerNode } from '../../visualizer/src/types';

// --- Virtual mocks for Three.js (WebGL 2D) and 3d-force-graph (WebGL 3D) ---

type AnyMock = jest.Mock<(...args: any[]) => any>;

interface MockForceControl {
  strength: AnyMock;
  distanceMax: AnyMock;
  theta: AnyMock;
  distance: AnyMock;
}

interface MockGraph3DInstance {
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
  graph2ScreenCoords: AnyMock;
  camera: AnyMock;
  zoomToFit: AnyMock;
  refresh: AnyMock;
  _destructor: AnyMock;
}

interface MockWebGL2DRecord {
  renderer: MockThreeWebGLRenderer;
  camera: MockThreeOrthographicCamera | null;
  listeners: Map<string, Set<(...args: any[]) => void>>;
  clearColorRgb: [number, number, number];
  renderCalls: number;
  contextLost: boolean;
  disposed: boolean;
  capturedPointers: number[];
  releasedPointers: number[];
  dispatch(type: string, event: Record<string, unknown>): void;
}

const IDENTITY_MAT4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const created2DRenderers: MockWebGL2DRecord[] = [];
const created3DInstances: MockGraph3DInstance[] = [];

let gateThree: Promise<void> | null = null;
let gate3D: Promise<void> | null = null;
let failThreeImport = false;
let failWebGLRendererInit = false;
let lastCreatedCamera: MockThreeOrthographicCamera | null = null;

class MockThreeColor {
  public r: number;
  public g: number;
  public b: number;
  constructor(r = 0, g = 0, b = 0) {
    this.r = typeof r === 'number' ? r : 0;
    this.g = g;
    this.b = b;
  }
}

class MockThreeScene {
  public children: unknown[] = [];
  public add(obj: unknown): void {
    this.children.push(obj);
  }
  public remove(obj: unknown): void {
    const idx = this.children.indexOf(obj);
    if (idx >= 0) this.children.splice(idx, 1);
  }
}

class MockThreeOrthographicCamera {
  public left: number;
  public right: number;
  public top: number;
  public bottom: number;
  public position = { set: jest.fn() };
  public updateProjectionMatrix = jest.fn();

  constructor(left: number, right: number, top: number, bottom: number) {
    this.left = left;
    this.right = right;
    this.top = top;
    this.bottom = bottom;
    lastCreatedCamera = this;
  }
}

class MockThreeBufferAttribute {
  public array: Float32Array;
  public itemSize: number;
  public needsUpdate = false;
  constructor(array: Float32Array, itemSize: number) {
    this.array = array;
    this.itemSize = itemSize;
  }
}

class MockThreeInstancedBufferAttribute extends MockThreeBufferAttribute {}

class MockThreeBufferGeometry {
  public attributes: Record<string, MockThreeBufferAttribute> = {};
  public index: number[] | null = null;
  public dispose = jest.fn();
  public setAttribute(name: string, attr: MockThreeBufferAttribute): void {
    this.attributes[name] = attr;
  }
  public setIndex(idx: number[]): void {
    this.index = idx;
  }
}

class MockThreeInstancedBufferGeometry extends MockThreeBufferGeometry {
  public instanceCount = 0;
}

class MockThreeShaderMaterial {
  public params: Record<string, unknown>;
  public dispose = jest.fn();
  constructor(params: Record<string, unknown> = {}) {
    this.params = params;
  }
}

class MockThreeMesh {
  public geometry: MockThreeBufferGeometry;
  public material: MockThreeShaderMaterial;
  public frustumCulled = true;
  public renderOrder = 0;
  public visible = true;
  constructor(geometry: MockThreeBufferGeometry, material: MockThreeShaderMaterial) {
    this.geometry = geometry;
    this.material = material;
  }
}

class MockThreeLineSegments {
  public geometry: MockThreeBufferGeometry;
  public material: MockThreeShaderMaterial;
  public frustumCulled = true;
  public renderOrder = 0;
  constructor(geometry: MockThreeBufferGeometry, material: MockThreeShaderMaterial) {
    this.geometry = geometry;
    this.material = material;
  }
}

class MockThreeWebGLRenderer {
  public domElement: Record<string, unknown>;
  public setPixelRatio = jest.fn();
  public setSize = jest.fn();
  public setClearColor: AnyMock;
  public render: AnyMock;
  public forceContextLoss: AnyMock;
  public dispose: AnyMock;
  public record: MockWebGL2DRecord;

  constructor(_params?: Record<string, unknown>) {
    if (failWebGLRendererInit) {
      throw new Error('WebGL disabled in test');
    }
    const listeners = new Map<string, Set<(...args: any[]) => void>>();
    const capturedPointers: number[] = [];
    const releasedPointers: number[] = [];
    const record: MockWebGL2DRecord = {
      renderer: this,
      camera: null,
      listeners,
      clearColorRgb: [0, 0, 0],
      renderCalls: 0,
      contextLost: false,
      disposed: false,
      capturedPointers,
      releasedPointers,
      dispatch(type: string, event: Record<string, unknown>) {
        const set = listeners.get(type);
        if (!set) return;
        for (const fn of set) {
          fn(event);
        }
      },
    };
    this.record = record;

    this.domElement = {
      tagName: 'CANVAS',
      style: {} as Record<string, string>,
      parentNode: null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      setPointerCapture: jest.fn((id: number) => capturedPointers.push(id)),
      releasePointerCapture: jest.fn((id: number) => releasedPointers.push(id)),
      addEventListener: (type: string, fn: (...args: any[]) => void) => {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener: (type: string, fn: (...args: any[]) => void) => {
        listeners.get(type)?.delete(fn);
      },
    };

    this.setClearColor = jest.fn((color: MockThreeColor) => {
      record.clearColorRgb = [color.r, color.g, color.b];
    });
    this.render = jest.fn((_scene: unknown, cam: MockThreeOrthographicCamera) => {
      record.camera = cam ?? lastCreatedCamera;
      record.renderCalls++;
    });
    this.forceContextLoss = jest.fn(() => {
      record.contextLost = true;
    });
    this.dispose = jest.fn(() => {
      record.disposed = true;
    });

    created2DRenderers.push(record);
  }
}

const mockThreeNamespace = {
  Color: MockThreeColor,
  Scene: MockThreeScene,
  OrthographicCamera: MockThreeOrthographicCamera,
  WebGLRenderer: MockThreeWebGLRenderer,
  BufferAttribute: MockThreeBufferAttribute,
  InstancedBufferAttribute: MockThreeInstancedBufferAttribute,
  BufferGeometry: MockThreeBufferGeometry,
  InstancedBufferGeometry: MockThreeInstancedBufferGeometry,
  ShaderMaterial: MockThreeShaderMaterial,
  Mesh: MockThreeMesh,
  LineSegments: MockThreeLineSegments,
};

function createMockGraph3DInstance(
  rendererConfig?: { antialias?: boolean; powerPreference?: string },
): MockGraph3DInstance {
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
    rendererConfig,
    chargeForce,
    linkForce,
    mockCamera,
  } as unknown as MockGraph3DInstance;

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
  inst.graph2ScreenCoords = jest.fn((x: number, y: number) => ({ x: x + 400, y: 300 - y }));
  inst.camera = jest.fn(() => mockCamera);
  inst.zoomToFit = chainable();
  inst.refresh = chainable();
  inst._destructor = jest.fn();

  return inst;
}

const mockForceGraph3D = jest.fn(
  (config?: { rendererConfig?: { antialias?: boolean; powerPreference?: string } }) =>
    (_container: HTMLElement) => {
      const inst = createMockGraph3DInstance(config?.rendererConfig);
      created3DInstances.push(inst);
      return inst;
    },
);

jest.mock(
  'three',
  () => ({
    __esModule: true,
    default: mockThreeNamespace,
    ...mockThreeNamespace,
    get then() {
      if (failThreeImport) {
        return (_resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
          reject(new Error('Simulated Three.js chunk load failure'));
        };
      }
      if (!gateThree) return undefined;
      const activeGate = gateThree;
      return (resolve: (v: unknown) => void) => {
        activeGate.then(() => resolve({ __esModule: true, default: mockThreeNamespace, ...mockThreeNamespace }));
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

function createMockDomElement(tag: string, overlayCtx?: OverlayCanvasContextLike): Record<string, unknown> {
  const children: Array<Record<string, unknown>> = [];
  const attributes: Record<string, string> = {};
  const el: Record<string, unknown> = {
    tagName: tag.toUpperCase(),
    className: '',
    innerHTML: '',
    offsetWidth: 140,
    offsetHeight: 40,
    clientWidth: 800,
    clientHeight: 600,
    width: 0,
    height: 0,
    style: {} as Record<string, string>,
    attributes,
    parentNode: null,
    parentElement: null,
    children,
    get firstChild() {
      return children[0] ?? null;
    },
    setAttribute(k: string, v: string) {
      attributes[k] = v;
    },
    getContext: () => overlayCtx ?? null,
    appendChild(child: Record<string, unknown>) {
      child.parentNode = el;
      child.parentElement = el;
      children.push(child);
      return child;
    },
    insertBefore(child: Record<string, unknown>, ref: Record<string, unknown> | null) {
      child.parentNode = el;
      child.parentElement = el;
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
      child.parentElement = null;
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
}

// ============================================================================
// Pure Core Unit Tests (Phases 1, 2 & 3)
// ============================================================================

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

describe('@grafio/visualizer Phase 3 layout, spatialIndex & color parsing', () => {
  it('SpatialGrid2D performs accurate point picking, frustum queries, and curved/self-loop link hit-testing', () => {
    const grid = new SpatialGrid2D(16);
    const positions = new Float32Array([
      0, 0,       // node 0
      100, 0,     // node 1
      500, 500,   // node 2
    ]);
    const radii = new Float32Array([10, 6, 4]);
    grid.rebuild(positions, radii, 3, 16);

    // Closest node hit within radius + padding
    expect(grid.findNodeAt(5, 0, 2)).toBe(0);
    expect(grid.findNodeAt(105, 0, 2)).toBe(1);
    expect(grid.findNodeAt(50, 0, 2)).toBe(-1);

    // Frustum range query (grid path)
    expect(grid.queryRect(-20, -20, 120, 20).sort()).toEqual([0, 1]);
    // Wide-zoom linear fallback path
    expect(grid.queryRect(-10000, -10000, 10000, 10000).sort()).toEqual([0, 1, 2]);

    // Link hit-testing: straight, curved Bezier, and self-loop
    const straightLink = { sourceIndex: 0, targetIndex: 1, curvature: 0 };
    expect(grid.findLinkAt(50, 2, 4, [straightLink])).toBe(0);
    expect(grid.findLinkAt(50, 15, 4, [straightLink])).toBe(-1);

    const curvedLink = { sourceIndex: 0, targetIndex: 1, curvature: 0.3 };
    // Midpoint of quadratic Bezier with curvature 0.3 over dx=100 is (50, 15)
    expect(grid.findLinkAt(50, 15, 4, [curvedLink])).toBe(0);
    expect(grid.findLinkAt(50, 0, 4, [curvedLink])).toBe(-1);

    const selfLoop = { sourceIndex: 0, targetIndex: 0, curvature: 0.4 };
    // Loop top is at (0, 0.4 * 32 * 2) = (0, 25.6)
    expect(grid.findLinkAt(0, 25.6, 3, [selfLoop])).toBe(0);
  });

  it('createBarnesHut2DEngine converges deterministically, supports pinning/reheat, and runs cleanly when stringified in isolation', () => {
    const sources = new Uint32Array([0, 1, 2, 3, 0]);
    const targets = new Uint32Array([1, 2, 3, 0, 2]);
    const params = {
      chargeStrength: -100,
      chargeDistanceMax: 300,
      chargeTheta: 0.9,
      linkDistance: 40,
      alphaDecay: 0.08,
      velocityDecay: 0.4,
      cooldownTicks: 60,
    };

    const engineA = createBarnesHut2DEngine(6, sources, targets, params);
    const engineB = createBarnesHut2DEngine(6, sources, targets, params);

    engineA.warmup(60);
    engineB.warmup(60);

    // Deterministic across identical runs
    expect(Array.from(engineA.positions)).toEqual(Array.from(engineB.positions));
    expect(engineA.isFinished()).toBe(true);
    for (let i = 0; i < engineA.positions.length; i++) {
      expect(Number.isFinite(engineA.positions[i])).toBe(true);
    }

    // Pinning holds node 0 fixed during reheat ticks
    engineA.pinNode(0, 123, -45);
    engineA.reheat(0.5);
    expect(engineA.isFinished()).toBe(false);
    engineA.warmup(10);
    expect(engineA.positions[0]).toBe(123);
    expect(engineA.positions[1]).toBe(-45);
    engineA.unpinNode(0);

    // Closure-isolation check: stringified factory MUST execute with zero outer references
    const isolatedFactory = new Function(`return (${createBarnesHut2DEngine.toString()});`)() as typeof createBarnesHut2DEngine;
    const isolated = isolatedFactory(6, sources, targets, params);
    isolated.warmup(20);
    expect(Number.isFinite(isolated.positions[0])).toBe(true);
    expect(buildForceLayoutWorkerSource()).toContain('self.onmessage');
  });

  it('ForceLayoutController runs main-thread fallback cleanly and tears down Worker + Blob URL on terminate()', () => {
    const updates: Array<{ len: number; done: boolean }> = [];
    const fallbackCtrl = new ForceLayoutController(
      {
        onPositions: (u) => updates.push({ len: u.positions.length, done: u.done }),
      },
      false,
    );

    expect(fallbackCtrl.isUsingWorker).toBe(false);
    fallbackCtrl.init(
      4,
      new Uint32Array([0, 1, 2]),
      new Uint32Array([1, 2, 3]),
      {
        chargeStrength: -90,
        chargeDistanceMax: 250,
        chargeTheta: 0.9,
        linkDistance: 35,
        alphaDecay: 0.2,
        velocityDecay: 0.4,
        cooldownTicks: 10,
      },
      10,
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]).toEqual({ len: 8, done: true });
    fallbackCtrl.terminate();

    // Test Worker lifecycle + onerror fallback + revokeObjectURL cleanup
    const originalWorker = (globalThis as Record<string, unknown>).Worker;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    const postedMessages: unknown[] = [];
    let workerInstance: {
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      postMessage: AnyMock;
      terminate: AnyMock;
    } | null = null;

    class MockWorker {
      public onmessage: ((ev: MessageEvent) => void) | null = null;
      public onerror: ((ev: unknown) => void) | null = null;
      public postMessage = jest.fn((msg: unknown) => postedMessages.push(msg));
      public terminate = jest.fn();
      constructor(_url: string) {
        workerInstance = this;
      }
    }

    const revokeSpy = jest.fn();
    (globalThis as Record<string, unknown>).Worker = MockWorker;
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => 'blob:grafio-worker');
    (URL as unknown as Record<string, unknown>).revokeObjectURL = revokeSpy;

    try {
      const workerUpdates: number[] = [];
      const ctrl = new ForceLayoutController(
        { onPositions: (u) => workerUpdates.push(u.positions.length) },
        true,
      );
      expect(ctrl.isUsingWorker).toBe(true);
      ctrl.init(
        3,
        new Uint32Array([0, 1]),
        new Uint32Array([1, 2]),
        {
          chargeStrength: -80,
          chargeDistanceMax: 200,
          chargeTheta: 0.9,
          linkDistance: 30,
          alphaDecay: 0.1,
          velocityDecay: 0.4,
          cooldownTicks: 20,
        },
        5,
      );
      expect(postedMessages).toHaveLength(1);

      // Simulate CSP worker failure before first frame -> automatic fallback to main thread!
      workerInstance!.onerror?.(new Error('CSP blocked'));
      expect(ctrl.isUsingWorker).toBe(false);
      expect(workerInstance!.terminate).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledWith('blob:grafio-worker');
      expect(workerUpdates).toEqual([6]);

      // Simulate mid-session worker crash AFTER first frame -> seamless fallback seeded with last positions
      const ctrlMid = new ForceLayoutController(
        { onPositions: (u) => workerUpdates.push(u.positions[0]) },
        true,
      );
      ctrlMid.init(
        2,
        new Uint32Array([0]),
        new Uint32Array([1]),
        {
          chargeStrength: -80,
          chargeDistanceMax: 200,
          chargeTheta: 0.9,
          linkDistance: 30,
          alphaDecay: 0.2,
          velocityDecay: 0.4,
          cooldownTicks: 20,
        },
        0,
      );
      const midEpoch = ctrlMid.epoch;
      // Deliver frame 1 from worker at x0 = 500
      workerInstance!.onmessage?.({
        data: {
          type: 'positions',
          epoch: midEpoch,
          positions: new Float32Array([500, 10, 540, 10]),
          alpha: 0.5,
          done: false,
        },
      } as MessageEvent);
      expect(workerUpdates[workerUpdates.length - 1]).toBe(500);

      // Crash worker mid-session -> fallback takes over seeded near x0 = 500 and pinNode still works
      workerInstance!.onerror?.(new Error('Runtime crash'));
      expect(ctrlMid.isUsingWorker).toBe(false);
      expect(workerUpdates[workerUpdates.length - 1]).toBe(500);
      ctrlMid.pinNode(0, 777, 888);
      ctrlMid.terminate();

      ctrl.terminate();
    } finally {
      if (originalWorker === undefined) {
        delete (globalThis as Record<string, unknown>).Worker;
      } else {
        (globalThis as Record<string, unknown>).Worker = originalWorker;
      }
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it('parseCssColorToRgba handles hex, rgb, rgba, and fallback colors', () => {
    const out = new Float32Array(4);
    parseCssColorToRgba('#f0f', out, 0);
    expect(Array.from(out)).toEqual([1, 0, 1, 1]);

    parseCssColorToRgba('#0080ff', out, 0);
    expect(out[0]).toBeCloseTo(0);
    expect(out[1]).toBeCloseTo(128 / 255);
    expect(out[2]).toBeCloseTo(1);
    expect(out[3]).toBe(1);

    parseCssColorToRgba('rgba(255, 0, 128, 0.25)', out, 0);
    expect(out[0]).toBeCloseTo(1);
    expect(out[1]).toBeCloseTo(0);
    expect(out[2]).toBeCloseTo(128 / 255);
    expect(out[3]).toBeCloseTo(0.25);
  });
});

describe('@grafio/visualizer overlayLabels', () => {
  it('projects in-frustum 3D coordinates and rejects behind-camera / clipped points', () => {
    const out = new Float64Array(16);
    const proj = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, -0.5, -1,
      0, 0, 0, 0,
    ];
    multiplyMat4ColumnMajor(proj, IDENTITY_MAT4, out);

    const visible = projectWorld3DToScreen(1, 0, -2, out, 800, 600);
    expect(visible).not.toBeNull();
    expect(visible!.x).toBeCloseTo(600, 5);
    expect(visible!.y).toBeCloseTo(300, 5);

    expect(projectWorld3DToScreen(0, 0, 2, out, 800, 600)).toBeNull();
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

// ============================================================================
// CypherVisualizer Lifecycle, WebGL 2D, WebGL 3D, Focus & Theme Tests
// ============================================================================

describe('@grafio/visualizer CypherVisualizer lifecycle, WebGL 2D, 3D overlay & theme observer', () => {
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
  let mockContainer: Record<string, unknown>;
  let overlayCanvasCtx: ReturnType<typeof createMockOverlayCtx>;
  let computedPositions: WeakMap<object, string>;

  beforeEach(() => {
    created2DRenderers.length = 0;
    created3DInstances.length = 0;
    gateThree = null;
    gate3D = null;
    failThreeImport = false;
    failWebGLRendererInit = false;
    lastCreatedCamera = null;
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
      createElement: (tag: string) => createMockDomElement(tag, tag === 'canvas' ? overlayCanvasCtx.ctx : undefined),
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

    mockContainer = createMockDomElement('div');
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

  it('disposes WebGL2DRenderer and 3D instances cleanly when switching 2D <-> 3D', async () => {
    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, { mode: '2d', theme: 'dark' });
    await flushMicrotasks();

    expect(created2DRenderers).toHaveLength(1);
    const first2D = created2DRenderers[0];
    expect(first2D.disposed).toBe(false);

    viz.setMode('3d');
    await flushMicrotasks();

    expect(first2D.disposed).toBe(true);
    expect(created3DInstances).toHaveLength(1);
    const first3D = created3DInstances[0];

    viz.setMode('2d');
    await flushMicrotasks();

    expect(first3D._destructor).toHaveBeenCalledTimes(1);
    expect(created2DRenderers).toHaveLength(2);

    viz.destroy();
    expect(created2DRenderers[1].contextLost).toBe(true);
    expect(created2DRenderers[1].disposed).toBe(true);
    expect(resizeDisconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('drops stale worker position frames from prior graphs and preserves pendingInitialFit for the new graph', async () => {
    const originalWorker = (globalThis as Record<string, unknown>).Worker;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    const posted: Array<Record<string, unknown>> = [];
    let workerInst: {
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      postMessage: AnyMock;
      terminate: AnyMock;
    } | null = null;

    class MockWorker {
      public onmessage: ((ev: MessageEvent) => void) | null = null;
      public onerror: ((ev: unknown) => void) | null = null;
      public postMessage = jest.fn((msg: Record<string, unknown>) => posted.push(msg));
      public terminate = jest.fn();
      constructor(_url: string) {
        workerInst = this;
      }
    }

    (globalThis as Record<string, unknown>).Worker = MockWorker;
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => 'blob:epoch-test');
    (URL as unknown as Record<string, unknown>).revokeObjectURL = jest.fn();

    try {
      const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, {
        mode: '2d',
        theme: 'light',
      });
      await flushMicrotasks();

      // 1. Render larger Graph A (5 nodes) -> epoch 1
      viz.render(makeSyntheticResult(5, 4));
      const epochA = posted[0].epoch as number;
      expect(epochA).toBe(1);

      // 2. Immediately render smaller Graph B (2 nodes) before Graph A's worker frame arrives -> epoch 2
      viz.render({
        rows: [
          {
            a: { id: 'b1', labels: ['Node'], properties: { name: 'B1' } },
            b: { id: 'b2', labels: ['Node'], properties: { name: 'B2' } },
            r: { id: 'eb', sourceId: 'b1', targetId: 'b2', type: 'NEXT', properties: {} },
          },
        ],
      });
      const epochB = posted[1].epoch as number;
      expect(epochB).toBe(2);

      // 3. Deliver a late frame from Graph A (epoch 1, huge extent [-5000..5000])
      workerInst!.onmessage?.({
        data: {
          type: 'positions',
          epoch: epochA,
          positions: new Float32Array([-5000, -5000, 5000, 5000, 0, 0, 1000, 1000, -1000, -1000]),
          alpha: 0.5,
          done: false,
        },
      } as MessageEvent);
      runOneRafTick();

      const cam = created2DRenderers[0].camera!;
      // Camera must NOT have fitted to Graph A's 10,000-unit extent
      expect(cam.right - cam.left).toBeLessThan(2000);

      // 4. Now deliver Graph B's real frame (epoch 2, centered around (200, 300))
      workerInst!.onmessage?.({
        data: {
          type: 'positions',
          epoch: epochB,
          positions: new Float32Array([180, 300, 220, 300]),
          alpha: 0.1,
          done: true,
        },
      } as MessageEvent);
      runOneRafTick();

      // pendingInitialFit was preserved and now centers the camera cleanly on Graph B (200, 300)
      expect((cam.left + cam.right) * 0.5).toBeCloseTo(200, 1);
      expect((cam.bottom + cam.top) * 0.5).toBeCloseTo(300, 1);

      viz.destroy();
    } finally {
      if (originalWorker === undefined) {
        delete (globalThis as Record<string, unknown>).Worker;
      } else {
        (globalThis as Record<string, unknown>).Worker = originalWorker;
      }
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it('supports O(deg) node dragging with pointer capture, worker pin/unpin, touch-action: none, and suppresses click on drag', async () => {
    const originalWorker = (globalThis as Record<string, unknown>).Worker;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    const posted: Array<Record<string, unknown>> = [];
    let workerInst: {
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      postMessage: AnyMock;
      terminate: AnyMock;
    } | null = null;

    class MockWorker {
      public onmessage: ((ev: MessageEvent) => void) | null = null;
      public onerror: ((ev: unknown) => void) | null = null;
      public postMessage = jest.fn((msg: Record<string, unknown>) => posted.push(msg));
      public terminate = jest.fn();
      constructor(_url: string) {
        workerInst = this;
      }
    }

    (globalThis as Record<string, unknown>).Worker = MockWorker;
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => 'blob:drag-test');
    (URL as unknown as Record<string, unknown>).revokeObjectURL = jest.fn();

    try {
      const clickedNodes: string[] = [];
      const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, {
        mode: '2d',
        theme: 'light',
        onNodeClick: (n) => clickedNodes.push(n.id),
      });
      await flushMicrotasks();

      const rec = created2DRenderers[0];
      expect((rec.renderer.domElement.style as Record<string, string>).touchAction).toBe('none');

      viz.render({
        rows: [
          {
            a: { id: 'a', labels: ['Node'], properties: { name: 'Alpha' } },
            b: { id: 'b', labels: ['Node'], properties: { name: 'Beta' } },
            r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'LINKS', properties: {} },
          },
        ],
      });

      // Deliver known positions: node 0 at (-50, 0), node 1 at (50, 0) -> zoomToFit centers at (0, 0)
      const epoch = posted[0].epoch as number;
      workerInst!.onmessage?.({
        data: {
          type: 'positions',
          epoch,
          positions: new Float32Array([-50, 0, 50, 0]),
          alpha: 0.01,
          done: true,
        },
      } as MessageEvent);
      runOneRafTick();

      const cam = rec.camera!;
      const zoom = 800 / (cam.right - cam.left);
      const node0ScreenX = (-50 - (cam.left + cam.right) * 0.5) * zoom + 400;
      const node0ScreenY = 300;

      // pointerdown on node 0 captures pointer
      rec.dispatch('pointerdown', { button: 0, pointerType: 'mouse', pointerId: 7, clientX: node0ScreenX, clientY: node0ScreenY });
      expect(rec.capturedPointers).toEqual([7]);

      // pointermove > 3px pins node in worker; pointerleave during active capture must NOT drop drag
      rec.dispatch('pointermove', { pointerId: 7, clientX: node0ScreenX + 50, clientY: node0ScreenY - 20 });
      rec.dispatch('pointerleave', {});
      const pinMsgs = posted.filter((m) => m.type === 'pin');
      expect(pinMsgs).toHaveLength(1);
      expect(pinMsgs[0].index).toBe(0);

      // pointerup releases capture, unpins node in worker, and MUST NOT fire onNodeClick
      rec.dispatch('pointerup', { button: 0, pointerId: 7, clientX: node0ScreenX + 50, clientY: node0ScreenY - 20 });
      expect(rec.releasedPointers).toEqual([7]);
      const unpinMsgs = posted.filter((m) => m.type === 'unpin');
      expect(unpinMsgs).toHaveLength(1);
      expect(unpinMsgs[0].index).toBe(0);
      expect(clickedNodes).toEqual([]);

      viz.destroy();
    } finally {
      if (originalWorker === undefined) {
        delete (globalThis as Record<string, unknown>).Worker;
      } else {
        (globalThis as Record<string, unknown>).Worker = originalWorker;
      }
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it('discards stale initToken result when setMode("3d") is superseded by setMode("2d") before 3D import resolves', async () => {
    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, { mode: '2d', theme: 'light' });
    await flushMicrotasks();
    expect(created2DRenderers).toHaveLength(1);

    const deferred3D = createDeferred();
    gate3D = deferred3D.promise;

    viz.setMode('3d');
    viz.setMode('2d');
    await flushMicrotasks();

    expect(created2DRenderers[0].disposed).toBe(true);
    expect(created2DRenderers).toHaveLength(2);
    expect(created3DInstances).toHaveLength(0);

    gate3D = null;
    deferred3D.resolve();
    await flushMicrotasks();

    expect(created3DInstances).toHaveLength(0);
    expect(created2DRenderers).toHaveLength(2);
    expect(created2DRenderers[1].disposed).toBe(false);

    viz.destroy();
  });

  it('buffers render() during pending Three.js import, runs layout, and exposes O(1) getStats()', async () => {
    const deferredThree = createDeferred();
    gateThree = deferredThree.promise;

    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, {
      mode: '2d',
      theme: 'light',
      showNodeLabels: true,
    });
    viz.render({
      rows: [
        {
          n: { id: 'a', labels: ['Person'], properties: { name: 'Alice' } },
          m: { id: 'b', labels: ['Person'], properties: { name: 'Bob' } },
          r: { id: 'e1', sourceId: 'a', targetId: 'b', type: 'KNOWS', properties: {} },
        },
      ],
    });

    expect(viz.getStats()).toEqual({ nodes: 2, links: 1 });
    expect(created2DRenderers).toHaveLength(0);

    gateThree = null;
    deferredThree.resolve();
    await flushMicrotasks();

    expect(created2DRenderers).toHaveLength(1);
    runOneRafTick();
    expect(created2DRenderers[0].renderCalls).toBeGreaterThanOrEqual(1);
    expect(overlayCanvasCtx.drawnTexts).toContain('Alice');
    expect(overlayCanvasCtx.drawnTexts).toContain('Bob');

    // Wrapper DOM order puts tooltip strictly AFTER overlay canvas (no z-index clashes)
    const wrapper = (mockContainer.children as Array<Record<string, unknown>>)[0];
    const wrapperChildren = wrapper.children as Array<Record<string, unknown>>;
    const overlayIdx = wrapperChildren.findIndex(
      (c) => (c.attributes as Record<string, string> | undefined)?.['data-grafio-overlay'] === 'true',
    );
    const tooltipIdx = wrapperChildren.findIndex((c) => c.className === 'grafio-tooltip');
    expect(overlayIdx).toBeGreaterThanOrEqual(0);
    expect(tooltipIdx).toBeGreaterThan(overlayIdx);

    viz.destroy();
  });

  it('creates no WebGL2DRenderer when destroy() is called while async Three.js import is pending', async () => {
    const deferredThree = createDeferred();
    gateThree = deferredThree.promise;

    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, { mode: '2d', theme: 'light' });
    viz.destroy();

    gateThree = null;
    deferredThree.resolve();
    await flushMicrotasks();

    expect(created2DRenderers).toHaveLength(0);
    expect(resizeDisconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('updates options live on WebGL2DRenderer without recreating renderer and handles wheel zoom, hover, click, and selection sync', async () => {
    const selectionEvents: Array<string | null> = [];
    const clickedNodes: string[] = [];
    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, {
      mode: '2d',
      theme: 'light',
      showNodeLabels: false,
      showArrows: true,
      onNodeClick: (n) => clickedNodes.push(n.id),
      onSelectionChange: (n) => selectionEvents.push(n ? n.id : null),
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
    runOneRafTick();

    const rec = created2DRenderers[0];
    expect(rec.disposed).toBe(false);

    // Live updateOptions must NOT recreate WebGLRenderer
    viz.updateOptions({ showNodeLabels: true, performanceMode: 'fast', labelZoomThreshold: undefined });
    expect(created2DRenderers).toHaveLength(1);
    expect(rec.disposed).toBe(false);

    // Wheel zoom triggers an on-demand re-render
    const rendersBeforeWheel = rec.renderCalls;
    rec.dispatch('wheel', { deltaY: -120, clientX: 400, clientY: 300, preventDefault: jest.fn() });
    runOneRafTick();
    expect(rec.renderCalls).toBe(rendersBeforeWheel + 1);

    // Clicking empty background far away clears selection cleanly without throwing
    rec.dispatch('pointerdown', { button: 0, clientX: 1, clientY: 1 });
    rec.dispatch('pointerup', { button: 0, clientX: 1, clientY: 1 });

    // Disable focusOnHover -> clears selection and stays on single renderer
    viz.updateOptions({ focusOnHover: false });
    expect(created2DRenderers).toHaveLength(1);
    expect(clickedNodes).toEqual([]);
    expect(selectionEvents).toEqual([]);

    viz.destroy();
    expect(rec.disposed).toBe(true);
  });

  it('observes live document data-theme and matchMedia changes in auto theme mode and tears down watchers cleanly', async () => {
    currentDocTheme = 'light';
    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, { mode: '2d', theme: 'auto' });
    await flushMicrotasks();

    const rec = created2DRenderers[0];
    const lightBg = new Float32Array(4);
    const darkBg = new Float32Array(4);
    parseCssColorToRgba(LIGHT_THEME_TOKENS.background, lightBg, 0);
    parseCssColorToRgba(DARK_THEME_TOKENS.background, darkBg, 0);

    expect(rec.clearColorRgb[0]).toBeCloseTo(lightBg[0], 3);
    expect(mutationCallback).not.toBeNull();
    expect(mediaListeners.size).toBe(1);

    // Live data-theme change -> dark background applied to WebGL clearColor
    currentDocTheme = 'dark';
    mutationCallback!();
    expect(rec.clearColorRgb[0]).toBeCloseTo(darkBg[0], 3);

    // Explicit theme disconnects watchers immediately
    viz.updateOptions({ theme: 'light' });
    expect(mutationDisconnectSpy).toHaveBeenCalledTimes(1);
    expect(mediaListeners.size).toBe(0);
    expect(rec.clearColorRgb[0]).toBeCloseTo(lightBg[0], 3);

    // Back to auto with matchMedia live event
    currentDocTheme = null;
    prefersDarkScheme = false;
    viz.updateOptions({ theme: 'auto' });
    expect(mediaListeners.size).toBe(1);

    prefersDarkScheme = true;
    for (const listener of mediaListeners) {
      listener();
    }
    expect(rec.clearColorRgb[0]).toBeCloseTo(darkBg[0], 3);

    viz.destroy();
    expect(mutationDisconnectSpy).toHaveBeenCalledTimes(2);
    expect(mediaListeners.size).toBe(0);
  });

  it('re-initializes 3D instance on forceEngine/antialias3D change, sets linkOpacity(0.85), and avoids linkWidth cylinders', async () => {
    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, {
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
    expect(created3DInstances[1].forceEngine).toHaveBeenLastCalledWith('d3');
    expect(created3DInstances[1].rendererConfig?.antialias).toBe(true);

    viz.updateOptions({ performanceMode: 'fast' });
    await flushMicrotasks();

    expect(created3DInstances[1]._destructor).toHaveBeenCalledTimes(1);
    expect(created3DInstances).toHaveLength(3);
    expect(created3DInstances[2].rendererConfig?.antialias).toBe(false);

    viz.destroy();
  });

  it('mounts OverlayLabelLayer inside .scene-container before .float-tooltip-kap without z-index and preserves stylesheet positioning', () => {
    const outerHost = createMockDomElement('div');
    outerHost.className = 'graph-wrapper';
    computedPositions.set(outerHost, 'absolute');

    const sceneContainer = createMockDomElement('div');
    sceneContainer.className = 'scene-container';
    (sceneContainer.style as Record<string, string>).position = 'relative';
    computedPositions.set(sceneContainer, 'relative');

    const navInfo = createMockDomElement('div');
    navInfo.className = 'scene-nav-info';
    const tooltipEl = createMockDomElement('div');
    tooltipEl.className = 'float-tooltip-kap';
    const webglCanvas = createMockDomElement('canvas');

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
    expect(overlayIdx).toBeLessThan(tooltipIdx);
    expect((sceneChildren[overlayIdx].style as Record<string, unknown>).zIndex).toBeUndefined();
    expect((outerHost.style as Record<string, string>).position).toBeUndefined();

    layer.destroy();
    expect(sceneChildren.some((c) => (c.attributes as Record<string, string> | undefined)?.['data-grafio-overlay'] === 'true')).toBe(false);

    // Stylesheet `position: absolute` host without `.scene-container` is untouched
    const absHost = createMockDomElement('div');
    (absHost.style as Record<string, string>).position = '';
    computedPositions.set(absHost, 'absolute');
    const absLayer = new OverlayLabelLayer(absHost as unknown as HTMLElement);
    expect((absHost.style as Record<string, string>).position).toBe('');
    absLayer.destroy();

    // `position: static` host gets temporary `relative` and restores on destroy()
    const staticHost = createMockDomElement('div');
    (staticHost.style as Record<string, string>).position = '';
    computedPositions.set(staticHost, 'static');
    const staticLayer = new OverlayLabelLayer(staticHost as unknown as HTMLElement);
    expect((staticHost.style as Record<string, string>).position).toBe('relative');
    staticLayer.destroy();
    expect((staticHost.style as Record<string, string>).position).toBe('');
  });

  it('supports end-to-end 3D hover dimming, overlay focus reveal, large-graph hover guard, live DPR updates, and onSelectionChange', async () => {
    const selectionEvents: Array<string | null> = [];
    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, {
      mode: '3d',
      theme: 'dark',
      showNodeLabels: false,
      showEdgeLabels: false,
      onSelectionChange: (node) => selectionEvents.push(node ? node.id : null),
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
    passed.nodes[0].x = -0.3; passed.nodes[0].y = 0; passed.nodes[0].z = 0;
    passed.nodes[1].x = 0.35; passed.nodes[1].y = 0; passed.nodes[1].z = 0;
    passed.nodes[2].x = 0.7;  passed.nodes[2].y = 0; passed.nodes[2].z = 0;

    runOneRafTick();
    expect(overlayCanvasCtx.drawnTexts).toEqual([]);

    // Hover node 'a' in 3D: dims 'c', highlights 'e1', reveals labels on overlay
    const onNodeHover = inst3D.onNodeHover.mock.calls[0][0] as (n: VisualizerNode | null) => void;
    onNodeHover(passed.nodes[0]);
    const nodeColorFn = inst3D.nodeColor.mock.calls[inst3D.nodeColor.mock.calls.length - 1][0] as (
      n: VisualizerNode,
    ) => string;
    expect(nodeColorFn(passed.nodes[2])).toContain('0.16');
    expect(inst3D.linkWidth).not.toHaveBeenCalled();

    runOneRafTick();
    expect(overlayCanvasCtx.drawnTexts).toEqual(['Gateway', 'Database', 'QUERIES']);

    // Idle tick skips redraw
    const clearsAfterHover = overlayCanvasCtx.clearCount();
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(clearsAfterHover);

    // Live DPR change triggers resize & redraw
    ((globalThis as Record<string, unknown>).window as Record<string, unknown>).devicePixelRatio = 1;
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(clearsAfterHover + 1);

    // Node drag triggers redraw while camera is stationary
    const onNodeDrag = inst3D.onNodeDrag.mock.calls[0][0] as (n: VisualizerNode) => void;
    onNodeDrag(passed.nodes[0]);
    runOneRafTick();
    expect(overlayCanvasCtx.clearCount()).toBe(clearsAfterHover + 2);

    // Large 3D graph (1,100 nodes): hover skips 3D material updates, click applies 3D dimming
    viz.render(makeSyntheticResult(1100, 1400));
    const largePassed = inst3D.graphData.mock.calls[1][0] as { nodes: VisualizerNode[] };
    inst3D.nodeColor.mockClear();
    onNodeHover(largePassed.nodes[0]);
    expect(inst3D.nodeColor).not.toHaveBeenCalled();

    const onNodeClick = inst3D.onNodeClick.mock.calls[0][0] as (n: VisualizerNode) => void;
    onNodeClick(largePassed.nodes[0]);
    expect(inst3D.nodeColor).toHaveBeenCalledTimes(1);

    // Disabling focusOnHover clears selection so re-enabling does not resurrect it
    viz.updateOptions({ focusOnHover: false });
    viz.updateOptions({ focusOnHover: true });
    expect(selectionEvents).toEqual(['n0', null]);

    viz.destroy();
  });

  it('catches dynamic Three.js import failures without leaving an unhandled rejection', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    failThreeImport = true;

    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, { mode: '2d', theme: 'light' });
    await flushMicrotasks();

    expect(errorSpy).toHaveBeenCalledWith(
      '[CypherVisualizer] Failed to initialize renderer:',
      expect.any(Error),
    );
    expect(created2DRenderers).toHaveLength(0);
    expect(String(mockContainer.innerHTML)).toContain('data-grafio-error="true"');

    viz.destroy();
  });

  it('renders a visible fallback message when WebGLRenderer creation throws (WebGL unavailable)', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    failWebGLRendererInit = true;

    const viz = new CypherVisualizer(mockContainer as unknown as HTMLElement, { mode: '2d', theme: 'dark' });
    await flushMicrotasks();

    expect(errorSpy).toHaveBeenCalledWith(
      '[CypherVisualizer] Failed to initialize renderer:',
      expect.any(Error),
    );
    expect(created2DRenderers).toHaveLength(0);
    expect(String(mockContainer.innerHTML)).toContain('data-grafio-error="true"');
    expect(String(mockContainer.innerHTML)).toContain('WebGL disabled in test');

    viz.destroy();
  });
});
