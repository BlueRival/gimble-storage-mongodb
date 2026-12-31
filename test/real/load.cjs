const { MongodbStorage } = require('@gimble/storage-mongodb');

const storage = new MongodbStorage({ url: 'mongodb://nobody@db.invalid/none' });
if (typeof storage.credentials().claim !== 'function') throw new Error('The storage has no claim function.');
console.log('Loaded with require.');
