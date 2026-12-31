import { type Credential, UsageError } from '@gimble/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MongodbStorage } from '../../src/index.js';

const { made, answers } = vi.hoisted(() => {
  interface MadeClient {
    readonly url: string;
    readonly opened: { readonly name: string; readonly options: object }[];
    readonly sent: { readonly call: string; readonly values: readonly object[] }[];
    closed: number;
  }
  const answers: { found: readonly (object | null)[]; count: number; error: Error | undefined } = {
    found: [],
    count: 1,
    error: undefined,
  };
  return { made: new Array<MadeClient>(), answers };
});

// A client that notes what it is sent. What is looked for gets the entries of `answers.found` in turn, and then null.
vi.mock('mongodb', () => ({
  MongoClient: class {
    readonly own: (typeof made)[number];
    constructor(url: string) {
      this.own = { url, opened: [], sent: [], closed: 0 };
      made.push(this.own);
    }
    db() {
      const { own } = this;
      const send = (call: string, answer: () => object | null) => async (values: object, change: object) => {
        own.sent.push({ call, values: [values, change] });
        if (answers.error !== undefined) throw answers.error;
        return Promise.resolve(answer());
      };
      const next = () => {
        const [first = null, ...rest] = answers.found;
        answers.found = rest;
        return first;
      };
      return {
        collection: (name: string, options: object) => {
          own.opened.push({ name, options });
          return {
            createIndex: send('createIndex', () => ({})),
            insertOne: send('insertOne', () => ({})),
            findOne: send('findOne', next),
            findOneAndUpdate: send('findOneAndUpdate', next),
            updateOne: send('updateOne', () => ({ matchedCount: answers.count })),
            deleteOne: send('deleteOne', () => ({ deletedCount: answers.count })),
          };
        },
      };
    }
    async close() {
      this.own.closed += 1;
      return Promise.resolve();
    }
  },
}));

afterEach(() => {
  made.length = 0;
  Object.assign(answers, { found: [], count: 1, error: undefined });
});

const url = 'mongodb://user@db.example.com/app';
const hold = { now: '2026-01-31T09:00:00.000Z', holdUntil: '2026-01-31T09:01:00.000Z' };
const plain = { type: 'acme', secret: 's', dueAt: hold.now, version: 3 };
const document = { _id: 'c-1', ...plain, options: '{"$set":{"a.b":1}}', heldUntil: null };
const record: Credential = { id: 'c-1', ...plain, options: { $set: { 'a.b': 1 } } };

async function started() {
  const storage = new MongodbStorage({ url });
  await storage.start();
  const [client] = made;
  if (client === undefined) throw new Error('The storage made no client.');
  client.sent.length = 0;
  return { store: storage.credentials(), client };
}

describe('the storage', () => {
  it('connects at start and closes at stop, once each', async () => {
    const storage = new MongodbStorage({ url });
    expect(made).toEqual([]);
    await storage.start();
    await storage.start();
    expect(made).toMatchObject([{ url, closed: 0, sent: [{ call: 'createIndex' }] }]);
    await storage.stop();
    await storage.stop();
    expect(made[0]?.closed).toBe(1);
    await storage.start();
    expect(made).toHaveLength(2);
  });

  it('closes what it opened when it cannot start, and can be started again', async () => {
    answers.error = new Error('The database is down.');
    const storage = new MongodbStorage({ url });
    await expect(storage.start()).rejects.toThrow('The database is down.');
    expect(made[0]?.closed).toBe(1);
    answers.error = undefined;
    await storage.start();
    expect(made[1]?.closed).toBe(0);
  });

  it('gives its credentials before start, and says so when they are used before it', async () => {
    const store = new MongodbStorage({ url }).credentials();
    await expect(store.get('c-1')).rejects.toThrow(UsageError);
  });

  it('reads and writes where the newest data is, whatever the address says', async () => {
    const { store, client } = await started();
    await store.get('c-1');
    const options = { readPreference: 'primary', writeConcern: { w: 'majority' } };
    expect(client.opened).toEqual(Array(2).fill({ name: 'gimble_credentials', options }));
  });

  it('keeps the options as text, so that a name such as $set means nothing to MongoDB', async () => {
    const { store, client } = await started();
    await store.create({ id: 'c-1', type: 'acme', secret: 's', options: record.options, dueAt: hold.now });
    expect(client.sent[0]?.values[0]).toEqual({ ...document, version: 1 });
  });

  it('gives a record as it was given, and never the hold', async () => {
    const { store } = await started();
    answers.found = [document, document, document];
    expect(await store.get('c-1')).toEqual(record);
    expect(await store.claim('c-1', hold)).toEqual(record);
    expect(await store.claimDue({ ...hold, limit: 5 })).toEqual([record]);
    expect([await store.get('c-1'), await store.claim('c-1', hold)]).toEqual([undefined, undefined]);
  });

  it('takes no more records than the limit', async () => {
    const { store, client } = await started();
    answers.found = [document, document, document];
    expect(await store.claimDue({ ...hold, limit: 2 })).toHaveLength(2);
    expect(client.sent).toHaveLength(2);
  });

  it('changes only the parts that are given, and says whether it did', async () => {
    const { store, client } = await started();
    expect(await store.update('c-1', 3, { secret: 'new', options: {} })).toBe(true);
    answers.count = 0;
    expect(await store.update('c-1', 3, { dueAt: null })).toBe(false);
    expect(await store.delete('c-1')).toBe(false);
    expect(client.sent.slice(0, 2).map(({ values }) => values[1])).toEqual([
      { $set: { secret: 'new', options: '{}', heldUntil: null }, $inc: { version: 1 } },
      { $set: { dueAt: null, heldUntil: null }, $inc: { version: 1 } },
    ]);
  });

  it('compares an id and never reads it as a query', async () => {
    const { store, client } = await started();
    await store.get('c-1');
    await store.update('c-1', 1, {});
    await store.delete('c-1');
    await store.claim('c-1', hold);
    for (const { values } of client.sent) expect(values[0]).toMatchObject({ _id: { $eq: 'c-1' } });
  });

  it('puts the prefix before the names of its collections, and refuses one that is no plain name', async () => {
    await new MongodbStorage({ url, tablePrefix: 'crm_' }).start();
    expect(made[0]?.opened[0]?.name).toBe('crm_credentials');
    for (const tablePrefix of ['$a', 'A_', 'a.b_', '1_', 'a'.repeat(60)]) {
      expect(() => new MongodbStorage({ url, tablePrefix })).toThrow(UsageError);
    }
  });
});
