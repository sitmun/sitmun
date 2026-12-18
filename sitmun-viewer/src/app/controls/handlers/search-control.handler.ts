import { Injectable, inject } from '@angular/core';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';
import { TranslateService } from '@ngx-translate/core';

import { featureTypeNames } from '../../services/feature-type-names';
import { SitnaApiService } from '../../services/sitna-api.service';
import { SitnaCapabilitiesInterceptor } from '../../services/sitna-capabilities-interceptor.service';
import { proxiedWfsVersion } from '../../services/virtual-wfs-capabilities';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';
import { BootstrapEligibilityOptions, SitnaControlConfig } from '../control-handler.interface';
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

/** A search type naming a profile layer (`"layer/N"`): the backend resolves a layer reference so. */
type LayerSearchType = { layer: string } & Record<string, unknown>;

const namesLayer = (value: unknown): value is LayerSearchType =>
  typeof value === 'object' && value !== null && typeof (value as { layer?: unknown }).layer === 'string';

/**
 * The search type with its WFS read from the layer, or null when the profile lacks the layer or its
 * WFS service. The empty `featurePrefix` makes SITNA send the stored `prefix:type` name as is, and
 * every key set here replaces what SITNA would take from Navarra's IDENA for a named type.
 */
function withLayer(searchType: LayerSearchType, context: AppCfg): Record<string, unknown> | null {
  const { layer: id, ...settings } = searchType;
  const layer = context.layers?.find((candidate) => candidate.id === id);
  const service = layer && context.services?.find((candidate) => candidate.id === layer.service);
  const featureType = featureTypeNames(layer?.layers);
  if (!layer || !service || service.type?.toUpperCase() !== 'WFS' || featureType.length === 0) {
    return null;
  }
  // A proxied layer is searched through its own route, whose capabilities the viewer builds.
  const version = layer.url ? proxiedWfsVersion(service.parameters?.VERSION) : service.parameters?.VERSION;
  const geometryName = layer.geometryName?.trim();
  return {
    // SITNA's own types ask for JSON; a custom type has no default and would send OUTPUTFORMAT=undefined.
    outputFormat: 'JSON',
    ...settings,
    url: layer.url ?? service.url,
    featurePrefix: '',
    featureType: featureType.length === 1 ? featureType[0] : featureType,
    ...(version ? { version } : {}),
    ...(geometryName ? { geometryName } : {})
  };
}

/** Each search type that names a layer, expanded; a named type whose layer is missing turns off. */
function withLayers(options: Record<string, unknown>, context: AppCfg): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(options).map(([key, value]) => [key, namesLayer(value) ? (withLayer(value, context) ?? false) : value])
  );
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
  private readonly capabilitiesInterceptor = inject(SitnaCapabilitiesInterceptor);

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  /** Run bootstrap only when a search task is requested. */
  needsBootstrap(tasks: AppTasks[], _options: BootstrapEligibilityOptions): boolean {
    return tasks.some((t) => t['ui-control'] === this.controlIdentifier);
  }

  /** Bootstrap: install the capabilities interceptor, which answers for the routes of proxied search layers. */
  async applyBootstrap(context: AppCfg): Promise<void> {
    await this.capabilitiesInterceptor.ensurePatched(context);
  }

  /**
   * Builds the SITNA search options from the defaults and the task's stored options.
   * Each `customSearchTypes[].parserPattern` (a regex string stored in the database) becomes a `parser`,
   * for example `"^[0-9]{7}[A-Z]{2}[0-9]{4}[A-Z][0-9]{4}[A-Z]{2}$"` for a cadastral reference.
   * `ignGeocoder` is a SITMUN option: when true it appends the IGN CartoCiudad type, and it never reaches SITNA.
   * A search type or custom type with `layer: "layer/N"` searches that profile layer's WFS; one whose layer
   * the profile lacks is turned off or, for a custom type, dropped.
   */
  override buildConfiguration(task: AppTasks, context: AppCfg): SitnaControlConfig | null {
    const config = super.buildConfiguration(task, context);
    if (!config) {
      return config;
    }
    const { ignGeocoder, customSearchTypes, ...options } = config;
    const custom = Array.isArray(customSearchTypes)
      ? customSearchTypes.flatMap((type) => (namesLayer(type) ? (withLayer(type, context) ?? []) : [type]))
      : [];
    const types = [
      ...custom.map(withParser),
      ...(ignGeocoder === true ? [createIgnSearchType(this.sitnaApi.getTC(), this.ignLabels())] : [])
    ];
    const named = withLayers(options, context);
    return types.length ? { ...named, customSearchTypes: types } : named;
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
