import { Injectable } from '@angular/core';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';
import { SitnaControlConfig } from '../control-handler.interface';

declare function require(module: string): unknown;
const meld = require('meld') as Meld;

const CONTROL = 'sitna.WFSEdit';

/** Profile layer id of a SITNA layer, or of the WMS layer an editing WFS layer stands for. */
export function profileLayerIdOf(layer: any): string | undefined {
  return (
    layer?.options?.profileLayerId ?? layer?.wmsLayer?.options?.profileLayerId
  );
}

/**
 * Write access as the profile sends it. The proxy refuses a Transaction without it, so this only
 * keeps the viewer from offering an edit the proxy would refuse.
 */
export class WFSEditAccess {
  constructor(
    readonly taskLayer: string | undefined,
    private readonly editable: ReadonlySet<string>
  ) {}

  static from(context: AppCfg): WFSEditAccess {
    const task = context.tasks?.find((t) => t['ui-control'] === CONTROL);
    const layer = task?.parameters?.layer;
    return new WFSEditAccess(
      typeof layer === 'string' ? layer : undefined,
      new Set((context.layers ?? []).filter((l) => l.editable).map((l) => l.id))
    );
  }

  /** Layers outside the profile (user uploads, drawings) stay with SITNA's own rules. */
  allows(layer: any): boolean {
    const id = profileLayerIdOf(layer);
    return id === undefined || this.editable.has(id);
  }

  isTaskLayer(layer: any): boolean {
    const id = profileLayerIdOf(layer);
    return id !== undefined && id === this.taskLayer && this.editable.has(id);
  }
}

/** True when the layer's WFS advertises the Transaction operation. */
export async function supportsTransaction(layer: any): Promise<boolean> {
  try {
    const capabilities =
      typeof layer?.getWFSCapabilities === 'function' && layer.type === 'WMS'
        ? await layer.getWFSCapabilities()
        : await layer?.getCapabilitiesPromise?.();
    return !!capabilities?.Operations?.Transaction;
  } catch {
    return false;
  }
}

/**
 * Handler for the native SITNA WFSEdit control.
 * Allows users to edit WFS layer features (create, modify, delete).
 *
 * Control Type: sitna.WFSEdit
 * Patches: WFSEdit.register (select the task's layer when the user adds it), WFSEdit.setLayer and
 * WorkLayerManager.addItemTool (no edit of a profile layer the profile does not mark editable)
 * Configuration: div + optional parameters
 *
 * Supported options (from SITNA 4.8):
 * - div?: HTMLElement | string - Element to create the control in
 * - downloadElevation?: ElevationOptions | boolean - Enable elevation download (default: false)
 * - highlightChanges?: boolean - Highlight modified features (default: true)
 * - showOriginalFeatures?: boolean - Show original features alongside modified (default: false)
 * - snapping?: boolean - Enable vertex snapping during editing (default: true)
 * - styles?: StyleOptions - Style options for edited features by geometry type
 *
 * The task's `layer` option is a profile layer id. It is not passed to SITNA, which would look it
 * up as a map layer id: the layer is selected when the user adds it from the catalog.
 */
@Injectable({
  providedIn: 'root'
})
export class WFSEditControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = CONTROL;
  readonly sitnaConfigKey = 'WFSEdit';
  readonly requiredPatches = undefined;

  private access = new WFSEditAccess(undefined, new Set());

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  override buildConfiguration(
    task: AppTasks,
    context: AppCfg
  ): SitnaControlConfig | null {
    const config = super.buildConfiguration(task, context);
    if (config && 'layer' in config) {
      const { layer: _layer, ...rest } = config;
      return rest as SitnaControlConfig;
    }
    return config;
  }

  override async loadPatches(context: AppCfg): Promise<void> {
    this.access = WFSEditAccess.from(context);
    this.withTC((TC) => {
      const wfsEdit = TC?.control?.WFSEdit?.prototype;
      this.patchRegister(wfsEdit, TC?.Consts?.event?.LAYERADD);
      this.patchSetLayer(wfsEdit);
      // SITNA names the edit toggle `${WFSEdit CLASS}-btn-edit`.
      this.patchItemTools(
        TC?.control?.WorkLayerManager?.prototype,
        `${wfsEdit?.CLASS}-btn-edit`,
        TC?.Consts?.classes?.HIDDEN
      );
    });
  }

  private patchRegister(proto: any, layerAdd: string | undefined): void {
    if (!proto?.register || !layerAdd || proto.__sitmunWfsEditRegister) {
      return;
    }
    const advice = meld.around(proto, 'register', (jp: MeldJoinPoint) => {
      const control = jp.target as any;
      const [map] = jp.args as [any];
      map?.on?.(layerAdd, (e: any) => {
        const layer = e?.layer;
        if (!this.access.isTaskLayer(layer)) {
          return;
        }
        void supportsTransaction(layer).then((ok) => {
          if (ok && map.getLayer?.(layer.id)) {
            control.setLayer(layer);
          }
        });
      });
      return jp.proceed();
    });
    proto.__sitmunWfsEditRegister = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditRegister;
    });
  }

  private patchSetLayer(proto: any): void {
    if (!proto?.setLayer || proto.__sitmunWfsEditSetLayer) {
      return;
    }
    const access = () => this.access;
    const advice = meld.around(proto, 'setLayer', function (jp: MeldJoinPoint) {
      const control = jp.target as any;
      const [layer] = jp.args as [any];
      const resolved =
        typeof layer === 'string' ? control.map?.getLayer?.(layer) : layer;
      return resolved && !access().allows(resolved)
        ? jp.proceedApply([null])
        : jp.proceed();
    });
    proto.__sitmunWfsEditSetLayer = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditSetLayer;
    });
  }

  private patchItemTools(
    proto: any,
    editToggleClass: string,
    hiddenClass: string | undefined
  ): void {
    if (!proto?.addItemTool || !hiddenClass || proto.__sitmunWfsEditItemTool) {
      return;
    }
    const access = () => this.access;
    const advice = meld.around(
      proto,
      'addItemTool',
      function (jp: MeldJoinPoint) {
        const wlm = jp.target as any;
        const [tool] = jp.args as [any];
        const render = tool?.renderFn;
        if (typeof render !== 'function') {
          return jp.proceed();
        }
        const wrapped = {
          ...tool,
          renderFn: function (this: any, container: any, layerId: string) {
            const element = render.call(this, container, layerId);
            if (
              element?.classList?.contains(editToggleClass) &&
              !access().allows(wlm.map?.getLayer?.(layerId))
            ) {
              element.classList.add(hiddenClass);
            }
            return element;
          }
        };
        return jp.proceedApply([wrapped]);
      }
    );
    proto.__sitmunWfsEditItemTool = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditItemTool;
    });
  }
}
