// Written from https://www.mongodb.com/docs/drivers/node/current/connect/,
// https://www.mongodb.com/docs/manual/reference/write-concern/ and
// https://www.mongodb.com/docs/manual/core/read-preference/.
import { type CredentialStore, type Storage, UsageError } from '@gimble/core';
import { MongoClient } from 'mongodb';
import { type CredentialDocument, credentialsIn } from './credentials.js';

export interface MongodbStorageOptions {
  /** The address of the database with its name, such as `mongodb://user:password@db.example.com:27017/app`. */
  readonly url: string;
  /** What the names of the collections start with: `gimble_` unless another is given. */
  readonly tablePrefix?: string;
}

/** Keeps what gimble stores in a MongoDB database. Pass it to `createCore`, which starts and stops it. */
export class MongodbStorage implements Storage {
  readonly #url: string;
  readonly #credentials: string;
  #client: MongoClient | undefined;

  constructor({ url, tablePrefix = 'gimble_' }: MongodbStorageOptions) {
    if (!/^[a-z_][a-z0-9_]{0,39}$/.test(tablePrefix)) {
      throw new UsageError('Give tablePrefix up to 40 lower-case letters, digits and _, such as gimble_.');
    }
    this.#url = url;
    this.#credentials = `${tablePrefix}credentials`;
  }

  /** Connects, and makes the collection and its index when they are not there. */
  readonly start = async (): Promise<void> => {
    if (this.#client !== undefined) return;
    this.#client = new MongoClient(this.#url);
    try {
      await this.#documents().createIndex({ dueAt: 1 }, { name: 'by_due_at' }, {});
    } catch (error) {
      await this.stop();
      throw error;
    }
  };

  readonly stop = async (): Promise<void> => {
    const client = this.#client;
    this.#client = undefined;
    await client?.close();
  };

  readonly credentials = (): CredentialStore => credentialsIn(() => this.#documents());

  #documents() {
    if (this.#client === undefined) throw new UsageError('The storage is not started. Call start() of the core first.');
    // The address may let reads go to a copy that is behind, and writes count before a copy has them. Not here.
    const options = { readPreference: 'primary', writeConcern: { w: 'majority' } } as const;
    return this.#client.db().collection<CredentialDocument>(this.#credentials, options);
  }
}
