import { Injectable } from '@angular/core';

import type { AppCfg, AppService, AppTasks } from '@api/model/app-cfg';
import type { SitnaWmsGroupOptions } from '@api/model/sitna-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import { UIStateService } from '../../services/ui-state.service';
import { ControlHandlerBase } from '../control-handler-base';
import { SitnaControlConfig } from '../control-handler.interface';

/**
 * Suggestions as SITNA takes them. The profile names each suggested service by its profile id
 * (`service/<id>`); the item gets that service's profile address, which is the proxy address when
 * the service is proxied. An item whose service the profile lacks, or that holds anything else, is
 * left out, and so is a group left with no items.
 */
export function suggestionsWithAddresses(
  suggestions: unknown,
  services: AppService[]
): SitnaWmsGroupOptions[] {
  if (!Array.isArray(suggestions)) {
    return [];
  }
  const addresses = new Map(services.map((service) => [service.id, service.url]));
  return suggestions.flatMap((group: { group?: string; items?: unknown }) => {
    const items = (Array.isArray(group?.items) ? group.items : []).flatMap(
      (item: { name?: string; url?: unknown }) => {
        const url = typeof item?.url === 'string' ? addresses.get(item.url) : undefined;
        return url && item.name ? [{ name: item.name, url }] : [];
      }
    );
    if (!items.length) {
      return [];
    }
    return [group.group ? { group: group.group, items } : { items }];
  });
}

/**
 * Handler for the native SITNA dataLoader control.
 * Allows users to load data layers via WMS suggestions and drag-and-drop.
 *
 * Control Type: sitna.dataLoader
 * Configuration: div, wmsSuggestions (suggested SITMUN services), and enableDragAndDrop.
 * Nullish modern options are filled in so DataLoader does not read the obsolete
 * externalWMS / fileImport children.
 */
@Injectable({
  providedIn: 'root'
})
export class DataLoaderControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = 'sitna.dataLoader';
  readonly sitnaConfigKey = 'dataLoader';
  readonly requiredPatches = undefined;

  constructor(
    sitnaApi: SitnaApiService,
    private uiStateService: UIStateService
  ) {
    super(sitnaApi);
  }

  /**
   * Build configuration for dataLoader control.
   * Defaults (div, enableDragAndDrop) from app-config; task parameters override.
   */
  override buildConfiguration(
    task: AppTasks,
    context: AppCfg
  ): SitnaControlConfig | null {
    const config: SitnaControlConfig = {
      ...this.mergeWithParameters(this.getDefaultConfig(), task.parameters)
    };
    config['wmsSuggestions'] = suggestionsWithAddresses(
      config['wmsSuggestions'],
      context.services ?? []
    );
    if (config['enableDragAndDrop'] == null) {
      config['enableDragAndDrop'] = false;
    }
    this.uiStateService.enableToolsButton();
    return config;
  }
}
