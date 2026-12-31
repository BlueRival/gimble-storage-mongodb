// Runs the storage against a real MongoDB. GIMBLE_MONGODB_URL names a database the test may make a collection in.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import type { Credential } from '@gimble/core';
import { storageChecks } from '@gimble/core/testkit';
import { MongoClient } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';
import { MongodbStorage } from '../../src/index.js';

const url = process.env['GIMBLE_MONGODB_URL'];
if (url === undefined) throw new Error('Set GIMBLE_MONGODB_URL to the address of a test database.');
const tablePrefix = `gimble_test_${randomUUID().slice(0, 8)}_`;
const make = () => new MongodbStorage({ url, tablePrefix });
const client = new MongoClient(url);
const documents = client.db().collection(`${tablePrefix}credentials`);

afterAll(async () => {
  await documents.drop();
  await client.close();
});

const recordOf = (changes: Partial<Credential> = {}): Omit<Credential, 'version'> => ({
  id: randomUUID(),
  type: 'example-crm',
  secret: 'secret',
  options: {},
  dueAt: null,
  ...changes,
});

/** Passes everything on to the database, and can end all connections that are open. */
async function proxyTo(address: URL) {
  const open = new Set<Socket>();
  const server = createServer((from) => {
    const to = connect(Number(address.port), address.hostname);
    for (const socket of [from, to]) {
      open.add(socket);
      socket.on('error', () => undefined).on('close', () => open.delete(socket));
    }
    from.pipe(to).pipe(from);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const own = server.address();
  if (own === null || typeof own === 'string') throw new Error('The proxy has no port.');
  const mine = new URL(address);
  [mine.hostname, mine.port] = ['127.0.0.1', String(own.port)];
  const cut = () => {
    const count = open.size;
    for (const socket of open) socket.destroy();
    return count;
  };
  return { url: mine.href, cut, close: () => server.close() };
}

describe('the storage', () => {
  it('makes one collection when many processes start at once', async () => {
    const storages = Array.from({ length: 8 }, make);
    await Promise.all(storages.map(async (storage) => storage.start()));
    const record = recordOf();
    await storages[0]?.credentials().create(record);
    expect(await storages[7]?.credentials().get(record.id)).toEqual({ ...record, version: 1 });
    await Promise.all(storages.map(async (storage) => storage.stop()));
  });

  it.each(storageChecks)('$name', async ({ run }) => run(make));

  it('keeps options whose names mean something to MongoDB', async () => {
    const storage = make();
    await storage.start();
    const record = recordOf({ options: { $set: { 'a.b': 1 }, '': null } });
    await storage.credentials().create(record);
    expect(await storage.credentials().get(record.id)).toEqual({ ...record, version: 1 });
    await storage.stop();
  });

  it('goes on when its connections end', async () => {
    const between = await proxyTo(new URL(url));
    const storage = new MongodbStorage({ url: between.url, tablePrefix });
    await storage.start();
    const record = recordOf();
    await storage.credentials().create(record);
    expect(between.cut()).toBeGreaterThan(0);
    const get = async () => storage.credentials().get(record.id);
    // The storage may not have heard yet that a connection is gone.
    expect(await get().catch(get)).toEqual({ ...record, version: 1 });
    await storage.stop();
    between.close();
  });

  it('finds what is due by an index, however large the collection is', async () => {
    const plan = await documents
      .find({ dueAt: { $lte: '2020' }, $or: [{ heldUntil: null }, { heldUntil: { $lte: '2020' } }] })
      .sort({ dueAt: 1 })
      .explain('queryPlanner');
    expect(JSON.stringify(plan)).toContain('"indexName":"by_due_at"');
  });
});
