import { Injectable } from '@angular/core';

import type { AppCfg, AppLayer, AppService, AppTasks } from '@api/model/app-cfg';
import type { SitnaBaseLayer } from '@api/model/sitna-cfg';

import { constants } from '@environments/constants';

import { ConfigLookupService } from '../../services/config-lookup.service';
import { SitnaApiService } from '../../services/sitna-api.service';
import { UIStateService } from '../../services/ui-state.service';
import { sortBackgroundsByOrder } from '../../utils/background-order.util';
import { ControlHandlerBase } from '../control-handler-base';
import { SitnaControlConfig } from '../control-handler.interface';

/**
 * Handler for the native SITNA overviewMap control.
 * Stored parameters are merged over controlDefaults. The layer is the one the task names
 * (`layer`, a profile layer id); else the first layer of the application's situation map; else
 * the first layer of the first background.
 *
 * Control Type: sitna.overviewMap
 * Patches: None (native SITNA control)
 * Configuration: div + layer (SitnaBaseLayer)
 */
@Injectable({
  providedIn: 'root'
})
export class OverviewMapControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = 'sitna.overviewMap';
  readonly sitnaConfigKey = 'overviewMap';
  readonly requiredPatches = undefined;

  constructor(
    sitnaApi: SitnaApiService,
    private configLookup: ConfigLookupService,
    private uiStateService: UIStateService
  ) {
    super(sitnaApi);
  }

  override buildConfiguration(
    task: AppTasks,
    context: AppCfg
  ): SitnaControlConfig | null {
    this.configLookup.initialize(context);
    this.uiStateService.enableOverviewMapButton();

    const config = this.mergeWithParameters(
      this.getDefaultConfig(),
      task.parameters
    );
    const layer =
      this.resolveLayer(context, task.parameters?.['layer']) ??
      this.resolveLayerFromSituationMap(context) ??
      this.resolveFirstBasemap(context);
    return layer ? { ...config, layer } : null;
  }

  /** The layer a profile layer id names, with its service; null when the profile lacks either. */
  private resolveLayer(context: AppCfg, layerId: unknown): SitnaBaseLayer | null {
    if (typeof layerId !== 'string') {
      return null;
    }
    const layer =
      this.configLookup.findLayer(layerId) ||
      context.layers.find((l) => l.id === layerId);
    const service =
      layer &&
      (this.configLookup.findService(layer.service) ||
        context.services.find((s) => s.id === layer.service));
    return layer && service?.url ? this.toBaseLayer(layer, service) : null;
  }

  /**
   * Resolve first basemap from backgrounds configuration.
   * Used as fallback when situation-map is not configured.
   */
  private resolveFirstBasemap(context: AppCfg): SitnaBaseLayer | null {
    if (!context.backgrounds?.length) {
      return null;
    }

    const firstBackground = sortBackgroundsByOrder(context.backgrounds)[0];
    const group =
      this.configLookup.findGroup(firstBackground.id) ||
      context.groups.find((g) => g.id === firstBackground.id);

    if (!group?.layers?.length) {
      return null;
    }

    // Get first layer from first background group
    const layerId = group.layers[0];
    const layer =
      this.configLookup.findLayer(layerId) ||
      context.layers.find((l) => l.id === layerId);

    if (!layer) {
      return null;
    }

    // Get service
    const service =
      this.configLookup.findService(layer.service) ||
      context.services.find((s) => s.id === layer.service);

    if (!service?.url) {
      return null;
    }

    return this.toBaseLayer(layer, service);
  }

  /**
   * Resolve layer configuration from situation-map.
   * Matches legacy logic from lines 536-568.
   */
  private resolveLayerFromSituationMap(context: AppCfg): SitnaBaseLayer | null {
    const situationMapId = context.application?.['situation-map'];
    if (!situationMapId) {
      return null;
    }

    // Find group (legacy lines 537-542)
    const group =
      this.configLookup.findGroup(situationMapId) ||
      context.groups.find((g) => g.id === situationMapId);

    if (!group?.layers?.length) {
      return null;
    }

    // Get first layer from group (legacy line 548)
    const layerId = group.layers[0];
    const layer =
      this.configLookup.findLayer(layerId) ||
      context.layers.find((l) => l.id === layerId);

    if (!layer) {
      return null;
    }

    // Get service (legacy lines 553-559)
    const service =
      this.configLookup.findService(layer.service) ||
      context.services.find((s) => s.id === layer.service);

    // Validate service has URL
    if (!service?.url) {
      return null;
    }

    return this.toBaseLayer(layer, service);
  }

  /**
   * Same layer fields as the main map (MapConfigurationService): WMTS needs matrixSet,
   * format, and a single layer identifier, and takes the default style as its GetTile style.
   */
  private toBaseLayer(layer: AppLayer, service: AppService): SitnaBaseLayer {
    const isWmts = service.type === constants.codeValue.serviceType.wmts;
    return {
      id: layer.title,
      title: layer.title,
      url: service.url,
      type: service.type,
      layerNames: isWmts ? layer.layers[0] : layer.layers,
      matrixSet: service.parameters?.matrixSet,
      format: service.parameters?.format,
      ...(isWmts && layer.style ? { style: layer.style } : {})
    };
  }
}
