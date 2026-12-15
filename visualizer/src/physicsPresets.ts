import type { VisualizerForceEngine, VisualizerPerformanceMode } from './types';

export type GraphSizeTier = 'small' | 'medium' | 'large';

export interface PhysicsPreset {
  tier: GraphSizeTier;
  warmupTicks: number;
  cooldownTicks: number;
  cooldownTime: number;
  d3AlphaDecay: number;
  d3VelocityDecay: number;
  chargeStrength: number;
  chargeDistanceMax: number;
  chargeTheta: number;
  linkDistance: number;
  forceEngine3D: 'd3' | 'ngraph';
  nodeResolution3D: number;
  arrowResolution3D: number;
  antialias3D: boolean;
  autoSuppressEdgeLabels: boolean;
  autoSuppressArrows: boolean;
  maxHubLabelsZoomedOut: number;
  maxOverlayLabels3D: number;
  maxOverlayEdgeLabels3D: number;
}

/**
 * Compute size-adaptive simulation & rendering parameters so small graphs look
 * lush while high-volume graphs converge rapidly and stay responsive.
 */
export function computePhysicsPreset(
  nodeCount: number,
  linkCount: number,
  performanceMode: VisualizerPerformanceMode = 'auto',
  forceEngine: VisualizerForceEngine = 'auto',
): PhysicsPreset {
  const effectiveVolume = Math.max(nodeCount, Math.floor(linkCount * 0.6));

  let tier: GraphSizeTier;
  if (performanceMode === 'fast') {
    tier = effectiveVolume >= 250 ? 'large' : 'medium';
  } else if (performanceMode === 'quality') {
    tier = effectiveVolume >= 1500 ? 'medium' : 'small';
  } else {
    if (effectiveVolume >= 1000) {
      tier = 'large';
    } else if (effectiveVolume >= 250) {
      tier = 'medium';
    } else {
      tier = 'small';
    }
  }

  const resolve3DEngine = (recommended: 'd3' | 'ngraph'): 'd3' | 'ngraph' => {
    if (forceEngine === 'd3' || forceEngine === 'ngraph') return forceEngine;
    return recommended;
  };

  if (tier === 'small') {
    return {
      tier,
      warmupTicks: 20,
      cooldownTicks: 180,
      cooldownTime: 6000,
      d3AlphaDecay: 0.03,
      d3VelocityDecay: 0.35,
      chargeStrength: -120,
      chargeDistanceMax: 450,
      chargeTheta: 0.85,
      linkDistance: 45,
      forceEngine3D: resolve3DEngine('d3'),
      nodeResolution3D: 8,
      arrowResolution3D: 8,
      antialias3D: true,
      autoSuppressEdgeLabels: false,
      autoSuppressArrows: false,
      maxHubLabelsZoomedOut: 16,
      maxOverlayLabels3D: 180,
      maxOverlayEdgeLabels3D: 80,
    };
  }

  if (tier === 'medium') {
    return {
      tier,
      warmupTicks: 60,
      cooldownTicks: 120,
      cooldownTime: 4000,
      d3AlphaDecay: 0.055,
      d3VelocityDecay: 0.4,
      chargeStrength: -90,
      chargeDistanceMax: 300,
      chargeTheta: 0.92,
      linkDistance: 35,
      forceEngine3D: resolve3DEngine('ngraph'),
      nodeResolution3D: 6,
      arrowResolution3D: 6,
      antialias3D: true,
      autoSuppressEdgeLabels: performanceMode === 'fast',
      autoSuppressArrows: false,
      maxHubLabelsZoomedOut: 18,
      maxOverlayLabels3D: 120,
      maxOverlayEdgeLabels3D: 50,
    };
  }

  return {
    tier,
    warmupTicks: 80,
    cooldownTicks: 80,
    cooldownTime: 2500,
    d3AlphaDecay: 0.08,
    d3VelocityDecay: 0.45,
    chargeStrength: -70,
    chargeDistanceMax: 220,
    chargeTheta: 0.96,
    linkDistance: 28,
    forceEngine3D: resolve3DEngine('ngraph'),
    nodeResolution3D: 4,
    arrowResolution3D: 4,
    antialias3D: false,
    autoSuppressEdgeLabels: performanceMode !== 'quality',
    autoSuppressArrows: performanceMode === 'fast',
    maxHubLabelsZoomedOut: 20,
    maxOverlayLabels3D: 80,
    maxOverlayEdgeLabels3D: 30,
  };
}
