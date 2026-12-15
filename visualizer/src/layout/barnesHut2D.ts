export interface BarnesHut2DParams {
  chargeStrength: number;
  chargeDistanceMax: number;
  chargeTheta: number;
  linkDistance: number;
  alphaDecay: number;
  velocityDecay: number;
  alphaMin?: number;
  gravity?: number;
  cooldownTicks?: number;
}

export interface BarnesHut2DEngine {
  readonly nodeCount: number;
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  getAlpha(): number;
  isFinished(): boolean;
  updateParams(params: Partial<BarnesHut2DParams>): void;
  pinNode(index: number, x: number, y: number): void;
  unpinNode(index: number): void;
  reheat(alpha?: number): void;
  tick(): boolean;
  warmup(ticks: number): void;
}

/**
 * Self-contained factory for a flat typed-array Barnes-Hut 2D force-directed
 * layout engine.
 *
 * IMPORTANT: This function intentionally has ZERO outer module references or
 * imports so it can be serialized directly via `.toString()` into an inline
 * Blob Web Worker (surviving esbuild minification cleanly) while also running
 * directly on the main thread or in Jest unit tests.
 */
export function createBarnesHut2DEngine(
  nodeCount: number,
  sources: Uint32Array,
  targets: Uint32Array,
  initialParams: BarnesHut2DParams,
): BarnesHut2DEngine {
  const n = Math.max(0, nodeCount | 0);
  const linkCount = Math.min(sources.length, targets.length);
  const positions = new Float32Array(n * 2);
  const velocities = new Float32Array(n * 2);
  const pinned = new Uint8Array(n);
  const degrees = new Float32Array(n);

  // Deterministic phyllotaxis spiral initialization (matches d3-force layout balance)
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const initialRadius = 10;
  for (let i = 0; i < n; i++) {
    const r = initialRadius * Math.sqrt(0.5 + i);
    const a = i * goldenAngle;
    positions[i * 2] = r * Math.cos(a);
    positions[i * 2 + 1] = r * Math.sin(a);
    degrees[i] = 1;
  }

  for (let i = 0; i < linkCount; i++) {
    const s = sources[i];
    const t = targets[i];
    if (s < n) degrees[s]++;
    if (t < n) degrees[t]++;
  }

  let chargeStrength = initialParams.chargeStrength;
  let chargeDistanceMax = initialParams.chargeDistanceMax;
  let chargeTheta = initialParams.chargeTheta;
  let linkDistance = initialParams.linkDistance;
  let alphaDecay = initialParams.alphaDecay;
  let velocityDecay = initialParams.velocityDecay;
  let alphaMin = initialParams.alphaMin !== undefined ? initialParams.alphaMin : 0.002;
  let gravity = initialParams.gravity !== undefined ? initialParams.gravity : 0.04;
  let cooldownTicks = initialParams.cooldownTicks !== undefined ? initialParams.cooldownTicks : 180;

  let alpha = 1;
  let tickCount = 0;

  // Flat-array quadtree storage (reused across ticks for zero GC churn)
  let treeCapacity = Math.max(64, n * 4);
  let qX0 = new Float32Array(treeCapacity);
  let qY0 = new Float32Array(treeCapacity);
  let qX1 = new Float32Array(treeCapacity);
  let qY1 = new Float32Array(treeCapacity);
  let qMass = new Float32Array(treeCapacity);
  let qComX = new Float32Array(treeCapacity);
  let qComY = new Float32Array(treeCapacity);
  let qBody = new Int32Array(treeCapacity); // >= 0: leaf body index, -1: empty, -2: internal node
  let qChildren = new Int32Array(treeCapacity * 4); // 4 child indices per quad (-1 = none)
  let treeSize = 0;

  // Iterative traversal stack (avoids recursion overhead and stack limits)
  let stackCapacity = 256;
  let stack = new Int32Array(stackCapacity);

  function growTree(): void {
    const nextCap = treeCapacity * 2;
    const growF32 = (old: Float32Array) => {
      const next = new Float32Array(nextCap);
      next.set(old);
      return next;
    };
    const nextBody = new Int32Array(nextCap);
    nextBody.set(qBody);
    const nextChildren = new Int32Array(nextCap * 4);
    nextChildren.set(qChildren);

    qX0 = growF32(qX0);
    qY0 = growF32(qY0);
    qX1 = growF32(qX1);
    qY1 = growF32(qY1);
    qMass = growF32(qMass);
    qComX = growF32(qComX);
    qComY = growF32(qComY);
    qBody = nextBody;
    qChildren = nextChildren;
    treeCapacity = nextCap;
  }

  function allocQuad(x0: number, y0: number, x1: number, y1: number): number {
    if (treeSize >= treeCapacity) {
      growTree();
    }
    const idx = treeSize++;
    qX0[idx] = x0;
    qY0[idx] = y0;
    qX1[idx] = x1;
    qY1[idx] = y1;
    qMass[idx] = 0;
    qComX[idx] = 0;
    qComY[idx] = 0;
    qBody[idx] = -1;
    const cOff = idx * 4;
    qChildren[cOff] = -1;
    qChildren[cOff + 1] = -1;
    qChildren[cOff + 2] = -1;
    qChildren[cOff + 3] = -1;
    return idx;
  }

  function getOrCreateChild(parent: number, quadrant: number): number {
    const cSlot = parent * 4 + quadrant;
    let child = qChildren[cSlot];
    if (child !== -1) return child;

    const x0 = qX0[parent];
    const y0 = qY0[parent];
    const x1 = qX1[parent];
    const y1 = qY1[parent];
    const xm = (x0 + x1) * 0.5;
    const ym = (y0 + y1) * 0.5;

    const cx0 = (quadrant & 1) ? xm : x0;
    const cx1 = (quadrant & 1) ? x1 : xm;
    const cy0 = (quadrant & 2) ? ym : y0;
    const cy1 = (quadrant & 2) ? y1 : ym;

    child = allocQuad(cx0, cy0, cx1, cy1);
    qChildren[cSlot] = child;
    return child;
  }

  function insertBody(bodyIdx: number, bx: number, by: number): void {
    let quad = 0;
    let depth = 0;
    const maxDepth = 20;

    while (depth < maxDepth) {
      const existing = qBody[quad];
      if (existing === -1) {
        qBody[quad] = bodyIdx;
        qMass[quad] = 1;
        qComX[quad] = bx;
        qComY[quad] = by;
        return;
      }

      if (existing >= 0) {
        // Leaf already occupied — subdivide unless bodies are coincident at max depth
        const ex = positions[existing * 2];
        const ey = positions[existing * 2 + 1];
        if (Math.abs(ex - bx) < 1e-4 && Math.abs(ey - by) < 1e-4) {
          // Coincident bodies: accumulate mass in this leaf directly
          const newMass = qMass[quad] + 1;
          qComX[quad] = (qComX[quad] * qMass[quad] + bx) / newMass;
          qComY[quad] = (qComY[quad] * qMass[quad] + by) / newMass;
          qMass[quad] = newMass;
          return;
        }

        // Convert leaf to internal node and re-insert existing body
        qBody[quad] = -2;
        const oldMass = qMass[quad];
        const oldX = qComX[quad];
        const oldY = qComY[quad];

        const xm = (qX0[quad] + qX1[quad]) * 0.5;
        const ym = (qY0[quad] + qY1[quad]) * 0.5;
        const oldQuadrant = (oldX >= xm ? 1 : 0) | (oldY >= ym ? 2 : 0);
        const oldChild = getOrCreateChild(quad, oldQuadrant);
        qBody[oldChild] = existing;
        qMass[oldChild] = oldMass;
        qComX[oldChild] = oldX;
        qComY[oldChild] = oldY;
      }

      // Internal node: update center of mass incrementally and descend
      const prevMass = qMass[quad];
      const nextMass = prevMass + 1;
      qComX[quad] = (qComX[quad] * prevMass + bx) / nextMass;
      qComY[quad] = (qComY[quad] * prevMass + by) / nextMass;
      qMass[quad] = nextMass;

      const xm = (qX0[quad] + qX1[quad]) * 0.5;
      const ym = (qY0[quad] + qY1[quad]) * 0.5;
      const nextQuadrant = (bx >= xm ? 1 : 0) | (by >= ym ? 2 : 0);
      quad = getOrCreateChild(quad, nextQuadrant);
      depth++;
    }

    // Max depth fallback: aggregate mass in current leaf and ensure leaf marker is set
    if (qBody[quad] === -1) {
      qBody[quad] = bodyIdx;
    }
    const prevMass = qMass[quad];
    const nextMass = prevMass + 1;
    qComX[quad] = (qComX[quad] * prevMass + bx) / nextMass;
    qComY[quad] = (qComY[quad] * prevMass + by) / nextMass;
    qMass[quad] = nextMass;
  }

  function buildQuadtree(): void {
    treeSize = 0;
    if (n === 0) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }

    const span = Math.max(maxX - minX, maxY - minY, 1) + 2;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const half = span * 0.5;
    allocQuad(cx - half, cy - half, cx + half, cy + half);

    for (let i = 0; i < n; i++) {
      insertBody(i, positions[i * 2], positions[i * 2 + 1]);
    }
  }

  function tick(): boolean {
    if (n === 0) return false;
    if (alpha < alphaMin || tickCount >= cooldownTicks) {
      return false;
    }

    // 1. Barnes-Hut many-body repulsion
    buildQuadtree();

    const thetaSq = chargeTheta * chargeTheta;
    const maxDistSq = chargeDistanceMax * chargeDistanceMax;
    const strengthAlpha = chargeStrength * alpha;
    const softening = 16;

    for (let i = 0; i < n; i++) {
      if (pinned[i]) continue;

      const ix = positions[i * 2];
      const iy = positions[i * 2 + 1];
      let fx = 0;
      let fy = 0;

      let sp = 0;
      stack[sp++] = 0;

      while (sp > 0) {
        const quad = stack[--sp];
        const mass = qMass[quad];
        if (mass <= 0) continue;

        const body = qBody[quad];
        if (body === i && mass <= 1) continue;

        let dx = qComX[quad] - ix;
        let dy = qComY[quad] - iy;
        let distSq = dx * dx + dy * dy;

        if (distSq < 1e-4) {
          // Deterministic tiny separation for coincident nodes
          const angle = ((i * 2654435761) >>> 0) * 1e-7;
          dx = Math.cos(angle) * 0.1;
          dy = Math.sin(angle) * 0.1;
          distSq = 0.01;
        }

        const size = qX1[quad] - qX0[quad];
        if (body !== -2 || (size * size) < thetaSq * distSq) {
          if (distSq < maxDistSq) {
            const factor = (strengthAlpha * mass) / (distSq + softening);
            fx += dx * factor;
            fy += dy * factor;
          }
        } else {
          if (sp + 4 > stackCapacity) {
            stackCapacity *= 2;
            const nextStack = new Int32Array(stackCapacity);
            nextStack.set(stack);
            stack = nextStack;
          }
          const cOff = quad * 4;
          const c0 = qChildren[cOff];
          const c1 = qChildren[cOff + 1];
          const c2 = qChildren[cOff + 2];
          const c3 = qChildren[cOff + 3];
          if (c0 !== -1) stack[sp++] = c0;
          if (c1 !== -1) stack[sp++] = c1;
          if (c2 !== -1) stack[sp++] = c2;
          if (c3 !== -1) stack[sp++] = c3;
        }
      }

      velocities[i * 2] += fx;
      velocities[i * 2 + 1] += fy;
    }

    // 2. Degree-biased spring link forces
    for (let i = 0; i < linkCount; i++) {
      const s = sources[i];
      const t = targets[i];
      if (s === t || s >= n || t >= n) continue;

      const sOff = s * 2;
      const tOff = t * 2;
      let dx = positions[tOff] + velocities[tOff] - positions[sOff] - velocities[sOff];
      let dy = positions[tOff + 1] + velocities[tOff + 1] - positions[sOff + 1] - velocities[sOff + 1];
      let dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 1e-4) {
        dx = 0.1;
        dy = 0.1;
        dist = 0.1414;
      }

      const degS = degrees[s];
      const degT = degrees[t];
      const strength = 1 / Math.min(degS, degT);
      const bias = degS / (degS + degT);
      const force = ((dist - linkDistance) / dist) * alpha * strength;
      const fx = dx * force;
      const fy = dy * force;

      if (!pinned[t]) {
        velocities[tOff] -= fx * bias;
        velocities[tOff + 1] -= fy * bias;
      }
      if (!pinned[s]) {
        velocities[sOff] += fx * (1 - bias);
        velocities[sOff + 1] += fy * (1 - bias);
      }
    }

    // 3. Weak centering gravity + velocity damping & clamped integration
    const damp = 1 - velocityDecay;
    const gravAlpha = gravity * alpha;
    const maxSpeed = 60;
    const maxSpeedSq = maxSpeed * maxSpeed;

    for (let i = 0; i < n; i++) {
      if (pinned[i]) {
        velocities[i * 2] = 0;
        velocities[i * 2 + 1] = 0;
        continue;
      }

      const off = i * 2;
      let vx = (velocities[off] - positions[off] * gravAlpha) * damp;
      let vy = (velocities[off + 1] - positions[off + 1] * gravAlpha) * damp;

      const speedSq = vx * vx + vy * vy;
      if (speedSq > maxSpeedSq) {
        const scale = maxSpeed / Math.sqrt(speedSq);
        vx *= scale;
        vy *= scale;
      }

      velocities[off] = vx;
      velocities[off + 1] = vy;
      positions[off] += vx;
      positions[off + 1] += vy;
    }

    tickCount++;
    alpha += (0 - alpha) * alphaDecay;
    return alpha >= alphaMin && tickCount < cooldownTicks;
  }

  return {
    nodeCount: n,
    positions,
    velocities,
    getAlpha(): number {
      return alpha;
    },
    isFinished(): boolean {
      return n === 0 || alpha < alphaMin || tickCount >= cooldownTicks;
    },
    updateParams(params: Partial<BarnesHut2DParams>): void {
      if (params.chargeStrength !== undefined) chargeStrength = params.chargeStrength;
      if (params.chargeDistanceMax !== undefined) chargeDistanceMax = params.chargeDistanceMax;
      if (params.chargeTheta !== undefined) chargeTheta = params.chargeTheta;
      if (params.linkDistance !== undefined) linkDistance = params.linkDistance;
      if (params.alphaDecay !== undefined) alphaDecay = params.alphaDecay;
      if (params.velocityDecay !== undefined) velocityDecay = params.velocityDecay;
      if (params.alphaMin !== undefined) alphaMin = params.alphaMin;
      if (params.gravity !== undefined) gravity = params.gravity;
      if (params.cooldownTicks !== undefined) cooldownTicks = params.cooldownTicks;
    },
    pinNode(index: number, x: number, y: number): void {
      if (index < 0 || index >= n) return;
      pinned[index] = 1;
      positions[index * 2] = x;
      positions[index * 2 + 1] = y;
      velocities[index * 2] = 0;
      velocities[index * 2 + 1] = 0;
    },
    unpinNode(index: number): void {
      if (index < 0 || index >= n) return;
      pinned[index] = 0;
    },
    reheat(nextAlpha: number = 0.6): void {
      alpha = Math.max(alpha, nextAlpha);
      tickCount = 0;
    },
    tick,
    warmup(ticks: number): void {
      const steps = Math.max(0, ticks | 0);
      for (let i = 0; i < steps; i++) {
        if (!tick()) break;
      }
    },
  };
}
