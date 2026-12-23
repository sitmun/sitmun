import { Injectable } from '@angular/core';

import type { AppCfg } from '@api/model/app-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';

declare function require(module: string): unknown;
const meld = require('meld') as Meld;

/** Selects the listed scale closest to the map's, and drops the scales that round to 1:0. */
export function selectMapScale(html: string, scale: number): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const distance = (option: HTMLOptionElement) => Math.abs(Math.log(Number(option.value) / scale));
  const options = Array.from(template.content.querySelectorAll('option')).filter((option) => {
    const listed = Math.round(Number(option.value)) > 0;
    if (!listed) {
      option.remove();
    }
    return listed;
  });
  if (scale > 0 && options.length) {
    options
      .reduce((best, option) => (distance(option) < distance(best) ? option : best))
      .setAttribute('selected', 'true');
  }
  return template.innerHTML;
}

/**
 * Handler for the native SITNA scale selector control.
 *
 * Control Type: sitna.scaleSelector
 * Patches: ScaleSelector.getRenderedHtml (SITNA's template looks for the map's scale in each
 * listed scale, not in the control's data, so it selects none and the first one shows)
 * Configuration: Simple div + optional parameters
 */
@Injectable({
  providedIn: 'root'
})
export class ScaleSelectorControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = 'sitna.scaleSelector';
  readonly sitnaConfigKey = 'scaleSelector';
  readonly requiredPatches = undefined;

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  override async loadPatches(_context: AppCfg): Promise<void> {
    const proto = this.sitnaApi.getTC()?.control?.ScaleSelector?.prototype;
    if (!proto?.getRenderedHtml || proto.__sitmunMapScale) {
      return;
    }
    const advice = meld.around(proto, 'getRenderedHtml', (jp: MeldJoinPoint) => {
      const [templateId, data, callback] = jp.args as [
        string,
        { scale?: number; scales?: number[] } | undefined,
        ((html: string) => void) | undefined
      ];
      if (!data?.scales) {
        return jp.proceed();
      }
      const select = (html: string) => selectMapScale(html, data.scale ?? 0);
      return Promise.resolve(
        jp.proceedApply([templateId, data, callback && ((html: string) => callback(select(html)))])
      ).then((html: unknown) => (typeof html === 'string' ? select(html) : html));
    });
    proto.__sitmunMapScale = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunMapScale;
    });
  }
}
