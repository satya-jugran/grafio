import { resolveRawNodeDisplayLabel } from './labelEngine';
import type {
  VisualizerEdgeData,
  VisualizerGraphData,
  VisualizerLink,
  VisualizerNode,
  VisualizerNodeData,
} from './types';

export type {
  VisualizerNodeData,
  VisualizerEdgeData,
  VisualizerNode,
  VisualizerLink,
  VisualizerGraphData,
};

export function isVisualizerEdgeData(value: object): value is VisualizerEdgeData {
  const candidate = value as Partial<VisualizerEdgeData>;
  return typeof candidate.id === 'string'
    && typeof candidate.sourceId === 'string'
    && typeof candidate.targetId === 'string'
    && typeof candidate.type === 'string';
}

export function isVisualizerNodeData(value: object): value is VisualizerNodeData {
  const candidate = value as Partial<VisualizerNodeData>;
  return typeof candidate.id === 'string'
    && Array.isArray(candidate.labels)
    && !('sourceId' in value);
}

/**
 * Extract enriched graph data (nodes, links, degrees, hub ranks, parallel-edge
 * curvatures, and 1-hop adjacency lookups) from Cypher result rows.
 *
 * Synthesizes minimal stub nodes for any dangling edge endpoints absent from
 * the projected result set, and guards against circular object graphs.
 */
export function extractGraphData(
  rows: ReadonlyArray<Readonly<Record<string, unknown>>>,
): VisualizerGraphData {
  const nodesMap = new Map<string, VisualizerNode>();
  const edgesMap = new Map<string, VisualizerLink>();
  const visitedObjects = new WeakSet<object>();

  const processValue = (val: unknown): void => {
    if (!val || typeof val !== 'object') return;
    if (visitedObjects.has(val)) return;
    visitedObjects.add(val);

    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        processValue(val[i]);
      }
      return;
    }

    // Check if Edge: must have id, sourceId, targetId, type
    if (isVisualizerEdgeData(val)) {
      if (!edgesMap.has(val.id)) {
        edgesMap.set(val.id, {
          id: val.id,
          source: val.sourceId,
          target: val.targetId,
          type: val.type,
          curvature: 0,
          data: val,
        });
      }
      return;
    }

    // Check if Node: must have id, labels (and no sourceId to be safe)
    if (isVisualizerNodeData(val)) {
      if (!nodesMap.has(val.id)) {
        const labels = val.labels.filter((l): l is string => typeof l === 'string' && l.length > 0);
        nodesMap.set(val.id, {
          id: val.id,
          labels,
          primaryLabel: labels[0] || 'Node',
          displayLabel: resolveRawNodeDisplayLabel(val.id, val),
          degree: 0,
          hubRank: 0,
          data: val,
        });
      }
      return;
    }

    // Recurse into nested projection objects (paths, maps, etc.)
    const values = Object.values(val);
    for (let i = 0; i < values.length; i++) {
      processValue(values[i]);
    }
  };

  for (let i = 0; i < rows.length; i++) {
    const rowValues = Object.values(rows[i]);
    for (let j = 0; j < rowValues.length; j++) {
      processValue(rowValues[j]);
    }
  }

  // Synthesize minimal stub nodes for any dangling edge endpoints
  for (const link of edgesMap.values()) {
    const srcId = typeof link.source === 'string' ? link.source : link.source.id;
    if (!nodesMap.has(srcId)) {
      nodesMap.set(srcId, {
        id: srcId,
        labels: [],
        primaryLabel: 'Node',
        displayLabel: srcId,
        degree: 0,
        hubRank: 0,
      });
    }
    const tgtId = typeof link.target === 'string' ? link.target : link.target.id;
    if (!nodesMap.has(tgtId)) {
      nodesMap.set(tgtId, {
        id: tgtId,
        labels: [],
        primaryLabel: 'Node',
        displayLabel: tgtId,
        degree: 0,
        hubRank: 0,
      });
    }
  }

  const nodes = Array.from(nodesMap.values());
  const links = Array.from(edgesMap.values());

  return enrichGraphMetrics(nodes, links, nodesMap);
}

function getEndpointId(endpoint: string | VisualizerNode): string {
  return typeof endpoint === 'string' ? endpoint : endpoint.id;
}

/**
 * Compute degree, deterministic hubRank, parallel/self-loop curvature, and
 * 1-hop adjacency / incident-link indices in O(V log V + E).
 */
export function enrichGraphMetrics(
  nodes: VisualizerNode[],
  links: VisualizerLink[],
  existingNodeMap?: Map<string, VisualizerNode>,
): VisualizerGraphData {
  const nodeMap = existingNodeMap ?? new Map<string, VisualizerNode>();
  if (!existingNodeMap) {
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].degree = 0;
      nodeMap.set(nodes[i].id, nodes[i]);
    }
  }

  const adjacency = new Map<string, Set<string>>();
  const incidentLinks = new Map<string, Set<string>>();
  const pairGroups = new Map<string, VisualizerLink[]>();

  for (let i = 0; i < nodes.length; i++) {
    adjacency.set(nodes[i].id, new Set());
    incidentLinks.set(nodes[i].id, new Set());
  }

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const srcId = getEndpointId(link.source);
    const tgtId = getEndpointId(link.target);

    const srcNode = nodeMap.get(srcId);
    const tgtNode = nodeMap.get(tgtId);
    if (srcNode) srcNode.degree++;
    if (tgtNode) tgtNode.degree++;

    adjacency.get(srcId)?.add(tgtId);
    adjacency.get(tgtId)?.add(srcId);
    incidentLinks.get(srcId)?.add(link.id);
    incidentLinks.get(tgtId)?.add(link.id);

    const pairKey = srcId <= tgtId ? `${srcId}\u0000${tgtId}` : `${tgtId}\u0000${srcId}`;
    let group = pairGroups.get(pairKey);
    if (!group) {
      group = [];
      pairGroups.set(pairKey, group);
    }
    group.push(link);
  }

  // Assign curvature so parallel, bidirectional, and self-loop edges fan out cleanly
  for (const group of pairGroups.values()) {
    const firstSrc = getEndpointId(group[0].source);
    const firstTgt = getEndpointId(group[0].target);

    if (firstSrc === firstTgt) {
      // Self-loops
      for (let i = 0; i < group.length; i++) {
        group[i].curvature = group.length === 1 ? 0.4 : 0.35 + i * 0.18;
      }
      continue;
    }

    if (group.length === 1) {
      group[0].curvature = 0;
      continue;
    }

    const step = group.length === 2
      ? 0.34
      : Math.min(0.24, 0.72 / (group.length - 1));
    const midpoint = (group.length - 1) / 2;

    for (let i = 0; i < group.length; i++) {
      const link = group[i];
      const srcId = getEndpointId(link.source);
      const tgtId = getEndpointId(link.target);
      const canonicalSign = srcId < tgtId ? 1 : -1;
      const offset = (i - midpoint) * step;
      link.curvature = Number((offset * canonicalSign).toFixed(4));
    }
  }

  // Compute deterministic hubRank (0 = highest degree node)
  const ranked = nodes.slice().sort((a, b) => {
    if (b.degree !== a.degree) return b.degree - a.degree;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  for (let i = 0; i < ranked.length; i++) {
    ranked[i].hubRank = i;
  }

  return {
    nodes,
    links,
    adjacency,
    incidentLinks,
  };
}
