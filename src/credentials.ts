// Written from https://www.mongodb.com/docs/manual/reference/method/db.collection.findOneAndUpdate/ and
// https://www.mongodb.com/docs/manual/core/write-operations-atomicity/ (a change of one document is atomic).
import type { Credential, CredentialStore, Hold } from '@gimble/core';
import type { Collection } from 'mongodb';
import { z } from 'zod';

const Options = z.record(z.string(), z.json());

/** A record as the collection has it. */
export interface CredentialDocument {
  readonly _id: string;
  readonly type: string;
  readonly secret: string;
  /** JSON as text, because MongoDB gives a meaning to some names of fields. */
  readonly options: string;
  readonly dueAt: string | null;
  readonly heldUntil: string | null;
  readonly version: number;
}

const recordOf = ({ _id, type, secret, options, dueAt, version }: CredentialDocument): Credential => ({
  id: _id,
  type,
  secret,
  options: Options.parse(JSON.parse(options)),
  dueAt,
  version,
});

/** Finds one record. With `$eq`, an id that is an object by mistake is compared and never read as a query. */
const at = (id: string) => ({ _id: { $eq: id } });

const isFree = (now: string) => ({ $or: [{ heldUntil: null }, { heldUntil: { $lte: now } }] });

const holding = (holdUntil: string) => ({ $set: { heldUntil: holdUntil }, $inc: { version: 1 } });

/** Takes the records that are due one after another, because MongoDB changes one document in a step. */
async function takeDue(documents: Collection<CredentialDocument>, { now, holdUntil }: Hold, limit: number) {
  const taken: Credential[] = [];
  const due = { dueAt: { $lte: now }, ...isFree(now) };
  while (taken.length < limit) {
    const options = { sort: { dueAt: 1 }, returnDocument: 'after' } as const;
    const next = await documents.findOneAndUpdate(due, holding(holdUntil), options);
    if (next === null) break;
    taken.push(recordOf(next));
  }
  return taken;
}

/** The credentials in the collection. */
export function credentialsIn(documents: () => Collection<CredentialDocument>): CredentialStore {
  return {
    create: async ({ id, options, ...rest }) => {
      const text = JSON.stringify(options);
      await documents().insertOne({ _id: id, ...rest, options: text, heldUntil: null, version: 1 });
    },
    get: async (id) => {
      const found = await documents().findOne(at(id));
      return found === null ? undefined : recordOf(found);
    },
    update: async (id, version, { secret, options, dueAt }) => {
      const changes = {
        ...(secret !== undefined && { secret }),
        ...(options !== undefined && { options: JSON.stringify(options) }),
        ...(dueAt !== undefined && { dueAt }),
      };
      const change = { $set: { ...changes, heldUntil: null }, $inc: { version: 1 } };
      return (await documents().updateOne({ ...at(id), version }, change)).matchedCount === 1;
    },
    delete: async (id) => (await documents().deleteOne(at(id))).deletedCount === 1,
    claim: async (id, { now, holdUntil }) => {
      const free = { ...at(id), ...isFree(now) };
      const held = await documents().findOneAndUpdate(free, holding(holdUntil), { returnDocument: 'after' });
      return held === null ? undefined : recordOf(held);
    },
    claimDue: async ({ limit, ...hold }) => takeDue(documents(), hold, limit),
  };
}
