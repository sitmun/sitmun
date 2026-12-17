import { HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

import { firstValueFrom } from 'rxjs';

import { SKIP_MESSAGES_INTERCEPTOR } from '@app/core/interceptors/messages.interceptor';
import { GetInfoService } from '@app/domain/getInfo/services/getInfo.service';

import {
  describeFeatureTypeRequestUrl,
  describeFeatureTypeRetryUrl,
  FeatureTypeDocument,
  FeatureTypeResolution,
  resolveFeatureType
} from './feature-type-elements';

const MAX_SCHEMA_ROUNDS = 8;

/** Reads WFS feature type schemas through the backend's feature-type helper. */
@Injectable({ providedIn: 'root' })
export class FeatureTypeFieldsService {
  private readonly getInfoService = inject(GetInfoService);

  /**
   * Resolves the feature type a WFS layer names: its property names and geometry properties. Asks
   * DescribeFeatureType, then the retry form a server may need, and follows included or imported
   * schemas. Null when the service is not a WFS, has no address, or neither request gives a field.
   */
  async describe(serviceUrl: string | null | undefined, serviceType: string | null | undefined, typeName: string): Promise<FeatureTypeResolution | null> {
    const requestUrl = describeFeatureTypeRequestUrl(serviceUrl, serviceType, typeName);
    if (!requestUrl) {
      return null;
    }
    for (const url of [requestUrl, describeFeatureTypeRetryUrl(requestUrl)]) {
      if (url === null) continue;
      const resolved = resolveFeatureType(await this.schemas(url));
      if (resolved.names.length > 0 || resolved.geometryProperties.length > 0) {
        return resolved;
      }
    }
    return null;
  }

  /** The DescribeFeatureType answer at `url` and the schemas it needs to name its feature type. */
  async schemas(url: string): Promise<FeatureTypeDocument[]> {
    const documents: FeatureTypeDocument[] = [{ url, asJson: (await this.document(url))?.asJson ?? null }];
    for (let round = 0; round < MAX_SCHEMA_ROUNDS; round++) {
      const pending = resolveFeatureType(documents).pendingSchemas;
      if (pending.length === 0) {
        break;
      }
      documents.push(...await Promise.all(pending.map(async (schemaUrl) => ({
        url: schemaUrl,
        asJson: (await this.document(schemaUrl))?.asJson ?? null
      }))));
    }
    return documents;
  }

  /** An XML document read by the backend as JSON; an error answer that still carries one counts. */
  async document(url: string): Promise<{ asJson?: unknown } | null> {
    const context = new HttpContext().set(SKIP_MESSAGES_INTERCEPTOR, true);
    try {
      return await firstValueFrom(this.getInfoService.getInfo(encodeURIComponent(url), context)) as { asJson?: unknown };
    } catch (error: unknown) {
      const body = (error as { error?: { asJson?: unknown } })?.error;
      return body?.asJson ? { asJson: body.asJson } : null;
    }
  }
}
