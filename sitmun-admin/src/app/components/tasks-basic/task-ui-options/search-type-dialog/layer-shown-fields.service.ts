import { Injectable, inject } from '@angular/core';

import { firstValueFrom } from 'rxjs';

import { CartographyParameter } from '@app/domain/cartography/models/cartography-parameter.model';
import { CartographyProjection } from '@app/domain/cartography/models/cartography.model';
import { CartographyService } from '@app/domain/cartography/services/cartography.service';

/**
 * The fields of a layer with field settings (INFO rows) that a search type may name: those marked
 * Show. The proxy refuses a filter or a projection naming any other, so the profile would leave out
 * a type that names one.
 */
@Injectable({ providedIn: 'root' })
export class LayerShownFieldsService {
  private readonly cartographyService = inject(CartographyService);

  /** The names of the layer's fields marked Show, or null when the layer has no field settings. */
  async shown(layerId: number): Promise<string[] | null> {
    const layer = await firstValueFrom(this.cartographyService.fetchProjectionById(CartographyProjection, layerId));
    const rows = await firstValueFrom(layer.getRelationArrayEx(CartographyParameter, 'parameters', { projection: 'view' }));
    const info = rows.filter((row) => row.type === 'INFO' && row.name);
    return info.length ? info.filter((row) => row.options?.show === true).map((row) => row.name) : null;
  }
}
