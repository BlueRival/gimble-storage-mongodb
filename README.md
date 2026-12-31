# @gimble/storage-mongodb

<img src="https://bluerival.com/oss/gimble/_assets/_mascot/icon_center_300.png" alt="The gimble gibbon" width="180" align="right">

[![Release](https://github.com/BlueRival/gimble-storage-mongodb/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/gimble-storage-mongodb/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/gimble-storage-mongodb/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/gimble-storage-mongodb)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_gimble-storage-mongodb&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_gimble-storage-mongodb)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/gimble-storage-mongodb/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/gimble-storage-mongodb)
[![Socket Badge](https://badge.socket.dev/npm/package/@gimble/storage-mongodb)](https://badge.socket.dev/npm/package/@gimble/storage-mongodb)

**Keeps the CRM connections of [gimble](https://github.com/BlueRival/gimble) in a MongoDB database.**

[Documentation](https://bluerival.com/oss/gimble/storage-mongodb) &middot; [Change log](https://github.com/BlueRival/gimble-storage-mongodb/blob/main/CHANGELOG.md)

A customer connects a CRM once and expects it to stay connected: after a deploy, on every server, months later. gimble
puts one interface in front of many CRM systems and renews those sign-ins. This package keeps them in the
[MongoDB](https://www.mongodb.com) database you already run. gimble encrypts them first, so the collection holds no
readable token.

## Setup

```sh
npm install @gimble/core @gimble/storage-mongodb
```

```js
import { createCore } from '@gimble/core';
import { MongodbStorage } from '@gimble/storage-mongodb';

const core = createCore({
  encryptionKey,
  transport,
  connectors,
  storage: new MongodbStorage({ url: 'mongodb://user:password@db.example.com:27017/app' }),
});
await core.start();
```

[The README of gimble](https://github.com/BlueRival/gimble/blob/main/README.md#createcore) says what the other settings
are.

| Option        | What it is                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `url`         | The address of the database. Options of the connection, such as TLS, go into it: [the documentation of MongoDB](https://www.mongodb.com/docs/manual/reference/connection-string-options/) has them. Name the database in it, because MongoDB uses `test` without a name. |
| `tablePrefix` | What the names of the collections start with. It is `gimble_` unless you give another.                                                                                                                                                                                   |

- `core.start()` connects and makes the collection `gimble_credentials` when it is not there. Any number of processes can do
  so at the same time. The role `readWrite` is enough.
- `core.stop()` closes the connections.
- Every process that uses the same database shares the work: a sign-in is renewed by one of them at a time. No
  transaction is open while a CRM answers.
- It is tested on MongoDB 7.0, 8.0 and 9.0.

Home page: https://bluerival.com/oss/gimble/storage-mongodb

## License

Apache License 2.0. If you need a different license, write to oss@bluerival.com and we will discuss the details.

See [LICENSE](https://github.com/BlueRival/gimble-storage-mongodb/blob/main/LICENSE) and [NOTICE](https://github.com/BlueRival/gimble-storage-mongodb/blob/main/NOTICE).
