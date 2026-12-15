import type {
  ResolvedThemeMode,
  VisualizerThemeMode,
  VisualizerThemeTokens,
} from './types';

export const NODE_COLOR_PALETTE: readonly string[] = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#84cc16', // lime
  '#f97316', // orange
  '#14b8a6', // teal
  '#6366f1', // indigo
  '#f43f5e', // rose
];

export const LIGHT_THEME_TOKENS: VisualizerThemeTokens = {
  mode: 'light',
  background: '#f8fafc',
  linkColor: 'rgba(100, 116, 139, 0.42)',
  linkHighlightColor: '#2563eb',
  linkDimColor: 'rgba(148, 163, 184, 0.14)',
  arrowColor: 'rgba(71, 85, 105, 0.72)',
  nodeStrokeColor: '#ffffff',
  labelTextColor: '#0f172a',
  labelSecondaryColor: '#475569',
  labelBgColor: 'rgba(255, 255, 255, 0.88)',
  labelBorderColor: 'rgba(148, 163, 184, 0.45)',
  labelHaloColor: 'rgba(248, 250, 252, 0.92)',
  edgeLabelTextColor: '#334155',
  edgeLabelBgColor: 'rgba(255, 255, 255, 0.88)',
  edgeLabelBorderColor: 'rgba(148, 163, 184, 0.4)',
  tooltipBgColor: '#0f172a',
  tooltipTextColor: '#f8fafc',
  tooltipBorderColor: '#334155',
  tooltipCodeBgColor: '#1e293b',
};

export const DARK_THEME_TOKENS: VisualizerThemeTokens = {
  mode: 'dark',
  background: '#0f172a',
  linkColor: 'rgba(148, 163, 184, 0.35)',
  linkHighlightColor: '#60a5fa',
  linkDimColor: 'rgba(148, 163, 184, 0.1)',
  arrowColor: 'rgba(203, 213, 225, 0.65)',
  nodeStrokeColor: '#0f172a',
  labelTextColor: '#f1f5f9',
  labelSecondaryColor: '#94a3b8',
  labelBgColor: 'rgba(15, 23, 42, 0.86)',
  labelBorderColor: 'rgba(71, 85, 105, 0.6)',
  labelHaloColor: 'rgba(15, 23, 42, 0.92)',
  edgeLabelTextColor: '#cbd5e1',
  edgeLabelBgColor: 'rgba(15, 23, 42, 0.86)',
  edgeLabelBorderColor: 'rgba(71, 85, 105, 0.5)',
  tooltipBgColor: '#1e293b',
  tooltipTextColor: '#f8fafc',
  tooltipBorderColor: '#475569',
  tooltipCodeBgColor: '#0f172a',
};

function parseHexColor(hex: string): [number, number, number] | null {
  const normalized = hex.trim().replace(/^#/, '');
  if (normalized.length === 3) {
    const r = parseInt(normalized[0] + normalized[0], 16);
    const g = parseInt(normalized[1] + normalized[1], 16);
    const b = parseInt(normalized[2] + normalized[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (normalized.length === 6) {
    const r = parseInt(normalized.slice(0, 2), 16);
    const g = parseInt(normalized.slice(2, 4), 16);
    const b = parseInt(normalized.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

/**
 * Compute W3C relative luminance (0 = black, 1 = white) for an RGB tuple.
 */
export function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * Pick an accessible dark or light foreground text color for a hex background.
 */
export function getContrastTextColor(hexColor: string): '#0f172a' | '#ffffff' {
  const rgb = parseHexColor(hexColor);
  if (!rgb) return '#ffffff';
  return relativeLuminance(rgb[0], rgb[1], rgb[2]) > 0.42 ? '#0f172a' : '#ffffff';
}

export function hexToRgba(hexColor: string, alpha: number): string {
  const rgb = parseHexColor(hexColor);
  if (!rgb) return hexColor;
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamped})`;
}

export function getThemeTokens(mode: ResolvedThemeMode): VisualizerThemeTokens {
  return mode === 'dark' ? DARK_THEME_TOKENS : LIGHT_THEME_TOKENS;
}

function parseCssRgb(color: string): [number, number, number, number] | null {
  const match = color.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i,
  );
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = match[4] !== undefined ? Number(match[4]) : 1;
  return [r, g, b, a];
}

export interface ThemeContainerLike {
  parentElement: ThemeContainerLike | null;
}

interface BrowserGlobalsLike {
  document?: {
    documentElement?: {
      getAttribute(name: string): string | null;
      classList?: { contains(name: string): boolean };
    } | null;
  };
  window?: {
    getComputedStyle?: (el: ThemeContainerLike) => { backgroundColor: string };
    matchMedia?: (query: string) => { matches: boolean };
  };
  getComputedStyle?: (el: ThemeContainerLike) => { backgroundColor: string };
  matchMedia?: (query: string) => { matches: boolean };
}

/**
 * Resolve `'light' | 'dark' | 'auto'` to a concrete theme mode by inspecting
 * document theme attributes (`data-theme`, `.dark`), container background
 * luminance, and `prefers-color-scheme`.
 */
export function resolveThemeMode(
  mode: VisualizerThemeMode,
  container?: ThemeContainerLike | null,
): ResolvedThemeMode {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }

  const globals = globalThis as unknown as BrowserGlobalsLike;
  const docEl = globals.document?.documentElement;
  if (docEl) {
    const dataTheme = docEl.getAttribute('data-theme')?.toLowerCase();
    if (dataTheme === 'dark') return 'dark';
    if (dataTheme === 'light') return 'light';
    if (docEl.classList?.contains('dark')) return 'dark';
  }

  const getComputedStyleFn = globals.window?.getComputedStyle ?? globals.getComputedStyle;
  if (container && typeof getComputedStyleFn === 'function') {
    let el: ThemeContainerLike | null = container;
    while (el) {
      const bg = getComputedStyleFn(el).backgroundColor;
      const rgba = parseCssRgb(bg);
      if (rgba && rgba[3] > 0.1) {
        return relativeLuminance(rgba[0], rgba[1], rgba[2]) < 0.35 ? 'dark' : 'light';
      }
      el = el.parentElement;
    }
  }

  const matchMediaFn = globals.window?.matchMedia ?? globals.matchMedia;
  if (typeof matchMediaFn === 'function') {
    if (matchMediaFn('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  }

  return 'light';
}
