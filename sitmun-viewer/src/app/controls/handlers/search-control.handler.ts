import { Injectable, inject } from '@angular/core';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';
import { TranslateService } from '@ngx-translate/core';



import { SitnaApiService } from '../../services/sitna-api.service';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';
import { SitnaControlConfig } from '../control-handler.interface';
import { IGN_RESULT_KINDS, createIgnSearchType, type IgnSearchLabels } from './ign-geocoder-search-type';

// Declare require for CommonJS module import
declare function require(module: string): any;

// meld is a CommonJS module, so we use require with proper typing
const meld = require('meld') as Meld;

function withParser(searchType: any): any {
  const { parserPattern, ...rest } = searchType;
  if (!parserPattern) {
    return searchType;
  }
  const regex = new RegExp(parserPattern, 'i');
  return {
    ...rest,
    parser: (pattern: string) => {
      const trimmed = pattern.trim().toUpperCase();
      return regex.test(trimmed) ? [trimmed] : null;
    }
  };
}

/**
 * Handler for the native SITNA search control.
 * Simple control with a small patch to avoid recursive events.
 *
 * Control Type: sitna.search
 * Patches: Apply guard to prevent recursive FEATURESADD triggers
 * Configuration: Simple div + optional parameters
 */
@Injectable({
  providedIn: 'root'
})
export class SearchControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = 'sitna.search';
  readonly sitnaConfigKey = 'search';
  readonly requiredPatches = undefined; // Patches applied programmatically
  private readonly translate = inject(TranslateService);

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  /**
   * Builds the SITNA search options from the defaults and the task's stored options.
   * Each `customSearchTypes[].parserPattern` (a regex string stored in the database) becomes a `parser`,
   * for example `"^[0-9]{7}[A-Z]{2}[0-9]{4}[A-Z][0-9]{4}[A-Z]{2}$"` for a cadastral reference.
   * `ignGeocoder` is a SITMUN option: when true it appends the IGN CartoCiudad type, and it never reaches SITNA.
   */
  override buildConfiguration(task: AppTasks, context: AppCfg): SitnaControlConfig | null {
    const config = super.buildConfiguration(task, context);
    if (!config) {
      return config;
    }
    const { ignGeocoder, customSearchTypes, ...options } = config;
    const types = [
      ...(Array.isArray(customSearchTypes) ? customSearchTypes.map(withParser) : []),
      ...(ignGeocoder === true ? [createIgnSearchType(this.sitnaApi.getTC(), this.ignLabels())] : [])
    ];
    return types.length ? { ...options, customSearchTypes: types } : options;
  }

  private ignLabels(): IgnSearchLabels {
    const kinds = Object.fromEntries(
      Object.values(IGN_RESULT_KINDS).map((kind) => [kind, this.translate.instant(`map.search.ign.kind.${kind}`)])
    ) as IgnSearchLabels['kinds'];
    return { header: this.translate.instant('map.search.ign.header'), kinds };
  }

  /**
   * Apply patches to avoid recursive FEATURESADD events in SITNA Search.
   */
  override async loadPatches(_context: AppCfg): Promise<void> {
    this.withTC((TC) => {
      const MapProto = TC?.Map?.prototype as
        | {
            trigger?: (type: string, options?: any) => void;
            __sitmunFeaturesAddPatched?: boolean;
          }
        | undefined;
      if (!MapProto || typeof MapProto.trigger !== 'function') {
        return;
      }

      if (MapProto.__sitmunFeaturesAddPatched) {
        return;
      }

      const advice = meld.around(
        MapProto,
        'trigger',
        function (this: any, joinPoint: MeldJoinPoint): any {
          const [type, _options] = joinPoint.args as [string, any];
          const featuresAddEvent = TC?.Consts?.event?.FEATURESADD;
          if (type !== featuresAddEvent) {
            return joinPoint.proceedApply(joinPoint.args);
          }

          const map = this as {
            __sitmunFeaturesAddDepth?: number;
          };

          if (map.__sitmunFeaturesAddDepth) {
            setTimeout(() => {
              joinPoint.proceedApply(joinPoint.args);
            }, 0);
            return;
          }

          map.__sitmunFeaturesAddDepth = 1;
          try {
            return joinPoint.proceedApply(joinPoint.args);
          } finally {
            delete map.__sitmunFeaturesAddDepth;
          }
        }
      );

      MapProto.__sitmunFeaturesAddPatched = true;
      this.patchManager.add(() => {
        advice.remove();
        delete MapProto.__sitmunFeaturesAddPatched;
      });
    });
  }
}
