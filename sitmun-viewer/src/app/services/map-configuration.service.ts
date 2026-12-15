import { Injectable } from '@angular/core';

import type {
  AppBackground,
  AppCfg,
  AppGroup,
  AppLayer,
  AppService
} from '@api/model/app-cfg';
import type {
  SitnaBaseLayer,
  SitnaScene,
  SitnaTerrain,
  SitnaTerrainFallback,
  SitnaThreeDView,
  SitnaViews
} from '@api/model/sitna-cfg';
import { TranslateService } from '@ngx-translate/core';

import { constants } from '@environments/constants';

import { wmsStyles } from '../map/wms-styles';
import {
  sortBackgroundsByOrder,
  toDefaultBaseLayer
} from '../utils/background-order.util';
import { createNoBaseMapLayer } from '../utils/no-base-map.util';
import { resolutionFromScaleDenominator } from '../utils/scale-resolution';
import { AppConfigService } from './app-config.service';
import { ConfigLookupService } from './config-lookup.service';
import {
  featureTypeLayerTitle,
  featureTypeNames,
  wfsFeatureTypeOptions
} from './feature-type-names';
import { wfsLayerGeometryOptions } from './wfs-layer-geometry';

/**
 * Service for converting AppCfg to SITNA map-level configuration.
 * Handles base layers, CRS, extent, views, and layout configuration.
 */
@Injectable({
  providedIn: 'root'
})
export class MapConfigurationService {
  private static readonly DEFAULT_THUMBNAIL_URL =
    'assets/img/dummy_map_thumbnail.jpg';

  constructor(
    private configLookup: ConfigLookupService,
    private appConfigService: AppConfigService,
    private translate: TranslateService
  ) {}

  /**
   * Get coordinate reference system from application config
   */
  toCrs(apiConfig: AppCfg): string | undefined {
    let crs;
    if (apiConfig.application?.srs) {
      crs = apiConfig.application.srs;
    }
    return crs;
  }

  /**
   * Get initial map extent from application config
   */
  toInitialExtent(
    apiConfig: AppCfg
  ): [number, number, number, number] | undefined {
    let initialExtent;
    if (apiConfig.application.initialExtent) {
      initialExtent = apiConfig.application.initialExtent;
    }
    return initialExtent;
  }

  /**
   * Get default zoom level from application config
   */
  toDefaultZoomLevel(apiConfig: AppCfg): number | undefined {
    return apiConfig.application?.defaultZoomLevel;
  }

  /**
   * Convert AppCfg backgrounds to SITNA base layers.
   * Backgrounds are sorted by profile `order` before flattening into `baseLayers`.
   * Pair with {@link toDefaultBaseLayer} for SITNA `defaultBaseLayer`.
   *
   * WARNING
   * Thumbnails coming from backgrounds, but backgrounds may contain more than one layer.
   * This has to be rethought from the admin, once done, the code marked with 'TODO-redo' must be reviewed.
   */
  toBaseLayers(apiConfig: AppCfg): SitnaBaseLayer[] {
    const baseLayers: SitnaBaseLayer[] = [];
    const orderedBackgrounds = sortBackgroundsByOrder(apiConfig.backgrounds);
    if (orderedBackgrounds.length) {
      const backgrounds: string[] = [];
      const groups: AppGroup[] = [];
      const layers: string[] = [];
      let thumbnail = ''; // TODO-redo
      for (const background of orderedBackgrounds) {
        backgrounds.push(background.id);
        // if(typeof background.thumbnail!='undefined' && background.thumbnail) { // TODO-redo
        //   thumbnail = background.thumbnail;
        // }
      }
      for (const background of backgrounds) {
        const group =
          this.configLookup.findGroup(background) ||
          apiConfig.groups.find((elem) => elem.id === background);
        if (group != undefined) {
          groups.push(group);
        }
      }
      for (const group of groups) {
        if (group.layers != undefined) {
          for (const layer of group.layers) {
            layers.push(layer);
          }
        }
      }
      for (const layerElement of layers) {
        const layer =
          this.configLookup.findLayer(layerElement) ||
          apiConfig.layers.find((elem) => elem.id === layerElement);
        if (layer != undefined) {
          const service =
            this.configLookup.findService(layer.service) ||
            apiConfig.services.find((service) => service.id === layer.service);
          for (const background of orderedBackgrounds) {
            thumbnail = '';
            if (
              typeof background.thumbnail != 'undefined' &&
              background.thumbnail &&
              groups.find(
                (x) => x.id == background.id && x.layers?.includes(layerElement)
              )
            ) {
              // TODO-redo
              thumbnail = background.thumbnail;
              break;
            }
          }
          if (service != undefined) {
            const a: SitnaBaseLayer = {
              ...this.baseLayerOptions(layer, service),
              thumbnail:
                thumbnail || MapConfigurationService.DEFAULT_THUMBNAIL_URL
            };
            const protocol = constants.codeValue.serviceType;
            if (service.type === protocol.wfs) {
              const names = featureTypeNames(layer.layers);
              const featureTypes = names.length > 0 ? names : [undefined];
              for (const featureType of featureTypes) {
                const title = featureType
                  ? featureTypeLayerTitle(layer.title, featureType, names.length)
                  : layer.title;
                const entry: SitnaBaseLayer = {
                  ...a,
                  id: title ?? layer.title,
                  title,
                  layerNames: featureType ? [featureType] : a.layerNames
                };
                if (featureType) {
                  Object.assign(entry, wfsFeatureTypeOptions(featureType));
                }
                Object.assign(entry, wfsLayerGeometryOptions(layer));
                const minResolution = resolutionFromScaleDenominator(
                  layer.minScaleDenominator,
                  1
                );
                const maxResolution = resolutionFromScaleDenominator(
                  layer.maxScaleDenominator,
                  1
                );
                if (minResolution != null) {
                  entry.minResolution = minResolution;
                }
                if (maxResolution != null) {
                  entry.maxResolution = maxResolution;
                }
                baseLayers.push(entry);
              }
            } else {
              baseLayers.push(a);
            }
          }
        }
      }
    }
    if (baseLayers.length > 0) {
      baseLayers.push(
        createNoBaseMapLayer(this.translate.instant('map.basemap.none'))
      );
    }
    const fallbackLayer = this.threeDBaseLayer(apiConfig);
    if (fallbackLayer) {
      for (const item of baseLayers) {
        if (MapConfigurationService.isRaster(item.type)) {
          item.fallbackLayer = fallbackLayer;
        }
      }
    }
    const featureService = constants.codeValue.serviceType.wfs;
    const overviewId = baseLayers.find((item) => item.type !== featureService)?.id;
    if (overviewId) {
      for (const item of baseLayers) {
        if (item.type === featureService && item.id !== overviewId) {
          item.overviewMapLayer = overviewId;
        }
      }
    }
    return baseLayers;
  }

  /** SITNA options of a layer drawn as a base layer: the WMS styles, or the WMTS encoding and style. */
  private baseLayerOptions(layer: AppLayer, service: AppService): SitnaBaseLayer {
    const options: SitnaBaseLayer = {
      id: layer.title,
      title: layer.title,
      url: service.url,
      type: service.type,
      layerNames: layer.layers,
      matrixSet: service.parameters.matrixSet,
      format: service.parameters.format,
      isBase: true
    };
    const protocol = constants.codeValue.serviceType;
    if (service.type === protocol.wms) {
      options.params = { STYLES: wmsStyles(layer.layers, layer.style) };
    }
    if (service.type === protocol.wmts) {
      options.layerNames = layer.layers[0];
      // SITMUN sends WMTS requests as KVP, through the proxy too.
      options.encoding = 'KVP';
      if (layer.style) {
        options.style = layer.style;
      }
    }
    return options;
  }

  /**
   * The layer a 3D View task names as its 3D basemap (`baseLayer`, a profile layer id), as SITNA
   * options; undefined when no task names one, the profile lacks it, or it is not WMS or WMTS.
   * SITNA draws it in 3D in place of a background it cannot draw in EPSG:4326.
   */
  private threeDBaseLayer(apiConfig: AppCfg): SitnaBaseLayer | undefined {
    const id = apiConfig.tasks
      .filter((task) => task['ui-control'] === 'sitna.threed')
      .map((task) => task.parameters?.baseLayer)
      .find((baseLayer) => typeof baseLayer === 'string');
    if (!id) {
      return undefined;
    }
    const layer =
      this.configLookup.findLayer(id) ||
      apiConfig.layers.find((elem) => elem.id === id);
    const service =
      layer &&
      (this.configLookup.findService(layer.service) ||
        apiConfig.services.find((elem) => elem.id === layer.service));
    return layer && service && MapConfigurationService.isRaster(service.type)
      ? this.baseLayerOptions(layer, service)
      : undefined;
  }

  private static isRaster(type: string | undefined): boolean {
    const protocol = constants.codeValue.serviceType;
    return type === protocol.wms || type === protocol.wmts;
  }

  /** SITNA default base layer id from ordered {@link toBaseLayers} output. */
  toDefaultBaseLayer(baseLayers: SitnaBaseLayer[]): string | undefined {
    return toDefaultBaseLayer(baseLayers);
  }

  /** Ordered application backgrounds for controls that pick the first basemap. */
  orderedBackgrounds(backgrounds: AppBackground[]): AppBackground[] {
    return sortBackgroundsByOrder(backgrounds);
  }

  /**
   * Builds SITNA's views: the 3D view, in the element `controlDefaults` names for `sitna.threed`,
   * when the application has a 3D task. The element is the viewer's own and not a task option: an
   * id the page lacks breaks 3D. SITNA brings into 3D every control that has a 3D module, so no
   * control list is sent.
   *
   * `terrain` and `terrainFallback` are the first a 3D task stores, else those of
   * `controlDefaults`; a stored one replaces the default whole. The Scenes control, which exists
   * only in 3D, is added when a 3D task stores `scenes`.
   */
  toViews(apiConfig: AppCfg): SitnaViews {
    const stored = apiConfig.tasks
      .filter((task) => task['ui-control'] === 'sitna.threed')
      .map((task) => (task.parameters ?? {}) as Record<string, unknown>);
    const defaults = this.appConfigService.getControlDefault('sitna.threed');
    const div = defaults?.['div'];
    if (!stored.length || typeof div !== 'string') {
      return {};
    }
    const option = <T>(name: string): T | undefined =>
      (stored.map((parameters) => parameters[name]).find((value) => value != null) ??
        defaults?.[name]) as T | undefined;
    const threeD: SitnaThreeDView = { div };
    const terrain = option<SitnaTerrain>('terrain');
    if (terrain) {
      threeD.terrain = terrain;
    }
    // An empty list is sent: without one SITNA adds IGN's terrain as a fallback.
    const terrainFallback = option<SitnaTerrainFallback[]>('terrainFallback');
    if (terrainFallback) {
      threeD.terrainFallback = terrainFallback;
    }
    const scenes = option<SitnaScene[]>('scenes');
    if (scenes?.length) {
      threeD.controls3D = { scenes: { list: scenes } };
    }
    return { threeD };
  }

  /**
   * Get map layout/theme configuration
   */
  toLayout(appCfg: AppCfg): {
    config: string;
    markup: string;
    style: string;
    script: string;
    i18n: string;
  } {
    let theme = 'sitmun-base';
    if (appCfg.application?.theme) {
      theme = appCfg.application.theme;
    }

    return {
      config: 'assets/map-styles/' + theme + '/config.json',
      markup: 'assets/map-styles/' + theme + '/markup.html',
      style: 'assets/map-styles/' + theme + '/style.css',
      script: 'assets/map-styles/' + theme + '/script.js',
      i18n: 'assets/map-styles/' + theme + '/resources'
    };
  }

  /**
   * Get attribution text from app configuration.
   *
   * **Note:** This is the attribution TEXT (HTML content), not the control.
   * The attribution control is handled separately by AttributionControlHandler.
   * Both are needed for attribution to display:
   * - Attribution text (this method) → SITNA map options.attribution
   * - Attribution control → SITNA controls.attribution
   *
   * @returns Attribution string or undefined if not configured
   */
  toAttribution(): string | undefined {
    const attribution = this.appConfigService.getAttribution();
    return attribution || undefined;
  }
}
