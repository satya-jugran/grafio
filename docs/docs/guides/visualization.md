# Visualization

Export your graph to Mermaid diagrams for static visualization, or use [`@grafio/visualizer`](../supporting-libraries/grafio-visualizer) for interactive WebGL 2D and 3D graph exploration in the browser.

## Quick Start

```typescript
import { InMemoryGraphFactory, GraphToMermaid } from 'grafio';

const factory = new InMemoryGraphFactory();
const graph = factory.forGraph('default');
// ... add nodes and edges ...

const mermaid = await GraphToMermaid.fromGraph(graph);
console.log(mermaid.toString());
```

## Output Example

```mermaid
flowchart TD
    abc123["Person | Alice"]
    def456["Person | Bob"]
    ghi789["Course | Python 101"]
    abc123 -->|"AUTHOR_OF"| ghi789
    def456 -->|"ENROLLED_IN"| ghi789
```

## Options

```typescript
interface MermaidOptions {
  showProperties?: boolean;    // default: false
  includeEdgeLabels?: boolean; // default: true
  direction?: 'TD' | 'LR';     // default: 'TD'
}
```

### Show Properties

```typescript
const mermaid = await GraphToMermaid.fromGraph(graph, {
  showProperties: true
});
/*
flowchart TD
    abc123["Person | name: Alice | age: 30"]
*/
```

### Flowchart Direction

```typescript
// Top-down (default)
const td = await GraphToMermaid.fromGraph(graph, { direction: 'TD' });

// Left-right
const lr = await GraphToMermaid.fromGraph(graph, { direction: 'LR' });
```

## Using with Serialized Data

```typescript
// From JSON (synchronous)
const json = await graph.exportJSON();
const mermaid = new GraphToMermaid(JSON.stringify(json));
// or
const mermaid2 = new GraphToMermaid(json);
```

## Rendering Mermaid

### Mermaid Live Editor

Copy the output and paste into [Mermaid Live Editor](https://mermaid.live).

### VS Code Extension

Install the [Mermaid Markdown Preview](https://marketplace.visualstudio.com/items?itemName=bierner.markdown-mermaid) extension.

## Next Steps

- [`@grafio/visualizer`](../supporting-libraries/grafio-visualizer) — interactive WebGL 2D & 3D graph renderer for Cypher results
- [Serialization](./serialization) — JSON export/import
- [Core Concepts](./core-concepts) — graph data model
- [API Reference](../api-reference/graph-to-mermaid) — full API