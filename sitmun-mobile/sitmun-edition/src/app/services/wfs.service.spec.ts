import { TestBed } from '@angular/core/testing';

import { CapacitorHttp } from '@capacitor/core';

import { create } from 'xmlbuilder2';

import { InstancesService } from './instances.service';
import { LoginService } from './login.service';
import { WfsService } from './wfs.service';

jest.mock('@capacitor/core', () => {
  const actual = jest.requireActual('@capacitor/core');
  return {
    ...actual,
    CapacitorHttp: {
      request: jest.fn()
    }
  };
});

describe('WfsService', () => {
  let service: WfsService;
  let instances: {
    getInstanceUrl: jest.Mock;
    getMiddlewareBaseUrl: jest.Mock;
  };
  let login: {
    ensureProxyToken: jest.Mock;
    reissueProxyToken: jest.Mock;
    withProxyRetry: jest.Mock;
    getAccessToken: jest.Mock;
    getProxyToken: jest.Mock;
  };

  beforeEach(() => {
    instances = {
      getInstanceUrl: jest.fn().mockResolvedValue('https://gw.example.com/backend'),
      getMiddlewareBaseUrl: jest.fn().mockResolvedValue('https://gw.example.com/middleware')
    };
    login = {
      ensureProxyToken: jest.fn().mockResolvedValue('proxy-jwt'),
      reissueProxyToken: jest.fn().mockResolvedValue('proxy-jwt'),
      withProxyRetry: jest.fn(),
      getAccessToken: jest.fn().mockReturnValue('access-jwt'),
      getProxyToken: jest.fn().mockReturnValue('proxy-jwt')
    };
    login.withProxyRetry.mockImplementation(async (send: () => Promise<any>) => {
      await login.ensureProxyToken();
      let resp = await send();
      if (resp.status === 401) {
        await login.reissueProxyToken();
        resp = await send();
      }
      return resp;
    });

    (CapacitorHttp.request as jest.Mock).mockResolvedValue({
      data: { type: 'FeatureCollection', features: [] },
      status: 200,
      headers: {},
      url: 'https://gw.example.com/middleware/proxy/20/4/WFS/177'
    });

    TestBed.configureTestingModule({
      providers: [
        WfsService,
        { provide: InstancesService, useValue: instances },
        { provide: LoginService, useValue: login }
      ]
    });
    service = TestBed.inject(WfsService);
  });

  afterEach(() => {
    (CapacitorHttp.request as jest.Mock).mockReset();
  });

  it('sends GetFeature to middleware with the proxy Bearer token', async () => {
    await service.getFeatures(
      'https://gw.example.com/middleware/proxy/20/4/WFS/177',
      'ns:layer',
      '1,2,3,4',
      'EPSG:3857'
    );
    expect(login.ensureProxyToken).toHaveBeenCalled();
    expect(CapacitorHttp.request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://gw.example.com/middleware/proxy/20/4/WFS/177',
        headers: expect.objectContaining({ Authorization: 'Bearer proxy-jwt' }),
        params: expect.objectContaining({
          request: 'GetFeature',
          typename: 'ns:layer',
          srsName: 'EPSG:3857'
        })
      })
    );
  });

  it('reissues proxy token once on 401 and retries the request', async () => {
    (CapacitorHttp.request as jest.Mock)
      .mockResolvedValueOnce({
        data: {},
        status: 401,
        headers: {},
        url: 'https://gw.example.com/middleware/proxy/20/4/WFS/177'
      })
      .mockResolvedValueOnce({
        data: { type: 'FeatureCollection', features: [] },
        status: 200,
        headers: {},
        url: 'https://gw.example.com/middleware/proxy/20/4/WFS/177'
      });
    login.reissueProxyToken.mockImplementation(async () => {
      login.getProxyToken.mockReturnValue('proxy-jwt-new');
      return 'proxy-jwt-new';
    });

    await service.getFeatures(
      'https://gw.example.com/middleware/proxy/20/4/WFS/177',
      'ns:layer',
      '',
      ''
    );

    expect(login.reissueProxyToken).toHaveBeenCalledTimes(1);
    expect(CapacitorHttp.request).toHaveBeenCalledTimes(2);
    expect(CapacitorHttp.request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer proxy-jwt-new' })
      })
    );
  });

  describe('createWFSInsert / createWFSUpdate empty values', () => {
    const layerSplit = ['proves_edicio', 'punts_prova'];
    const proj = 'EPSG:3857';
    const geomColumnName = 'geom';

    function mockFeature(attributes: Record<string, unknown>, id = 'fid.1') {
      return {
        getAttributes: () => attributes,
        getGeometry: () => ({ type: 'Point', coordinates: [1, 2] }),
        getId: () => id
      };
    }

    function transactionDoc() {
      return create({ version: '1.0', encoding: 'UTF-8' }).ele('wfs:Transaction', {
        'xmlns:wfs': 'http://www.opengis.net/wfs',
        'xmlns:gml': 'http://www.opengis.net/gml',
        'xmlns:ogc': 'http://www.opengis.net/ogc',
        'xmlns:proves_edicio': 'http://example.com/ns',
        service: 'WFS',
        version: '1.1.0'
      });
    }

    it('createWFSInsert leaves out null, undefined and empty string attributes', () => {
      const doc = transactionDoc();
      service.createWFSInsert(doc, layerSplit, [
        mockFeature({
          nom: 'C5 cat',
          tipus: 'ALTRES',
          data_visita: '',
          foto: null,
          observacions: undefined,
          num_visitants: 0,
          valoracio: null,
          'vendor.mapea.click': () => undefined
        })
      ], proj, geomColumnName);

      const xml = doc.end({ prettyPrint: true, headless: true });
      expect(xml).toContain('<proves_edicio:nom>C5 cat</proves_edicio:nom>');
      expect(xml).toContain('<proves_edicio:tipus>ALTRES</proves_edicio:tipus>');
      expect(xml).toContain('<proves_edicio:num_visitants>0</proves_edicio:num_visitants>');
      expect(xml).not.toContain('data_visita');
      expect(xml).not.toContain('foto');
      expect(xml).not.toContain('observacions');
      expect(xml).not.toContain('valoracio');
      expect(xml).not.toContain('vendor.mapea.click');
    });

    it('createWFSUpdate writes a Property with no Value for empty attributes', () => {
      const doc = transactionDoc();
      service.createWFSUpdate(doc, layerSplit, [
        mockFeature({
          tipus: 'TALAIOT',
          data_visita: '',
          foto: null,
          observacions: undefined,
          num_visitants: 0,
          valoracio: null
        })
      ], proj, geomColumnName);

      const xml = doc.end({ prettyPrint: true, headless: true });
      expect(xml).toMatch(
        /<wfs:Property>\s*<wfs:Name>tipus<\/wfs:Name>\s*<wfs:Value>TALAIOT<\/wfs:Value>\s*<\/wfs:Property>/
      );
      expect(xml).toMatch(
        /<wfs:Property>\s*<wfs:Name>num_visitants<\/wfs:Name>\s*<wfs:Value>0<\/wfs:Value>\s*<\/wfs:Property>/
      );
      expect(xml).toMatch(
        /<wfs:Property>\s*<wfs:Name>data_visita<\/wfs:Name>\s*<\/wfs:Property>/
      );
      expect(xml).toMatch(
        /<wfs:Property>\s*<wfs:Name>foto<\/wfs:Name>\s*<\/wfs:Property>/
      );
      expect(xml).toMatch(
        /<wfs:Property>\s*<wfs:Name>observacions<\/wfs:Name>\s*<\/wfs:Property>/
      );
      expect(xml).toMatch(
        /<wfs:Property>\s*<wfs:Name>valoracio<\/wfs:Name>\s*<\/wfs:Property>/
      );
      expect(xml).not.toContain('<wfs:Value>null</wfs:Value>');
      expect(xml).not.toContain('<wfs:Value>undefined</wfs:Value>');
    });
  });
  describe('upload through the proxy (#629)', () => {
    const layerUrl = 'https://gw.example.com/middleware/proxy/10001/10001/WFS/10010/10013';
    const schema = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml"
  xmlns:app="http://example.com/app" targetNamespace="http://example.com/app">
  <xsd:complexType name="e2e_edit_pointType">
    <xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
      <xsd:element name="nom" type="xsd:string"/>
      <xsd:element name="the_geom" type="gml:PointPropertyType"/>
    </xsd:sequence></xsd:extension></xsd:complexContent>
  </xsd:complexType>
</xsd:schema>`;

    /** Query keys of a request as the proxy sees them: the URL's own query plus the params. */
    function queryKeys(options: { url: string; params?: Record<string, string> }): string[] {
      return [
        ...Array.from(new URL(options.url).searchParams.keys()),
        ...Object.keys(options.params ?? {})
      ].map(key => key.toLowerCase());
    }

    beforeEach(() => {
      // Answers like the proxy: a repeated query key is refused with 400.
      (CapacitorHttp.request as jest.Mock).mockImplementation(async (options: any) => {
        const keys = queryKeys(options);
        const repeated = keys.find((key, i) => keys.indexOf(key) !== i);
        if (repeated) {
          return { status: 400, data: `repeated key ${repeated}`, headers: {}, url: options.url };
        }
        if (options.method === 'GET') {
          return { status: 200, data: schema, headers: {}, url: options.url };
        }
        return { status: 200, data: '<wfs:TransactionResponse xmlns:wfs="http://www.opengis.net/wfs"/>', headers: {}, url: options.url };
      });
    });

    it('names request once in DescribeFeatureType and writes the schema into the Transaction', async () => {
      const layer = { name: 'app:e2e_edit_point', url: layerUrl, refresh: jest.fn() };
      const point = {
        getAttributes: () => ({ nom: 'Nou punt' }),
        getGeometry: () => ({ type: 'Point', coordinates: [1, 2] }),
        getId: () => undefined
      };

      const resp = await service.saveFeatures(layer, { inserts: [point], updates: [], deletes: [] }, 'EPSG:3857');

      const [describe, transaction] = (CapacitorHttp.request as jest.Mock).mock.calls.map(([options]) => options);
      const keys = queryKeys(describe);
      expect(keys.filter(key => key === 'request')).toHaveLength(1);
      expect(keys).toEqual(expect.arrayContaining(['service', 'version', 'typename']));
      expect(describe.params).toEqual(expect.objectContaining({
        service: 'WFS',
        version: '1.0.0',
        request: 'DescribeFeatureType',
        typename: 'app:e2e_edit_point'
      }));

      expect(transaction.method).toBe('POST');
      expect(transaction.data).toContain('xmlns:app="http://example.com/app"');
      expect(transaction.data).toContain('<app:the_geom>');
      expect(transaction.data).not.toContain('app:undefined');
      expect(resp.status).toBe(200);
    });
  });

  describe('update payload (#188)', () => {
    function existingPoint(attributes: Record<string, unknown>) {
      return {
        getAttributes: () => attributes,
        getGeometry: () => ({ type: 'Point', coordinates: [434123.123456789, 4412345.987654321] }),
        getId: () => 'punts_prova.7'
      };
    }

    async function transaction(edition: any) {
      jest.spyOn(service, 'getDescribeFeatureType').mockResolvedValue({
        namespace: 'http://example.com/ns',
        geometryColumnName: 'geom'
      });
      return service.createWFSTrasaction(edition, 'proves_edicio:punts_prova', 'https://x/wfs', 'EPSG:25831');
    }

    const point = () => existingPoint({
      nom: 'Talaiot nou',
      tipus: 'TALAIOT',
      foto: 'data:image/jpeg;base64,AAAA',
      num_visitants: 3
    });

    it('sends only the changed attribute and no geometry when the point did not move', async () => {
      const xml = await transaction({
        inserts: [],
        deletes: [],
        updates: [point()],
        changes: { 'punts_prova.7': { fields: ['nom'], geometry: false } }
      });

      expect(xml).toMatch(/<wfs:Name>nom<\/wfs:Name>\s*<wfs:Value>Talaiot nou<\/wfs:Value>/);
      expect(xml).not.toContain('tipus');
      expect(xml).not.toContain('foto');
      expect(xml).not.toContain('num_visitants');
      expect(xml).not.toContain('<wfs:Name>geom</wfs:Name>');
      expect(xml).not.toContain('gml:Point');
      expect(xml).toContain('<ogc:FeatureId fid="punts_prova.7"/>');
    });

    it('sends the geometry unchanged when the user moved the point', async () => {
      const xml = await transaction({
        inserts: [],
        deletes: [],
        updates: [point()],
        changes: { 'punts_prova.7': { fields: [], geometry: true } }
      });

      expect(xml).not.toContain('<wfs:Name>nom</wfs:Name>');
      expect(xml).toContain('<wfs:Name>geom</wfs:Name>');
      expect(xml).toContain('<gml:coordinates>434123.123456789,4412345.987654321</gml:coordinates>');
    });
  });
});
