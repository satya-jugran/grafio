export interface LinkGeometryRef {
  sourceIndex: number;
  targetIndex: number;
  curvature: number;
}

/**
 * Flat uniform-grid 2D spatial index operating directly on `Float32Array` node
 * positions (`[x0, y0, x1, y1, ...]`) and radii (`[r0, r1, ...]`).
 *
 * Designed for fast rebuilds (< 2 ms at 50k nodes), O(1) point hit-testing, and
 * viewport frustum queries without per-node object allocations.
 */
export class SpatialGrid2D {
  private cellSize: number;
  private readonly cells = new Map<number, number[]>();
  private maxRadius = 0;
  private nodeCount = 0;
  private positions: Float32Array = new Float32Array(0);
  private radii: Float32Array = new Float32Array(0);

  constructor(cellSize: number = 32) {
    this.cellSize = Math.max(8, cellSize);
  }

  public clear(): void {
    this.cells.clear();
    this.maxRadius = 0;
    this.nodeCount = 0;
  }

  public rebuild(
    positions: Float32Array,
    radii: Float32Array,
    nodeCount: number,
    cellSize?: number,
  ): void {
    this.cells.clear();
    this.positions = positions;
    this.radii = radii;
    this.nodeCount = nodeCount;
    this.maxRadius = 0;

    if (nodeCount <= 0) return;

    if (cellSize !== undefined && cellSize >= 8) {
      this.cellSize = cellSize;
    }

    const invCell = 1 / this.cellSize;
    for (let i = 0; i < nodeCount; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

      const r = i < radii.length ? radii[i] : 4;
      if (r > this.maxRadius) this.maxRadius = r;

      const cx = Math.floor(x * invCell);
      const cy = Math.floor(y * invCell);
      const key = this.cellKey(cx, cy);
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = [];
        this.cells.set(key, bucket);
      }
      bucket.push(i);
    }
  }

  /**
   * Find the closest node covering `(worldX, worldY)` within `radius + hitPadding`.
   * Returns the 0-based node index, or `-1` if no node is hit.
   */
  public findNodeAt(worldX: number, worldY: number, hitPadding: number = 2): number {
    if (this.nodeCount <= 0) return -1;

    const searchRadius = this.maxRadius + Math.max(0, hitPadding);
    const invCell = 1 / this.cellSize;
    const minCx = Math.floor((worldX - searchRadius) * invCell);
    const maxCx = Math.floor((worldX + searchRadius) * invCell);
    const minCy = Math.floor((worldY - searchRadius) * invCell);
    const maxCy = Math.floor((worldY + searchRadius) * invCell);

    let bestIdx = -1;
    let bestDistSq = Infinity;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket) continue;

        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          const dx = worldX - this.positions[idx * 2];
          const dy = worldY - this.positions[idx * 2 + 1];
          const hitR = (idx < this.radii.length ? this.radii[idx] : 4) + hitPadding;
          const distSq = dx * dx + dy * dy;
          if (distSq <= hitR * hitR && distSq < bestDistSq) {
            bestDistSq = distSq;
            bestIdx = idx;
          }
        }
      }
    }

    return bestIdx;
  }

  /**
   * Collect indices of all nodes inside `[minX, maxX] x [minY, maxY]`.
   * Falls back to a tight linear scan when the query spans too many grid cells
   * (e.g. when zoomed very far out).
   */
  public queryRect(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    outIndices: number[] = [],
  ): number[] {
    outIndices.length = 0;
    if (this.nodeCount <= 0) return outIndices;

    const invCell = 1 / this.cellSize;
    const minCx = Math.floor(minX * invCell);
    const maxCx = Math.floor(maxX * invCell);
    const minCy = Math.floor(minY * invCell);
    const maxCy = Math.floor(maxY * invCell);
    const cellSpan = (maxCx - minCx + 1) * (maxCy - minCy + 1);

    if (cellSpan > this.cells.size * 2 || cellSpan > 4096) {
      for (let i = 0; i < this.nodeCount; i++) {
        const x = this.positions[i * 2];
        const y = this.positions[i * 2 + 1];
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
          outIndices.push(i);
        }
      }
      return outIndices;
    }

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          const x = this.positions[idx * 2];
          const y = this.positions[idx * 2 + 1];
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
            outIndices.push(idx);
          }
        }
      }
    }

    return outIndices;
  }

  /**
   * Find the closest link within `hitThreshold` world units of `(worldX, worldY)`.
   * Handles straight links, quadratic curved parallel links, and self-loops.
   */
  public findLinkAt(
    worldX: number,
    worldY: number,
    hitThreshold: number,
    links: readonly LinkGeometryRef[],
  ): number {
    if (links.length === 0 || this.nodeCount <= 0) return -1;

    const threshSq = hitThreshold * hitThreshold;
    let bestIdx = -1;
    let bestDistSq = threshSq;
    const pos = this.positions;

    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      const sOff = link.sourceIndex * 2;
      const tOff = link.targetIndex * 2;
      const sx = pos[sOff];
      const sy = pos[sOff + 1];
      const tx = pos[tOff];
      const ty = pos[tOff + 1];

      if (link.sourceIndex === link.targetIndex) {
        // Self-loop approximated by a circle above the node
        const loopR = (link.curvature || 0.4) * 32;
        const cx = sx;
        const cy = sy + loopR;
        const distToCenter = Math.hypot(worldX - cx, worldY - cy);
        const d = Math.abs(distToCenter - loopR);
        const dSq = d * d;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
        continue;
      }

      if (Math.abs(link.curvature) < 1e-4) {
        // Quick AABB reject
        const pad = hitThreshold;
        if (
          worldX < Math.min(sx, tx) - pad
          || worldX > Math.max(sx, tx) + pad
          || worldY < Math.min(sy, ty) - pad
          || worldY > Math.max(sy, ty) + pad
        ) {
          continue;
        }

        const dSq = pointToSegmentDistSq(worldX, worldY, sx, sy, tx, ty);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      } else {
        const dx = tx - sx;
        const dy = ty - sy;
        const cpX = (sx + tx) * 0.5 - dy * link.curvature;
        const cpY = (sy + ty) * 0.5 + dx * link.curvature;

        // Quick AABB reject using convex hull of quadratic Bezier control points
        const pad = hitThreshold;
        if (
          worldX < Math.min(sx, tx, cpX) - pad
          || worldX > Math.max(sx, tx, cpX) + pad
          || worldY < Math.min(sy, ty, cpY) - pad
          || worldY > Math.max(sy, ty, cpY) + pad
        ) {
          continue;
        }

        // Approximate curve distance with 6 chords
        let prevX = sx;
        let prevY = sy;
        for (let seg = 1; seg <= 6; seg++) {
          const t = seg / 6;
          const mt = 1 - t;
          const nx = mt * mt * sx + 2 * mt * t * cpX + t * t * tx;
          const ny = mt * mt * sy + 2 * mt * t * cpY + t * t * ty;
          const dSq = pointToSegmentDistSq(worldX, worldY, prevX, prevY, nx, ny);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
          prevX = nx;
          prevY = ny;
        }
      }
    }

    return bestIdx;
  }

  private cellKey(cx: number, cy: number): number {
    return (cx + 131072) * 262144 + (cy + 131072);
  }
}

export function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-8) {
    const ex = px - x1;
    const ey = py - y1;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}
