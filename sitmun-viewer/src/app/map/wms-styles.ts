import type { Meld } from '../types/meld.types';

declare function require(module: string): any;

// meld is a CommonJS module, so we use require with proper typing
const meld = require('meld') as Meld;

/** WMS `STYLES` with the profile layer's default style once per name in `LAYERS`, in order. */
export function wmsStyles(layers: string | string[], style: string): string {
  const names = Array.isArray(layers) ? layers : layers.split(',');
  return names.map(() => style).join(',');
}

interface ParamsWrap {
  setParams: (params: Record<string, unknown>) => unknown;
}

/**
 * api-sitna `setLayerNames` rewrites `LAYERS` (and may fold names into a group) without touching
 * `STYLES`. Rewrite `STYLES` on every `LAYERS` change so the counts stay equal.
 */
export function keepWmsStylesInStep(
  layer: { wrap?: ParamsWrap } | null | undefined,
  style: string
): void {
  if (!layer?.wrap || typeof layer.wrap.setParams !== 'function') {
    return;
  }
  meld.before(layer.wrap, 'setParams', (params: unknown) => {
    const next = params as Record<string, unknown> | undefined;
    const layers = next?.['LAYERS'];
    if (typeof layers === 'string' || Array.isArray(layers)) {
      next!['STYLES'] = wmsStyles(layers as string | string[], style);
    }
  });
}
