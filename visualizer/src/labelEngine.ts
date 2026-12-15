import type { VisualizerLink, VisualizerNode, VisualizerNodeData } from './types';

export const DEFAULT_MAX_LABEL_LENGTH = 24;
export const REFERENCE_FONT_SIZE = 10;

const DISPLAY_LABEL_KEYS = ['name', 'title', 'label'] as const;

function toNonEmptyLabelString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  return null;
}

/**
 * Resolve a human-readable display string for a node using the priority order:
 * `properties.name` -> `properties.title` -> `properties.label` -> `id`.
 */
export function resolveRawNodeDisplayLabel(
  id: string,
  data?: VisualizerNodeData,
): string {
  const properties = data?.properties;
  if (properties && typeof properties === 'object') {
    for (const key of DISPLAY_LABEL_KEYS) {
      const candidate = toNonEmptyLabelString(properties[key]);
      if (candidate !== null) {
        return candidate;
      }
    }
  }
  return id;
}

/**
 * Unicode-safe truncation with an ellipsis (`…`).
 */
export function truncateLabel(
  text: string,
  maxLength: number = DEFAULT_MAX_LABEL_LENGTH,
): string {
  if (maxLength <= 0) return '';
  if (text.length <= maxLength) return text;

  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  if (maxLength === 1) return '…';

  return `${chars.slice(0, maxLength - 1).join('').trimEnd()}…`;
}

export interface FormattedLabel {
  full: string;
  truncated: string;
}

export function formatNodeLabel(
  node: VisualizerNode,
  formatter?: (node: VisualizerNode) => string,
  maxLength: number = DEFAULT_MAX_LABEL_LENGTH,
): FormattedLabel {
  const raw = formatter
    ? toNonEmptyLabelString(formatter(node)) ?? node.displayLabel ?? node.id
    : node.displayLabel || resolveRawNodeDisplayLabel(node.id, node.data);

  return {
    full: raw,
    truncated: truncateLabel(raw, maxLength),
  };
}

export function formatEdgeLabel(
  link: VisualizerLink,
  formatter?: (link: VisualizerLink) => string,
  maxLength: number = DEFAULT_MAX_LABEL_LENGTH,
): FormattedLabel {
  const raw = formatter
    ? toNonEmptyLabelString(formatter(link)) ?? link.type
    : link.type || '';

  return {
    full: raw,
    truncated: truncateLabel(raw, maxLength),
  };
}

/**
 * Fast spatial-hash bounding-box grid for O(1)-amortized screen-space label
 * collision avoidance. Reused across frames via `reset()` with minimal GC churn.
 */
export class LabelCollisionGrid {
  private readonly cellSize: number;
  private readonly rects: number[] = [];
  private readonly cells = new Map<number, number[]>();
  private placedCount = 0;

  constructor(cellSize: number = 64) {
    this.cellSize = Math.max(8, cellSize);
  }

  public reset(): void {
    this.rects.length = 0;
    this.cells.clear();
    this.placedCount = 0;
  }

  public get count(): number {
    return this.placedCount;
  }

  /**
   * Attempt to reserve an axis-aligned screen rectangle.
   * Returns `true` and records the rect if it does not collide with any
   * previously placed rectangle; otherwise returns `false`.
   */
  public tryPlace(
    x: number,
    y: number,
    width: number,
    height: number,
    padding: number = 4,
  ): boolean {
    if (width <= 0 || height <= 0) return false;

    const x1 = x - padding;
    const y1 = y - padding;
    const x2 = x + width + padding;
    const y2 = y + height + padding;

    const minCx = Math.floor(x1 / this.cellSize);
    const maxCx = Math.floor(x2 / this.cellSize);
    const minCy = Math.floor(y1 / this.cellSize);
    const maxCy = Math.floor(y2 / this.cellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const offset = bucket[i] * 4;
          const ox1 = this.rects[offset];
          const oy1 = this.rects[offset + 1];
          const ox2 = this.rects[offset + 2];
          const oy2 = this.rects[offset + 3];
          if (x1 < ox2 && x2 > ox1 && y1 < oy2 && y2 > oy1) {
            return false;
          }
        }
      }
    }

    const rectIndex = this.placedCount++;
    this.rects.push(x1, y1, x2, y2);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = this.cellKey(cx, cy);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(rectIndex);
      }
    }

    return true;
  }

  private cellKey(cx: number, cy: number): number {
    // Pack signed cell coordinates into a safe integer key without string allocation
    return (cx + 131072) * 262144 + (cy + 131072);
  }
}

export interface CanvasTextMeasureContext {
  font: string;
  measureText(text: string): { width: number };
}

/**
 * Caches text widths measured at a fixed reference font size (`10px`) and scales
 * linearly for arbitrary render sizes, avoiding expensive per-frame `measureText()`.
 */
export class TextWidthCache {
  private readonly cache = new Map<string, number>();
  private readonly maxEntries: number;

  constructor(maxEntries: number = 10_000) {
    this.maxEntries = maxEntries;
  }

  public get size(): number {
    return this.cache.size;
  }

  public clear(): void {
    this.cache.clear();
  }

  public getWidth(
    text: string,
    fontSize: number,
    fontStyleKey: string,
    measureAtReferenceSize: (value: string) => number,
  ): number {
    if (!text) return 0;
    const cacheKey = `${fontStyleKey}\u0000${text}`;
    let refWidth = this.cache.get(cacheKey);
    if (refWidth === undefined) {
      if (this.cache.size >= this.maxEntries) {
        this.cache.clear();
      }
      refWidth = measureAtReferenceSize(text);
      this.cache.set(cacheKey, refWidth);
    }
    return refWidth * (fontSize / REFERENCE_FONT_SIZE);
  }

  public measureCanvasText(
    ctx: CanvasTextMeasureContext,
    text: string,
    fontSize: number,
    fontWeight: string,
    fontFamily: string,
  ): number {
    const styleKey = `${fontWeight}:${fontFamily}`;
    return this.getWidth(text, fontSize, styleKey, (value) => {
      const prevFont = ctx.font;
      ctx.font = `${fontWeight} ${REFERENCE_FONT_SIZE}px ${fontFamily}`;
      const width = ctx.measureText(value).width;
      ctx.font = prevFont;
      return width;
    });
  }
}
