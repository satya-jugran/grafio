---
sidebar_position: 2
title: "@grafio/visualizer"
description: High-performance WebGL 2D and 3D Cypher graph visualizer
---

# @grafio/visualizer

`@grafio/visualizer` is the official high-performance WebGL graph rendering library for Grafio. It provides the `CypherVisualizer` class, designed to directly consume and render Cypher query results in the browser at scale (from tens to tens of thousands of nodes):

- **Unified WebGL 2D Renderer (Three.js):** Renders all nodes in a single anti-aliased SDF `InstancedBufferGeometry` draw call, all straight/curved/self-loop edges in a single batched `THREE.LineSegments` draw call, and directional arrows in a single instanced draw call.
- **Off-Main-Thread Force Layout:** Runs a flat typed-array Barnes-Hut 2D force simulation inside an inline Blob Web Worker with Transferable `Float32Array` position streaming (plus automatic main-thread fallback under strict CSP).
- **WebGL 3D Renderer (`3d-force-graph`):** Size-adaptive physics (`d3` / `ngraph`), adaptive geometry resolution, and crisp 3D curved links & arrows.
- **Collision-Free High-DPI Labels:** Shared 2D canvas overlay (`OverlayLabelLayer`) with viewport frustum culling, zoom-based Level of Detail (LOD), cached text widths, and O(1) spatial-hash collision avoidance—zero WebGL text textures and zero label pile-ups.
- **Interactive Focus & Theming:** 1-hop neighborhood highlighting on hover/click, logarithmic degree-based node sizing, and automatic `light` / `dark` theme synchronization.

## Installation

```bash
npm install @grafio/visualizer
```

Its rendering dependencies (`three` and `3d-force-graph`) are externalized from the bundle and resolved via npm so host apps never load duplicate copies of Three.js.

> **Note:** For server-side rendered (SSR) frameworks like Next.js or Docusaurus, `CypherVisualizer` uses dynamic imports so browser/WebGL dependencies never crash server builds.

## Initialization

Instantiate `CypherVisualizer` with a DOM container and an optional configuration object. A `requestAnimationFrame`-throttled `ResizeObserver` keeps the WebGL canvas and label overlay synchronized with flex/resizable containers automatically.

```typescript
import { CypherVisualizer } from '@grafio/visualizer';

const container = document.getElementById('graph-container')!;

const visualizer = new CypherVisualizer(container, {
  mode: '2d',             // '2d' (Three.js WebGL + Worker) or '3d'
  theme: 'auto',          // 'light' | 'dark' | 'auto'
  showArrows: true,
  showTooltips: true,
  showNodeLabels: true,
  showEdgeLabels: false,
  nodeSizeByDegree: true,
  focusOnHover: true,
  onNodeClick: (node) => console.log('Clicked node:', node),
  onSelectionChange: (node) => console.log('Selected node:', node),
});
```

## Configuration Options

The `CypherVisualizer` constructor and `updateOptions()` accept a `VisualizerOptions` object:

| Option | Type | Default | Description |
|---|---|---|---|
| `mode` | `'2d' \| '3d'` | `'2d'` | Rendering mode (`2d` uses the Three.js WebGL 2D engine + Web Worker; `3d` uses `3d-force-graph`). |
| `theme` | `'light' \| 'dark' \| 'auto'` | `'auto'` | Color theme. `'auto'` watches `data-theme`, `.dark`, and `prefers-color-scheme` live. |
| `showArrows` | `boolean` | `false` | Displays directional arrows on relationship links. |
| `showTooltips` | `boolean` | `true` | Displays rich HTML tooltips with label badges, degree, and JSON properties on hover. |
| `showNodeLabels` | `boolean` | `false` | Displays collision-culled, zoom-aware pill labels beneath nodes (`name` → `title` → `label` → `id`). |
| `showEdgeLabels` | `boolean` | `false` | Displays relationship type labels on visible links long enough to fit cleanly. |
| `nodeSizeByDegree` | `boolean` | `true` | Scales node size logarithmically by connection degree so hubs stand out naturally. |
| `focusOnHover` | `boolean` | `true` | Dims unrelated nodes/edges on hover or click selection and reveals 1-hop neighbor & incident edge labels. |
| `maxLabelLength` | `number` | `24` | Maximum characters before Unicode-safe ellipsis truncation (`…`). |
| `labelZoomThreshold` | `number` | `0.65` | 2D zoom scale below which only top viewport hubs are labeled. |
| `edgeLabelZoomThreshold` | `number` | `1.1` | 2D zoom scale below which general edge labels are hidden. |
| `nodeLabelFormatter` | `(node: VisualizerNode) => string` | `undefined` | Custom node display-label formatter overriding the default `name` → `title` → `label` → `id` chain. |
| `edgeLabelFormatter` | `(link: VisualizerLink) => string` | `undefined` | Custom edge display-label formatter overriding `link.type`. |
| `forceEngine` | `'auto' \| 'd3' \| 'ngraph'` | `'auto'` | 3D physics engine (`'auto'` selects `'ngraph'` for ≥250 nodes). |
| `performanceMode` | `'auto' \| 'quality' \| 'fast'` | `'auto'` | Tunes warmup ticks, cooldown, decay, and 3D detail tiers. |
| `onNodeClick` | `(node: VisualizerNode) => void` | `undefined` | Callback fired when a node is clicked. |
| `onLinkClick` | `(link: VisualizerLink) => void` | `undefined` | Callback fired when a relationship link is clicked. |
| `onSelectionChange` | `(node: VisualizerNode \| null) => void` | `undefined` | Callback fired when click-locked selection changes or clears (toggle-off, background click, `clearSelection()`). |

## Methods

### `render(cypherResult)`
Accepts a `CypherResult` object returned directly from `@grafio/browser` or `grafio`. Automatically extracts nodes and edges, synthesizes minimal stubs for dangling endpoints, computes degrees, hub ranks, parallel/bidirectional curvatures, and 1-hop adjacency maps, and starts the layout.

```typescript
visualizer.render(result);
```

### `updateOptions(partial: Partial<VisualizerOptions>)`
Applies visual, label, theme, focus, or physics option changes live **without** destroying the renderer or losing node positions (reheating the simulation automatically when physics presets change).

```typescript
visualizer.updateOptions({
  showNodeLabels: true,
  theme: 'dark',
  performanceMode: 'fast',
});
```

### `setMode(mode: '2d' | '3d')`
Cleanly disposes the active backend and switches between WebGL 2D and WebGL 3D while preserving the loaded graph data.

```typescript
visualizer.setMode('3d');
```

### `zoomToFit(durationMs?: number, padding?: number)`
Smoothly animates the camera to frame all currently loaded nodes.

```typescript
visualizer.zoomToFit(400, 48);
```

### `clearSelection()`
Clears the currently click-locked focus selection (and emits `onSelectionChange(null)`).

### `getStats(): { nodes: number; links: number }`
Returns the extracted node and link counts in O(1) without re-running `extractGraphData`.

### `destroy()`
Terminates the layout Web Worker (revoking its Blob URL), disconnects `ResizeObserver` / `MutationObserver` / `matchMedia` listeners, disposes WebGL resources and overlay canvases, and clears the container.

```typescript
visualizer.destroy();
```

## Complete Usage Example

```typescript
import { Graph } from '@grafio/browser';
import { CypherVisualizer } from '@grafio/visualizer';

async function visualizeResults() {
  const graph = new Graph();
  const result = await graph.query(`MATCH (n)-[r]->(m) RETURN n, r, m`);

  const container = document.getElementById('my-container')!;
  const visualizer = new CypherVisualizer(container, {
    mode: '2d',
    theme: 'auto',
    showArrows: true,
    showNodeLabels: true,
  });

  visualizer.render(result);
  console.log('Rendered:', visualizer.getStats());
}
```

## Migrating from `8.4.x` to `8.5.0`

`8.5.0` replaces the Canvas 2D (`force-graph`) and 3D `SpriteText` (`three-spritetext`) rendering paths with a unified Three.js WebGL 2D + Blob Web Worker engine and a shared high-DPI 2D label overlay, alongside a cleaner public API:

| Previous (`8.4.x`) | New (`8.5.0`) |
|---|---|
| `showPermanentLabels` | `showNodeLabels` |
| `showHoverData` | `showTooltips` |
| `node.label` | `node.primaryLabel`, `node.labels`, `node.displayLabel` |
| `link.name` | `link.type` (plus auto-computed `link.curvature`) |
| Re-creating instance on option toggle | `visualizer.updateOptions(partial)` |
| Dependencies: `three`, `3d-force-graph`, `force-graph`, `three-spritetext` | Dependencies: `three`, `3d-force-graph` |

