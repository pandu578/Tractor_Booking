import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

export type StorageMode = 'mongodb' | 'local';

let currentStorageMode: StorageMode = 'local';

export function setStorageMode(mode: StorageMode): void {
  currentStorageMode = mode;
}

export function getStorageMode(): StorageMode {
  return currentStorageMode;
}

type PlainDoc = Record<string, unknown>;

export interface LocalModelConfig {
  collection: string;
  defaults: () => PlainDoc;
  dateFields: string[];
  refs?: Record<string, string>;
  uniqueChecks?: Array<{
    name: string;
    check: (doc: PlainDoc, other: PlainDoc) => boolean;
  }>;
}

const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const modelConfigs = new Map<string, LocalModelConfig>();
const collections = new Map<string, PlainDoc[]>();
let dbFilePath: string | null = null;
let loaded = false;
let lastDiskMtimeMs = 0;

function resolveWritableDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), '.data'),
    path.resolve('/tmp', 'vts-data'),
  ];

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, `.write-test-${process.pid}`);
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return dir;
    } catch {
      // Try next writable directory
    }
  }
  return path.resolve('/tmp');
}

function reviveDates(doc: PlainDoc, dateFields: string[]): PlainDoc {
  const copy: PlainDoc = { ...doc };
  for (const field of dateFields) {
    const val = copy[field];
    if (typeof val === 'string' && DATE_ISO_REGEX.test(val)) {
      copy[field] = new Date(val);
    }
  }
  return copy;
}

function cloneDoc(doc: PlainDoc, dateFields: string[]): PlainDoc {
  const copy: PlainDoc = {};
  for (const [key, val] of Object.entries(doc)) {
    if (val instanceof Date) {
      copy[key] = new Date(val.getTime());
    } else if (val && typeof val === 'object' && '_bsontype' in val) {
      copy[key] = String(val);
    } else if (Array.isArray(val)) {
      copy[key] = val.map((item) => (item instanceof Date ? new Date(item.getTime()) : item));
    } else {
      copy[key] = val;
    }
  }
  return reviveDates(copy, dateFields);
}

function loadFromDisk(): void {
  if (!dbFilePath) return;
  try {
    if (fs.existsSync(dbFilePath)) {
      const stat = fs.statSync(dbFilePath);
      const raw = fs.readFileSync(dbFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, PlainDoc[]>;
      collections.clear();
      for (const [colName, docs] of Object.entries(parsed)) {
        if (Array.isArray(docs)) {
          const cfg = modelConfigs.get(colName);
          const dateFields = cfg?.dateFields ?? ['createdAt', 'updatedAt'];
          collections.set(
            colName,
            docs.map((d) => reviveDates(d, dateFields))
          );
        }
      }
      lastDiskMtimeMs = stat.mtimeMs;
    }
  } catch (err) {
    console.warn(
      'Starting with fresh local JSON store:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

export function initLocalStore(): void {
  if (loaded) return;
  const dir = resolveWritableDataDir();
  dbFilePath = path.join(dir, 'vts-db.json');
  loadFromDisk();
  loaded = true;
}

function persistLocalStore(): void {
  if (!loaded) initLocalStore();
  if (!dbFilePath) return;

  const snapshot: Record<string, PlainDoc[]> = {};
  for (const [colName, docs] of collections.entries()) {
    snapshot[colName] = docs;
  }

  try {
    const tmpPath = `${dbFilePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, dbFilePath);
    lastDiskMtimeMs = fs.statSync(dbFilePath).mtimeMs;
  } catch (err) {
    console.warn(
      'Unable to persist local store to disk:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

function getCollection(name: string): PlainDoc[] {
  if (!loaded) initLocalStore();
  if (dbFilePath && fs.existsSync(dbFilePath)) {
    try {
      const mtime = fs.statSync(dbFilePath).mtimeMs;
      if (mtime > lastDiskMtimeMs) {
        loadFromDisk();
      }
    } catch {
      // Keep in-memory state if stat fails transiently
    }
  }
  let col = collections.get(name);
  if (!col) {
    col = [];
    collections.set(name, col);
  }
  return col;
}

function normalizeComparable(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof mongoose.Types.ObjectId) return val.toHexString();
  if (typeof val === 'object' && '_bsontype' in (val as Record<string, unknown>)) {
    return String(val);
  }
  return val;
}

function matchesCondition(fieldVal: unknown, condition: unknown): boolean {
  const normVal = normalizeComparable(fieldVal);

  if (condition instanceof RegExp) {
    return typeof normVal === 'string' && condition.test(normVal);
  }

  if (
    condition !== null &&
    typeof condition === 'object' &&
    !(condition instanceof Date) &&
    !(condition instanceof mongoose.Types.ObjectId)
  ) {
    const ops = condition as Record<string, unknown>;
    const keys = Object.keys(ops);
    const hasOperator = keys.some((k) => k.startsWith('$'));
    if (hasOperator) {
      for (const [op, opVal] of Object.entries(ops)) {
        if (op === '$in' && Array.isArray(opVal)) {
          const normalizedList = opVal.map(normalizeComparable);
          if (!normalizedList.includes(normVal)) return false;
        } else if (op === '$ne') {
          if (normVal === normalizeComparable(opVal)) return false;
        } else if (op === '$regex') {
          const flags = typeof ops.$options === 'string' ? ops.$options : '';
          const regex = opVal instanceof RegExp ? opVal : new RegExp(String(opVal), flags);
          if (typeof normVal !== 'string' || !regex.test(normVal)) return false;
        } else if (op === '$options') {
          continue;
        } else if (op === '$gt') {
          if (!(Number(normVal) > Number(opVal))) return false;
        } else if (op === '$gte') {
          if (!(Number(normVal) >= Number(opVal))) return false;
        } else if (op === '$lt') {
          if (!(Number(normVal) < Number(opVal))) return false;
        } else if (op === '$lte') {
          if (!(Number(normVal) <= Number(opVal))) return false;
        }
      }
      return true;
    }
  }

  if (normVal instanceof Date && condition instanceof Date) {
    return normVal.getTime() === condition.getTime();
  }

  return normVal === normalizeComparable(condition);
}

function matchesFilter(doc: PlainDoc, filter: Record<string, unknown> = {}): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(value)) {
      const anyMatch = value.some((sub) =>
        matchesFilter(doc, sub as Record<string, unknown>)
      );
      if (!anyMatch) return false;
      continue;
    }
    if (key === '$and' && Array.isArray(value)) {
      const allMatch = value.every((sub) =>
        matchesFilter(doc, sub as Record<string, unknown>)
      );
      if (!allMatch) return false;
      continue;
    }
    if (!matchesCondition(doc[key], value)) {
      return false;
    }
  }
  return true;
}

function applySelect(doc: PlainDoc, selectSpec: string | null): PlainDoc {
  if (!selectSpec) return doc;
  const tokens = selectSpec
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return doc;

  const exclusions = tokens.filter((t) => t.startsWith('-')).map((t) => t.slice(1));
  const inclusions = tokens.filter((t) => !t.startsWith('-'));

  if (inclusions.length > 0) {
    const result: PlainDoc = {};
    if (!exclusions.includes('_id') && '_id' in doc) {
      result._id = doc._id;
    }
    for (const field of inclusions) {
      if (field in doc) {
        result[field] = doc[field];
      }
    }
    return result;
  }

  const result: PlainDoc = { ...doc };
  for (const field of exclusions) {
    delete result[field];
  }
  return result;
}

function applyPopulate(
  doc: PlainDoc,
  config: LocalModelConfig,
  populates: Array<{ path: string; select?: string }>
): PlainDoc {
  if (populates.length === 0 || !config.refs) return doc;
  const copy: PlainDoc = { ...doc };

  for (const pop of populates) {
    const targetCollectionName = config.refs[pop.path];
    if (!targetCollectionName) continue;
    const rawId = copy[pop.path];
    if (!rawId) {
      copy[pop.path] = null;
      continue;
    }
    const targetId = String(normalizeComparable(rawId));
    const targetConfig = modelConfigs.get(targetCollectionName);
    const targetDocs = getCollection(targetCollectionName);
    const found = targetDocs.find((d) => String(d._id) === targetId);
    if (!found) {
      copy[pop.path] = null;
      continue;
    }
    const clonedTarget = cloneDoc(found, targetConfig?.dateFields ?? ['createdAt', 'updatedAt']);
    copy[pop.path] = applySelect(clonedTarget, pop.select ?? null);
  }

  return copy;
}

function toSortableValue(val: unknown): unknown {
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string' && DATE_ISO_REGEX.test(val)) {
    const ts = Date.parse(val);
    if (!Number.isNaN(ts)) return ts;
  }
  return val;
}

function compareSortValues(a: unknown, b: unknown): number {
  const va = toSortableValue(a);
  const vb = toSortableValue(b);
  if (va === vb) return 0;
  if (va === null || va === undefined) return -1;
  if (vb === null || vb === undefined) return 1;
  if (typeof va === 'number' && typeof vb === 'number') return va - vb;
  return String(va).localeCompare(String(vb));
}

function enforceUniqueConstraints(
  config: LocalModelConfig,
  candidate: PlainDoc,
  excludeId?: string
): void {
  if (!config.uniqueChecks?.length) return;
  const docs = getCollection(config.collection);
  for (const other of docs) {
    if (excludeId && String(other._id) === excludeId) continue;
    for (const rule of config.uniqueChecks) {
      if (rule.check(candidate, other)) {
        const err = new Error(`E11000 duplicate key error on ${rule.name}`) as Error & {
          code: number;
        };
        err.code = 11000;
        throw err;
      }
    }
  }
}

function sanitizeIncomingDoc(input: PlainDoc, config: LocalModelConfig): PlainDoc {
  const out: PlainDoc = { ...config.defaults() };
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if (v instanceof mongoose.Types.ObjectId) {
      out[k] = v.toHexString();
    } else if (v instanceof Date) {
      out[k] = new Date(v.getTime());
    } else {
      out[k] = v;
    }
  }

  if (typeof out.email === 'string') {
    out.email = out.email.trim().toLowerCase();
  }
  if (typeof out.mobile === 'string') {
    out.mobile = out.mobile.trim();
  }
  if (typeof out.name === 'string') {
    out.name = out.name.trim();
  }

  const now = new Date();
  if (!out._id) {
    out._id = new mongoose.Types.ObjectId().toHexString();
  } else {
    out._id = String(normalizeComparable(out._id));
  }
  if (!out.createdAt) out.createdAt = now;
  out.updatedAt = now;
  return reviveDates(out, config.dateFields);
}

function wrapMutableDoc(doc: PlainDoc, config: LocalModelConfig): PlainDoc {
  const copy = cloneDoc(doc, config.dateFields);
  Object.defineProperty(copy, 'save', {
    enumerable: false,
    configurable: true,
    value: async function saveDocument() {
      const docs = getCollection(config.collection);
      const idStr = String(copy._id);
      const idx = docs.findIndex((d) => String(d._id) === idStr);
      const updated: PlainDoc = {};
      for (const [k, v] of Object.entries(copy)) {
        if (k === 'save') continue;
        if (
          config.refs &&
          k in config.refs &&
          v !== null &&
          typeof v === 'object' &&
          '_id' in (v as Record<string, unknown>)
        ) {
          updated[k] = String(normalizeComparable((v as Record<string, unknown>)._id));
        } else {
          updated[k] = v instanceof mongoose.Types.ObjectId ? v.toHexString() : v;
        }
      }
      if (typeof updated.email === 'string') {
        updated.email = updated.email.trim().toLowerCase();
      }
      updated.updatedAt = new Date();
      enforceUniqueConstraints(config, updated, idStr);
      const normalized = reviveDates(updated, config.dateFields);
      if (idx >= 0) {
        docs[idx] = normalized;
      } else {
        docs.push(normalized);
      }
      persistLocalStore();
      Object.assign(copy, cloneDoc(normalized, config.dateFields));
      return copy;
    },
  });
  return copy;
}

class LocalQuery {
  private readonly config: LocalModelConfig;
  private readonly mode: 'many' | 'one';
  private readonly filter: Record<string, unknown>;
  private selectSpec: string | null = null;
  private sortSpec: Record<string, 1 | -1> | null = null;
  private limitNum: number | null = null;
  private isLean = false;
  private populates: Array<{ path: string; select?: string }> = [];

  constructor(config: LocalModelConfig, mode: 'many' | 'one', filter: Record<string, unknown>) {
    this.config = config;
    this.mode = mode;
    this.filter = filter;
  }

  select(spec: string): this {
    this.selectSpec = spec;
    return this;
  }

  sort(spec: Record<string, 1 | -1>): this {
    this.sortSpec = spec;
    return this;
  }

  limit(n: number): this {
    this.limitNum = n;
    return this;
  }

  populate(pathName: string, selectFields?: string): this {
    this.populates.push({ path: pathName, select: selectFields });
    return this;
  }

  lean(): this {
    this.isLean = true;
    return this;
  }

  async exec(): Promise<unknown> {
    const docs = getCollection(this.config.collection);
    let matched = docs.filter((d) => matchesFilter(d, this.filter));

    if (this.sortSpec) {
      const sortEntries = Object.entries(this.sortSpec);
      matched = [...matched].sort((a, b) => {
        for (const [field, dir] of sortEntries) {
          const cmp = compareSortValues(a[field], b[field]);
          if (cmp !== 0) return dir < 0 ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (this.mode === 'one') {
      const first = matched[0];
      if (!first) return null;
      if (this.isLean) {
        const cloned = cloneDoc(first, this.config.dateFields);
        const populated = applyPopulate(cloned, this.config, this.populates);
        return applySelect(populated, this.selectSpec);
      }
      const wrapped = wrapMutableDoc(first, this.config);
      if (this.populates.length > 0) {
        const populated = applyPopulate(wrapped, this.config, this.populates);
        Object.assign(wrapped, populated);
      }
      return wrapped;
    }

    if (typeof this.limitNum === 'number') {
      matched = matched.slice(0, this.limitNum);
    }

    return matched.map((doc) => {
      if (this.isLean) {
        const cloned = cloneDoc(doc, this.config.dateFields);
        const populated = applyPopulate(cloned, this.config, this.populates);
        return applySelect(populated, this.selectSpec);
      }
      const wrapped = wrapMutableDoc(doc, this.config);
      if (this.populates.length > 0) {
        const populated = applyPopulate(wrapped, this.config, this.populates);
        Object.assign(wrapped, populated);
      }
      return wrapped;
    });
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.exec().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
  ): Promise<unknown | TResult> {
    return this.exec().catch(onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<unknown> {
    return this.exec().finally(onfinally);
  }
}

class LocalUpdateQuery {
  private readonly run: () => PlainDoc | null;
  private readonly config: LocalModelConfig;
  private isLean = false;

  constructor(config: LocalModelConfig, run: () => PlainDoc | null) {
    this.config = config;
    this.run = run;
  }

  lean(): this {
    this.isLean = true;
    return this;
  }

  async exec(): Promise<unknown> {
    const result = this.run();
    if (!result) return null;
    if (this.isLean) {
      return cloneDoc(result, this.config.dateFields);
    }
    return wrapMutableDoc(result, this.config);
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.exec().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
  ): Promise<unknown | TResult> {
    return this.exec().catch(onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<unknown> {
    return this.exec().finally(onfinally);
  }
}

function createLocalOperations(config: LocalModelConfig) {
  return {
    find(filter: Record<string, unknown> = {}) {
      return new LocalQuery(config, 'many', filter);
    },

    findOne(filter: Record<string, unknown> = {}) {
      return new LocalQuery(config, 'one', filter);
    },

    findById(id: unknown) {
      if (!id) return new LocalQuery(config, 'one', { _id: '__never__' });
      return new LocalQuery(config, 'one', { _id: String(normalizeComparable(id)) });
    },

    async countDocuments(filter: Record<string, unknown> = {}): Promise<number> {
      const docs = getCollection(config.collection);
      return docs.filter((d) => matchesFilter(d, filter)).length;
    },

    async create(data: PlainDoc) {
      const doc = sanitizeIncomingDoc(data, config);
      enforceUniqueConstraints(config, doc);
      const docs = getCollection(config.collection);
      docs.push(doc);
      persistLocalStore();
      return wrapMutableDoc(doc, config);
    },

    findOneAndUpdate(
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options: { upsert?: boolean; returnDocument?: string } = {}
    ) {
      return new LocalUpdateQuery(config, () => {
        const docs = getCollection(config.collection);
        const idx = docs.findIndex((d) => matchesFilter(d, filter));

        if (idx === -1) {
          if (!options.upsert) return null;
          const insertData: PlainDoc = { ...filter };
          if (update.$setOnInsert && typeof update.$setOnInsert === 'object') {
            Object.assign(insertData, update.$setOnInsert);
          }
          if (update.$set && typeof update.$set === 'object') {
            Object.assign(insertData, update.$set);
          }
          for (const [k, v] of Object.entries(update)) {
            if (!k.startsWith('$')) insertData[k] = v;
          }
          const created = sanitizeIncomingDoc(insertData, config);
          enforceUniqueConstraints(config, created);
          docs.push(created);
          persistLocalStore();
          return created;
        }

        const existing = docs[idx];
        const nextDoc: PlainDoc = { ...existing };
        if (update.$set && typeof update.$set === 'object') {
          Object.assign(nextDoc, update.$set);
        }
        for (const [k, v] of Object.entries(update)) {
          if (!k.startsWith('$')) nextDoc[k] = v;
        }
        nextDoc.updatedAt = new Date();
        enforceUniqueConstraints(config, nextDoc, String(existing._id));
        const normalized = reviveDates(nextDoc, config.dateFields);
        docs[idx] = normalized;
        persistLocalStore();
        return normalized;
      });
    },

    findByIdAndUpdate(
      id: unknown,
      update: Record<string, unknown>,
      options: { upsert?: boolean; returnDocument?: string } = {}
    ) {
      const idStr = String(normalizeComparable(id));
      return this.findOneAndUpdate({ _id: idStr }, update, options);
    },

    async aggregate(pipeline: Array<Record<string, unknown>>): Promise<PlainDoc[]> {
      let rows = getCollection(config.collection).map((d) => cloneDoc(d, config.dateFields));

      for (const stage of pipeline) {
        if (stage.$match && typeof stage.$match === 'object') {
          rows = rows.filter((r) => matchesFilter(r, stage.$match as Record<string, unknown>));
        } else if (stage.$group && typeof stage.$group === 'object') {
          const spec = stage.$group as Record<string, unknown>;
          const groups = new Map<string, PlainDoc>();
          for (const row of rows) {
            const groupKeyVal =
              spec._id === null
                ? null
                : typeof spec._id === 'string' && spec._id.startsWith('$')
                ? row[spec._id.slice(1)]
                : spec._id;
            const keyStr = JSON.stringify(groupKeyVal);
            let acc = groups.get(keyStr);
            if (!acc) {
              acc = { _id: groupKeyVal };
              for (const [outField, expr] of Object.entries(spec)) {
                if (outField === '_id') continue;
                if (expr && typeof expr === 'object' && '$sum' in (expr as Record<string, unknown>)) {
                  acc[outField] = 0;
                }
              }
              groups.set(keyStr, acc);
            }
            for (const [outField, expr] of Object.entries(spec)) {
              if (outField === '_id') continue;
              if (expr && typeof expr === 'object' && '$sum' in (expr as Record<string, unknown>)) {
                const sumTarget = (expr as Record<string, unknown>).$sum;
                let add = 0;
                if (typeof sumTarget === 'number') {
                  add = sumTarget;
                } else if (typeof sumTarget === 'string' && sumTarget.startsWith('$')) {
                  add = Number(row[sumTarget.slice(1)] ?? 0);
                }
                acc[outField] = Number(acc[outField] ?? 0) + (Number.isNaN(add) ? 0 : add);
              }
            }
          }
          rows = Array.from(groups.values());
        }
      }

      return rows;
    },
  };
}

export function createHybridModel<T>(
  mongooseModel: mongoose.Model<T>,
  config: LocalModelConfig
): mongoose.Model<T> {
  modelConfigs.set(config.collection, config);
  const localOps = createLocalOperations(config) as Record<string, unknown>;

  return new Proxy(mongooseModel, {
    get(target, prop, receiver) {
      if (currentStorageMode === 'local' && typeof prop === 'string' && prop in localOps) {
        return localOps[prop];
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}
