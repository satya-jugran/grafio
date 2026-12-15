import {
  createBarnesHut2DEngine,
  type BarnesHut2DEngine,
  type BarnesHut2DParams,
} from './barnesHut2D';

export interface ForceLayoutUpdate {
  positions: Float32Array;
  alpha: number;
  done: boolean;
}

export interface ForceLayoutCallbacks {
  onPositions: (update: ForceLayoutUpdate) => void;
}

interface PendingInitConfig {
  epoch: number;
  nodeCount: number;
  sources: Uint32Array;
  targets: Uint32Array;
  params: BarnesHut2DParams;
  warmupTicks: number;
}

/**
 * Generate a self-contained ES2020 Worker script string with zero external
 * module imports so it works identically across CJS, ESM, Webpack, Vite, and
 * Next.js bundles via an inline Blob URL.
 */
export function buildForceLayoutWorkerSource(): string {
  return `"use strict";
const createEngine = ${createBarnesHut2DEngine.toString()};
let engine = null;
let timerId = null;
let currentEpoch = 0;

function stopLoop() {
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}

function sendPositions(done) {
  if (!engine) return;
  const copy = new Float32Array(engine.positions);
  self.postMessage(
    { type: 'positions', epoch: currentEpoch, positions: copy, alpha: engine.getAlpha(), done: !!done },
    [copy.buffer]
  );
}

function scheduleBatch() {
  if (timerId !== null || !engine) return;
  timerId = setTimeout(function () {
    timerId = null;
    if (!engine) return;
    const ticksPerBatch = engine.nodeCount > 5000 ? 1 : engine.nodeCount > 1500 ? 2 : 3;
    let running = true;
    for (let i = 0; i < ticksPerBatch; i++) {
      running = engine.tick();
      if (!running) break;
    }
    sendPositions(!running);
    if (running) {
      scheduleBatch();
    }
  }, 16);
}

self.onmessage = function (ev) {
  const msg = ev.data;
  if (!msg || !msg.type) return;
  if (msg.type === 'init') {
    stopLoop();
    currentEpoch = msg.epoch || 0;
    engine = createEngine(msg.nodeCount, msg.sources, msg.targets, msg.params);
    if (msg.warmupTicks > 0) {
      engine.warmup(msg.warmupTicks);
    }
    const done = engine.isFinished();
    sendPositions(done);
    if (!done) {
      scheduleBatch();
    }
  } else if (msg.type === 'updateParams') {
    if (!engine) return;
    engine.updateParams(msg.params);
    if (msg.reheat) {
      engine.reheat(0.6);
      scheduleBatch();
    }
  } else if (msg.type === 'pin') {
    if (!engine) return;
    engine.pinNode(msg.index, msg.x, msg.y);
    engine.reheat(0.35);
    scheduleBatch();
  } else if (msg.type === 'unpin') {
    if (!engine) return;
    engine.unpinNode(msg.index);
  } else if (msg.type === 'reheat') {
    if (!engine) return;
    engine.reheat(msg.alpha !== undefined ? msg.alpha : 0.6);
    scheduleBatch();
  } else if (msg.type === 'stop') {
    stopLoop();
  }
};
`;
}

/**
 * Manages the 2D Barnes-Hut force layout in a background Blob Web Worker using
 * Transferable `Float32Array` buffers and monotonic generation epochs (so stale
 * frames from prior graphs are always dropped), with an automatic chunked
 * main-thread fallback if Workers fail at startup or mid-session.
 */
export class ForceLayoutController {
  private readonly callbacks: ForceLayoutCallbacks;
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private fallbackEngine: BarnesHut2DEngine | null = null;
  private fallbackTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastInit: PendingInitConfig | null = null;
  private lastPositions: Float32Array | null = null;
  private currentEpoch = 0;
  private terminated = false;

  constructor(callbacks: ForceLayoutCallbacks, preferWorker: boolean = true) {
    this.callbacks = callbacks;
    if (preferWorker) {
      this.tryStartWorker();
    }
  }

  public get isUsingWorker(): boolean {
    return this.worker !== null;
  }

  public get epoch(): number {
    return this.currentEpoch;
  }

  public init(
    nodeCount: number,
    sources: Uint32Array,
    targets: Uint32Array,
    params: BarnesHut2DParams,
    warmupTicks: number,
  ): void {
    if (this.terminated) return;

    const epoch = ++this.currentEpoch;
    this.lastPositions = null;
    this.lastInit = {
      epoch,
      nodeCount,
      sources: new Uint32Array(sources),
      targets: new Uint32Array(targets),
      params: { ...params },
      warmupTicks,
    };

    if (this.worker) {
      const srcTransfer = new Uint32Array(sources);
      const tgtTransfer = new Uint32Array(targets);
      try {
        this.worker.postMessage(
          {
            type: 'init',
            epoch,
            nodeCount,
            sources: srcTransfer,
            targets: tgtTransfer,
            params,
            warmupTicks,
          },
          [srcTransfer.buffer, tgtTransfer.buffer],
        );
        return;
      } catch {
        this.teardownWorker();
      }
    }

    this.startFallbackFromConfig(this.lastInit, null);
  }

  public updateParams(params: Partial<BarnesHut2DParams>, reheat: boolean = true): void {
    if (this.terminated) return;
    if (this.lastInit) {
      this.lastInit.params = { ...this.lastInit.params, ...params };
    }

    if (this.worker) {
      this.worker.postMessage({ type: 'updateParams', params, reheat });
      return;
    }

    if (this.fallbackEngine) {
      this.fallbackEngine.updateParams(params);
      if (reheat) {
        this.fallbackEngine.reheat(0.6);
        this.scheduleFallbackBatch(this.currentEpoch);
      }
    }
  }

  public pinNode(index: number, x: number, y: number): void {
    if (this.terminated) return;
    if (this.lastPositions && index >= 0 && index * 2 + 1 < this.lastPositions.length) {
      this.lastPositions[index * 2] = x;
      this.lastPositions[index * 2 + 1] = y;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'pin', index, x, y });
      return;
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.pinNode(index, x, y);
      this.fallbackEngine.reheat(0.35);
      this.scheduleFallbackBatch(this.currentEpoch);
    }
  }

  public unpinNode(index: number): void {
    if (this.terminated) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'unpin', index });
      return;
    }
    this.fallbackEngine?.unpinNode(index);
  }

  public reheat(alpha: number = 0.6): void {
    if (this.terminated) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'reheat', alpha });
      return;
    }
    if (this.fallbackEngine) {
      this.fallbackEngine.reheat(alpha);
      this.scheduleFallbackBatch(this.currentEpoch);
    }
  }

  public stop(): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'stop' });
    }
    this.stopFallbackTimer();
  }

  public terminate(): void {
    this.terminated = true;
    this.currentEpoch++;
    this.teardownWorker();
    this.stopFallbackTimer();
    this.fallbackEngine = null;
    this.lastInit = null;
    this.lastPositions = null;
  }

  private tryStartWorker(): void {
    if (
      typeof Worker === 'undefined'
      || typeof Blob === 'undefined'
      || typeof URL === 'undefined'
      || typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }

    let url: string | null = null;
    try {
      const source = buildForceLayoutWorkerSource();
      const blob = new Blob([source], { type: 'application/javascript' });
      url = URL.createObjectURL(blob);
      const worker = new Worker(url);

      worker.onmessage = (ev: MessageEvent) => {
        if (this.terminated) return;
        const msg = ev.data as {
          type?: string;
          epoch?: number;
          positions?: Float32Array;
          alpha?: number;
          done?: boolean;
        };
        if (
          msg?.type === 'positions'
          && msg.epoch === this.currentEpoch
          && msg.positions instanceof Float32Array
        ) {
          this.lastPositions = msg.positions;
          this.callbacks.onPositions({
            positions: msg.positions,
            alpha: typeof msg.alpha === 'number' ? msg.alpha : 0,
            done: Boolean(msg.done),
          });
        }
      };

      worker.onerror = () => {
        if (this.terminated) return;
        // Fall back seamlessly to main-thread simulation even if the worker
        // crashes mid-session after already delivering frames.
        this.teardownWorker();
        if (this.lastInit && this.lastInit.epoch === this.currentEpoch) {
          this.startFallbackFromConfig(this.lastInit, this.lastPositions);
        }
      };

      this.blobUrl = url;
      this.worker = worker;
    } catch {
      if (url && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
      this.worker = null;
      this.blobUrl = null;
    }
  }

  private teardownWorker(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate errors
      }
      this.worker = null;
    }
    if (this.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
  }

  private stopFallbackTimer(): void {
    if (this.fallbackTimerId !== null) {
      clearTimeout(this.fallbackTimerId);
      this.fallbackTimerId = null;
    }
  }

  private startFallbackFromConfig(
    cfg: PendingInitConfig,
    seedPositions: Float32Array | null,
  ): void {
    this.stopFallbackTimer();
    this.fallbackEngine = createBarnesHut2DEngine(
      cfg.nodeCount,
      cfg.sources,
      cfg.targets,
      cfg.params,
    );

    const hasSeed = seedPositions !== null && seedPositions.length === cfg.nodeCount * 2;
    if (hasSeed && seedPositions) {
      this.fallbackEngine.positions.set(seedPositions);
      // Resume smoothly from the last worker snapshot with moderate alpha
      this.fallbackEngine.reheat(0.3);
    } else if (cfg.warmupTicks > 0) {
      const mainWarmup = cfg.nodeCount > 2000 ? Math.min(cfg.warmupTicks, 20) : cfg.warmupTicks;
      this.fallbackEngine.warmup(mainWarmup);
    }

    const done = this.fallbackEngine.isFinished();
    const snapshot = new Float32Array(this.fallbackEngine.positions);
    this.lastPositions = snapshot;
    this.callbacks.onPositions({
      positions: snapshot,
      alpha: this.fallbackEngine.getAlpha(),
      done,
    });
    if (!done) {
      this.scheduleFallbackBatch(cfg.epoch);
    }
  }

  private scheduleFallbackBatch(epoch: number): void {
    if (this.terminated || this.fallbackTimerId !== null || !this.fallbackEngine) return;
    if (epoch !== this.currentEpoch) return;

    this.fallbackTimerId = setTimeout(() => {
      this.fallbackTimerId = null;
      if (this.terminated || !this.fallbackEngine || epoch !== this.currentEpoch) return;
      const ticksPerBatch = this.fallbackEngine.nodeCount > 3000 ? 1 : 2;
      let running = true;
      for (let i = 0; i < ticksPerBatch; i++) {
        running = this.fallbackEngine.tick();
        if (!running) break;
      }
      const snapshot = new Float32Array(this.fallbackEngine.positions);
      this.lastPositions = snapshot;
      this.callbacks.onPositions({
        positions: snapshot,
        alpha: this.fallbackEngine.getAlpha(),
        done: !running,
      });
      if (running) {
        this.scheduleFallbackBatch(epoch);
      }
    }, 16);
  }
}
