import { TestBed } from '@angular/core/testing';

import config from '../../../capacitor.config';
import { DatabaseService } from './database.service';
import { SQLiteService } from './sqlite.service';

describe('DatabaseService encryption (#641)', () => {
  let service: DatabaseService;
  let sqlite: Record<string, jest.Mock>;
  let connection: { open: jest.Mock; query: jest.Mock };

  function setUp(platform: string, state: { secret: boolean; exists: boolean; encrypted: boolean }) {
    connection = {
      open: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValue({ values: [] }),
    };
    sqlite = {
      getPlatform: jest.fn().mockReturnValue(platform),
      isConnection: jest.fn().mockResolvedValue({ result: false }),
      retrieveConnection: jest.fn(),
      createConnection: jest.fn().mockResolvedValue(connection),
      closeConnection: jest.fn().mockResolvedValue(undefined),
      isSecretStored: jest.fn().mockResolvedValue(state.secret),
      setEncryptionSecret: jest.fn().mockResolvedValue(undefined),
      isDatabase: jest.fn().mockResolvedValue(state.exists),
      isDatabaseEncrypted: jest.fn().mockResolvedValue(state.encrypted),
    };
    TestBed.configureTestingModule({
      providers: [DatabaseService, { provide: SQLiteService, useValue: sqlite }],
    });
    service = TestBed.inject(DatabaseService);
  }

  it('enables encryption on Android and iOS in capacitor.config', () => {
    const plugin = config.plugins?.['CapacitorSQLite'] as Record<string, unknown>;
    expect(plugin['androidIsEncryption']).toBe(true);
    expect(plugin['iosIsEncryption']).toBe(true);
  });

  it('stores a random passphrase once and opens a new database encrypted on native', async () => {
    setUp('android', { secret: false, exists: false, encrypted: false });

    await service.getInstances();
    await service.getInstances();

    expect(sqlite['setEncryptionSecret']).toHaveBeenCalledTimes(1);
    expect(sqlite['setEncryptionSecret'].mock.calls[0][0]).toMatch(/^[0-9a-f]{64}$/);
    expect(sqlite['createConnection']).toHaveBeenCalledWith('public.db', true, 'secret', 1);
    expect(sqlite['createConnection']).not.toHaveBeenCalledWith(
      expect.anything(), false, expect.anything(), expect.anything());
  });

  it('encrypts an existing plain database in place, then reopens it with the secret', async () => {
    setUp('ios', { secret: true, exists: true, encrypted: false });

    await service.getInstances();

    expect(sqlite['setEncryptionSecret']).not.toHaveBeenCalled();
    expect(sqlite['createConnection'].mock.calls).toEqual([
      ['public.db', true, 'encryption', 1],
      ['public.db', true, 'secret', 1],
    ]);
  });

  it('opens an already encrypted database with the secret', async () => {
    setUp('android', { secret: true, exists: true, encrypted: true });

    await service.getInstances();

    expect(sqlite['createConnection'].mock.calls).toEqual([['public.db', true, 'secret', 1]]);
  });

  it('keeps the web build unencrypted (jeep-sqlite has no encryption)', async () => {
    setUp('web', { secret: false, exists: false, encrypted: false });

    await service.getInstances();

    expect(sqlite['createConnection']).toHaveBeenCalledWith('public.db', false, 'no-encryption', 1);
    expect(sqlite['isSecretStored']).not.toHaveBeenCalled();
    expect(sqlite['setEncryptionSecret']).not.toHaveBeenCalled();
  });
});

describe('DatabaseService with overlapping calls', () => {
  const rows: Record<string, unknown[]> = {
    'public.db': [{ instance: 'https://sitmun.example/backend' }],
    'ana.db': [{ id_app: 1, id_layer: 'puntos' }],
  };
  let service: DatabaseService;
  let written: string[];

  const later = <T>(value?: T, ms = 5) => new Promise<T>((resolve) => setTimeout(() => resolve(value as T), ms));

  beforeEach(async () => {
    written = [];
    const connection = (name: string) => ({
      // Opening an encrypted database is the slow step on a phone.
      open: () => later(undefined, 40),
      execute: () => later(),
      query: () => later({ values: rows[name] }),
      run: async () => { await later(); written.push(name); },
    });
    const sqlite = {
      getPlatform: () => 'web',
      initializeWebStore: () => later(),
      isConnection: () => later({ result: false }),
      createConnection: (name: string) => later(connection(name)),
      closeConnection: () => later(),
    };
    TestBed.configureTestingModule({
      providers: [DatabaseService, { provide: SQLiteService, useValue: sqlite }],
    });
    service = TestBed.inject(DatabaseService);
    await service.initUserDatabase('ana');
  });

  it('gives each call the rows of its own database', async () => {
    const layers = service.getLayersByApp(1);
    await later();
    const instances = service.getInstances();

    expect(await layers).toEqual(rows['ana.db']);
    expect(await instances).toEqual(rows['public.db']);
  });

  it('saves an edit while another call reads the instance', async () => {
    const edit = service.insertEdition(1, 2, 'puntos', '{}');
    await later();
    await Promise.all([edit, service.getInstances()]);

    expect(written).toEqual(['ana.db']);
  });

  it('answers the next call after one fails to open', async () => {
    const sqlite = TestBed.inject(SQLiteService);
    jest.spyOn(sqlite, 'createConnection').mockRejectedValueOnce(new Error('locked'));

    await expect(service.getLayersByApp(1)).rejects.toThrow('locked');
    expect(await service.getInstances()).toEqual(rows['public.db']);
  });
});
