'use strict';

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const logger = require('../utils/logger');
const { DatabaseError } = require('../utils/errors');

const DEFAULT_DB_NAME = 'blockforge_studio';
const COLLECTIONS = [
  'users',
  'sessions',
  'projects',
  'project_files',
  'file_backups',
  'project_versions',
  'textures',
  'models',
  'ai_history',
  'export_history',
  'build_jobs'
];

function extractDbNameFromUri(uri) {
  try {
    const parsed = new URL(uri);
    const pathname = (parsed.pathname || '').replace(/^\/+/, '').split('/')[0];
    return pathname || DEFAULT_DB_NAME;
  } catch {
    return DEFAULT_DB_NAME;
  }
}

function validateMongoUri(uri) {
  if (typeof uri !== 'string' || !uri.trim()) {
    throw new DatabaseError('DB is empty or missing.');
  }
  const trimmed = uri.trim();
  if (!/^mongodb(\+srv)?:\/\//i.test(trimmed)) {
    throw new DatabaseError('DB must start with mongodb:// or mongodb+srv://.');
  }
  return trimmed;
}

function matchesQuery(doc, query = {}) {
  for (const [key, cond] of Object.entries(query)) {
    const val = key.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), doc);
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !(cond instanceof RegExp)) {
      if ('$in' in cond) {
        if (!Array.isArray(cond.$in) || !cond.$in.includes(val)) return false;
      }
      if ('$ne' in cond) {
        if (val === cond.$ne) return false;
      }
      if ('$gt' in cond && !(val > cond.$gt)) return false;
      if ('$gte' in cond && !(val >= cond.$gte)) return false;
      if ('$lt' in cond && !(val < cond.$lt)) return false;
      if ('$lte' in cond && !(val <= cond.$lte)) return false;
      if ('$regex' in cond) {
        const re = cond.$regex instanceof RegExp ? cond.$regex : new RegExp(cond.$regex, cond.$options || '');
        if (!re.test(String(val ?? ''))) return false;
      }
      continue;
    }
    if (cond instanceof RegExp) {
      if (!cond.test(String(val ?? ''))) return false;
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function applyUpdate(doc, update = {}) {
  if (update.$set) {
    for (const [k, v] of Object.entries(update.$set)) {
      const parts = k.split('.');
      let cur = doc;
      for (let i = 0; i < parts.length - 1; i += 1) {
        if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') {
          cur[parts[i]] = {};
        }
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = v;
    }
  }
  if (update.$unset) {
    for (const k of Object.keys(update.$unset)) {
      delete doc[k];
    }
  }
  if (update.$inc) {
    for (const [k, v] of Object.entries(update.$inc)) {
      doc[k] = (Number(doc[k]) || 0) + Number(v);
    }
  }
  if (update.$push) {
    for (const [k, v] of Object.entries(update.$push)) {
      if (!Array.isArray(doc[k])) doc[k] = [];
      doc[k].push(v);
    }
  }
  return doc;
}

function deepClone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function createLocalCursor(items) {
  let result = items.slice();
  const cursor = {
    sort(spec = {}) {
      const entries = Object.entries(spec);
      result.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field];
          const bv = b[field];
          if (av === bv) continue;
          if (av == null) return 1;
          if (bv == null) return -1;
          const cmp = av < bv ? -1 : 1;
          return dir < 0 ? -cmp : cmp;
        }
        return 0;
      });
      return cursor;
    },
    skip(n) {
      result = result.slice(Math.max(0, n));
      return cursor;
    },
    limit(n) {
      if (n > 0) result = result.slice(0, n);
      return cursor;
    },
    project(proj = {}) {
      const includeKeys = Object.entries(proj).filter(([, v]) => v === 1).map(([k]) => k);
      const excludeKeys = Object.entries(proj).filter(([, v]) => v === 0).map(([k]) => k);
      if (includeKeys.length > 0) {
        result = result.map((doc) => {
          const out = {};
          for (const k of includeKeys) {
            if (k in doc) out[k] = doc[k];
          }
          if (proj._id !== 0 && '_id' in doc) out._id = doc._id;
          return out;
        });
      } else if (excludeKeys.length > 0) {
        result = result.map((doc) => {
          const out = { ...doc };
          for (const k of excludeKeys) delete out[k];
          return out;
        });
      }
      return cursor;
    },
    async toArray() {
      return result.map(deepClone);
    }
  };
  return cursor;
}

class LocalCollection {
  constructor(store, name) {
    this.store = store;
    this.name = name;
  }

  _rows() {
    if (!Array.isArray(this.store.data[this.name])) {
      this.store.data[this.name] = [];
    }
    return this.store.data[this.name];
  }

  async findOne(query = {}, options = {}) {
    let rows = this._rows().filter((d) => matchesQuery(d, query));
    if (options.sort) {
      rows = await createLocalCursor(rows).sort(options.sort).toArray();
    }
    const found = rows[0];
    if (!found) return null;
    if (options.projection) {
      return (await createLocalCursor([found]).project(options.projection).toArray())[0] || null;
    }
    return deepClone(found);
  }

  find(query = {}) {
    const matched = this._rows().filter((d) => matchesQuery(d, query));
    return createLocalCursor(matched);
  }

  async insertOne(doc) {
    const copy = deepClone(doc);
    if (!copy._id) {
      copy._id = require('crypto').randomUUID();
    }
    this._rows().push(copy);
    this.store.schedulePersist();
    return { acknowledged: true, insertedId: copy._id };
  }

  async insertMany(docs) {
    const ids = [];
    for (const doc of docs) {
      const res = await this.insertOne(doc);
      ids.push(res.insertedId);
    }
    return { acknowledged: true, insertedCount: ids.length, insertedIds: ids };
  }

  async updateOne(query, update, options = {}) {
    const rows = this._rows();
    const idx = rows.findIndex((d) => matchesQuery(d, query));
    if (idx === -1) {
      if (options.upsert) {
        const base = {};
        for (const [k, v] of Object.entries(query)) {
          if (typeof v !== 'object' || v === null) base[k] = v;
        }
        applyUpdate(base, update);
        if (update.$setOnInsert) {
          Object.assign(base, deepClone(update.$setOnInsert));
        }
        const res = await this.insertOne(base);
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedId: res.insertedId };
      }
      return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
    }
    applyUpdate(rows[idx], update);
    this.store.schedulePersist();
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
  }

  async deleteOne(query) {
    const rows = this._rows();
    const idx = rows.findIndex((d) => matchesQuery(d, query));
    if (idx === -1) return { acknowledged: true, deletedCount: 0 };
    rows.splice(idx, 1);
    this.store.schedulePersist();
    return { acknowledged: true, deletedCount: 1 };
  }

  async deleteMany(query = {}) {
    const rows = this._rows();
    const before = rows.length;
    this.store.data[this.name] = rows.filter((d) => !matchesQuery(d, query));
    const deletedCount = before - this.store.data[this.name].length;
    if (deletedCount > 0) this.store.schedulePersist();
    return { acknowledged: true, deletedCount };
  }

  async countDocuments(query = {}) {
    return this._rows().filter((d) => matchesQuery(d, query)).length;
  }

  async createIndex() {
    return 'local_index';
  }
}

class LocalStore {
  constructor(filePath = null) {
    this.filePath = filePath;
    this.data = {};
    this._saveTimer = null;
    for (const col of COLLECTIONS) this.data[col] = [];
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        for (const col of COLLECTIONS) {
          this.data[col] = Array.isArray(parsed[col]) ? parsed[col] : [];
        }
      } catch (err) {
        logger.warn('Could not read local preview store, starting fresh.', { error: err.message });
      }
    }
  }

  collection(name) {
    return new LocalCollection(this, name);
  }

  schedulePersist() {
    if (!this.filePath) return;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flushSync();
    }, 60);
  }

  flushSync() {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      logger.error('Failed to persist local preview store.', { error: err.message });
    }
  }
}

class DatabaseManager {
  constructor() {
    this.client = null;
    this.db = null;
    this.mode = 'uninitialized';
    this.dbName = DEFAULT_DB_NAME;
    this.lastError = null;
    this.localStore = null;
  }

  async connect(options = {}) {
    const uri = options.uri !== undefined ? options.uri : process.env.DB;
    const allowLocalFallback = options.allowLocalFallback !== false;

    if (uri && String(uri).trim()) {
      const cleanUri = validateMongoUri(uri);
      this.dbName = extractDbNameFromUri(cleanUri);
      try {
        this.client = new MongoClient(cleanUri, {
          serverSelectionTimeoutMS: 8000,
          connectTimeoutMS: 8000,
          maxPoolSize: 10
        });
        await this.client.connect();
        this.db = this.client.db(this.dbName);
        await this.db.command({ ping: 1 });
        await this.ensureIndexes();
        this.mode = 'mongodb';
        this.lastError = null;
        logger.info(`Connected to MongoDB database "${this.dbName}".`);
        return this.getStatus();
      } catch (err) {
        this.lastError = logger.redactSecrets(err.message);
        this.mode = 'error';
        logger.error('MongoDB connection failed.', { error: this.lastError });
        if (this.client) {
          try { await this.client.close(); } catch {}
          this.client = null;
        }
        throw new DatabaseError(`Failed to connect to MongoDB: ${this.lastError}`);
      }
    }

    if (!allowLocalFallback) {
      this.mode = 'error';
      this.lastError = 'DB environment variable is required.';
      throw new DatabaseError(this.lastError);
    }

    const storePath = options.localStorePath !== undefined
      ? options.localStorePath
      : path.resolve(process.cwd(), 'data', 'local-store.json');
    this.localStore = new LocalStore(storePath);
    this.db = this.localStore;
    this.mode = 'local_preview';
    this.dbName = 'local_preview';
    this.lastError = null;
    logger.warn('DB is not set. Running with local JSON store under ./data/local-store.json. Set DB for MongoDB persistence.');
    return this.getStatus();
  }

  useStore(store, mode = 'test_memory') {
    this.db = store;
    this.localStore = store;
    this.mode = mode;
    this.dbName = mode;
    this.lastError = null;
  }

  async ensureIndexes() {
    if (!this.db || this.mode !== 'mongodb') return;
    await Promise.all([
      this.db.collection('users').createIndex({ id: 1 }, { unique: true }),
      this.db.collection('projects').createIndex({ id: 1 }, { unique: true }),
      this.db.collection('projects').createIndex({ ownerId: 1, updatedAt: -1 }),
      this.db.collection('project_files').createIndex({ projectId: 1, path: 1 }, { unique: true }),
      this.db.collection('project_files').createIndex({ projectId: 1, folder: 1 }),
      this.db.collection('file_backups').createIndex({ projectId: 1, path: 1, createdAt: -1 }),
      this.db.collection('project_versions').createIndex({ projectId: 1, version: 1 }, { unique: true }),
      this.db.collection('textures').createIndex({ projectId: 1, id: 1 }, { unique: true }),
      this.db.collection('models').createIndex({ projectId: 1, id: 1 }, { unique: true }),
      this.db.collection('ai_history').createIndex({ projectId: 1, createdAt: -1 }),
      this.db.collection('ai_history').createIndex({ userId: 1, createdAt: -1 }),
      this.db.collection('export_history').createIndex({ projectId: 1, createdAt: -1 }),
      this.db.collection('build_jobs').createIndex({ projectId: 1, createdAt: -1 })
    ]);
  }

  collection(name) {
    if (!this.db) {
      throw new DatabaseError('Database is not connected.');
    }
    if (!COLLECTIONS.includes(name)) {
      throw new DatabaseError(`Unknown collection: ${name}`);
    }
    return this.db.collection(name);
  }

  getStatus() {
    return {
      mode: this.mode,
      connected: this.mode === 'mongodb' || this.mode === 'local_preview' || this.mode === 'test_memory',
      persistentMongo: this.mode === 'mongodb',
      database: this.dbName,
      mongoConfigured: Boolean(process.env.DB && process.env.DB.trim()),
      error: this.lastError
    };
  }

  async close() {
    if (this.localStore) {
      this.localStore.flushSync();
    }
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
    this.db = null;
    this.mode = 'closed';
  }
}

const dbManager = new DatabaseManager();

function createMemoryStore() {
  return new LocalStore(null);
}

module.exports = {
  dbManager,
  validateMongoUri,
  extractDbNameFromUri,
  createMemoryStore,
  COLLECTIONS
};
