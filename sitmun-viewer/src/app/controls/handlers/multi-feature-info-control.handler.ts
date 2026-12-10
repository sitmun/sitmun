import { Injectable } from '@angular/core';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import { UIStateService } from '../../services/ui-state.service';
import { ControlHandlerBase } from '../control-handler-base';
import { SitnaControlConfig } from '../control-handler.interface';

/**
 * Handler for the native SITNA multiFeatureInfo control.
 * Displays feature information for multiple features with different interaction modes.
 *
 * Control Type: sitna.multiFeatureInfo
 * Patches: None (native SITNA control)
 * Configuration: div + optional parameters (active, persistentHighlights, share, modes)
 */
@Injectable({
  providedIn: 'root'
})
export class MultiFeatureInfoControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = 'sitna.multiFeatureInfo';
  readonly sitnaConfigKey = 'multiFeatureInfo';
  readonly requiredPatches = undefined;

  constructor(
    sitnaApi: SitnaApiService,
    private uiStateService: UIStateService
  ) {
    super(sitnaApi);
  }

  /**
   * Build configuration for multiFeatureInfo control.
   * Uses default div from app-config.json and merges with task parameters; stored modes go over the default modes.
   * Enables tools button when multiFeatureInfo control is configured.
   */
  override buildConfiguration(
    task: AppTasks,
    _context: AppCfg
  ): SitnaControlConfig | null {
    const defaults = this.getDefaultConfig();
    const config = this.mergeWithParameters(defaults, task.parameters);
    // The admin stores only the modes it changes; SITNA turns an absent polyline mode off.
    if (config['modes'] && defaults['modes'] && config['modes'] !== defaults['modes']) {
      config['modes'] = { ...defaults['modes'], ...config['modes'] };
    }
    this.uiStateService.enableToolsButton();
    return config;
  }
}
