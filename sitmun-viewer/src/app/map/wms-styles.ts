import type { Meld } from '../types/meld.types';

declare function require(module: string): any;

// meld is a CommonJS module, so we use require with proper typing
const meld = require('meld') as Meld;

/**
 * WMS `STYLES` with one entry per name in `LAYERS`, in order. With no style each entry is empty
 * (`STYLES=,,` for three names), the WMS 1.3.0 7.3.3.4 form for default styles.
 */
export function wmsStyles(layers: string | string[], style = ''): string {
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
  style = ''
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
