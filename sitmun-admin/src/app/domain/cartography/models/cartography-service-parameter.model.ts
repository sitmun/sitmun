import { Resource } from '@app/core/hal/resource/resource.model';
import type { ParameterRule, ParameterUse } from '@app/domain/service/parameter-rules';

import { Cartography } from './cartography.model';

/** A layer's parameter row, applied by the proxy to that layer's requests. */
export class CartographyServiceParameter extends Resource {
  public name: string;

  public type: string;

  public value: string;

  public cartography: Cartography;

  /** Who the row is for; null on a row that predates 1.3.1 rules. */
  public use: ParameterUse | null;

  /** Who sets the value upstream; null on a row that predates 1.3.1 rules. */
  public rule: ParameterRule | null;

  /** The values a client may send, as JSON; null allows any value. */
  public allowed: string | null;
}
