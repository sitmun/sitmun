import { Resource } from '@app/core/hal/resource/resource.model';

import type { ParameterRule, ParameterUse } from '../parameter-rules';
import {Service} from './service.model';
/**
 * Service parameter model
 */
export class ServiceParameter extends Resource {
  public name: string;

  public type: string;

  /** value*/
  public value: string;

  /** service*/
  public service: Service;

  /** Who the row is for; null on a row that predates 1.3.1 rules. */
  public use: ParameterUse | null;

  /** Who sets the value upstream; null on a row that predates 1.3.1 rules. */
  public rule: ParameterRule | null;

  /** The values a client may send, as JSON; null allows any value. */
  public allowed: string | null;

}
