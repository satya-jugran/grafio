import type { VisualizerGraphData } from './types';

export interface FocusNeighborhood {
  activeNodeId: string | null;
  highlightedNodeIds: ReadonlySet<string>;
  highlightedLinkIds: ReadonlySet<string>;
}

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

export const EMPTY_FOCUS_NEIGHBORHOOD: FocusNeighborhood = {
  activeNodeId: null,
  highlightedNodeIds: EMPTY_SET,
  highlightedLinkIds: EMPTY_SET,
};

/**
 * Compute the 1-hop highlighted node and link sets for the currently focused
 * node (hover takes temporary precedence over click selection).
 */
export function computeFocusNeighborhood(
  hoveredNodeId: string | null,
  selectedNodeId: string | null,
  data: VisualizerGraphData | null,
  enabled: boolean,
): FocusNeighborhood {
  if (!enabled || !data) {
    return EMPTY_FOCUS_NEIGHBORHOOD;
  }

  const activeNodeId = hoveredNodeId ?? selectedNodeId;
  if (!activeNodeId) {
    return EMPTY_FOCUS_NEIGHBORHOOD;
  }

  const highlightedNodeIds = new Set<string>();
  highlightedNodeIds.add(activeNodeId);

  const neighbors = data.adjacency.get(activeNodeId);
  if (neighbors) {
    for (const neighborId of neighbors) {
      highlightedNodeIds.add(neighborId);
    }
  }

  const incident = data.incidentLinks.get(activeNodeId);
  const highlightedLinkIds = incident ? new Set<string>(incident) : EMPTY_SET;

  return {
    activeNodeId,
    highlightedNodeIds,
    highlightedLinkIds,
  };
}
