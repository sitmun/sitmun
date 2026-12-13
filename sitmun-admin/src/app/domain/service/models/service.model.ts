import {Resource} from '@app/core/hal/resource/resource.model';

import {Connection} from '../../connection/models/connection.model';
import {ServiceParameter} from './service-parameter.model';



export type AcceptPost = 'OFF' | 'AUTHENTICATED' | 'EVERYONE';

/**
 * Service model
 */
export class Service extends Resource {
  public override id: number;
  public name: string;

  public type: string;

  /** url*/
  public serviceURL: string;

  /** projections*/
  public supportedSRS: string[];

  /** legend*/
  public legend: string;

  /** infoUrl*/
  public infoUrl: string;

  /** system created date*/
  public createdDate: any;

  /** connection*/
  public connection: Connection;

  /** parameters*/
  public parameters: ServiceParameter[];

  /** whether service is blocked*/
  public blocked: boolean;

  /** whether service is proxied*/
  public isProxied: boolean;

  description: string;

  getInformationURL: string;

  user: string;

  password: string;

  authenticationMode: string;

  /** Who may send a WFS request body: nobody, users with a token, or anyone. */
  acceptPost: AcceptPost;

  /** Whether an editor may send a WFS Transaction through the proxy. */
  allowTransaction: boolean;

  /** Whether a client's form request goes to the server as a form POST (true) or a GET (false). */
  formPostUpstream: boolean;

  /**
   * Creates a new Service instance copying only the properties declared in Service and Resource classes
   * @param source The source object to copy properties from
   * @returns A new Service instance with copied properties
   */
  public static fromObject(source: any): Service {
    const service = new Service();
    const propertiesToCopy = [
      'proxyUrl', 'rootUrl', '_links', '_subtypes',
      // Service properties
      'id', 'name', 'type', 'serviceURL', 'supportedSRS',
      'legend', 'infoUrl', 'createdDate', 'connection',
      'parameters', 'blocked', 'isProxied', 'description',
      'getInformationURL', 'user', 'password', 'authenticationMode', 'acceptPost', 'allowTransaction',
      'formPostUpstream'
    ];
    propertiesToCopy.forEach(prop => {
      if (source[prop] !== undefined) {
        service[prop] = source[prop];
      }
    });
    return service;
  }
}
