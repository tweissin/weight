export class FakeTimestamp {
  constructor(ms) {
    this._ms = ms;
  }

  static fromMillis(ms) {
    return new FakeTimestamp(ms);
  }

  static fromDate(d) {
    return new FakeTimestamp(d.getTime());
  }

  toMillis() {
    return this._ms;
  }

  toDate() {
    return new Date(this._ms);
  }

  toISOString() {
    return new Date(this._ms).toISOString();
  }
}

function cloneValue(val) {
  if (val instanceof FakeTimestamp) return FakeTimestamp.fromMillis(val.toMillis());
  if (val instanceof Date) return new Date(val.getTime());
  if (Array.isArray(val)) return val.map(cloneValue);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cloneValue(v);
    }
    return out;
  }
  return val;
}

class FakeDocSnapshot {
  constructor(id, data) {
    this.id = id;
    this._data = data === undefined ? undefined : cloneValue(data);
    this.exists = data !== undefined;
  }

  data() {
    return this._data === undefined ? undefined : cloneValue(this._data);
  }
}

class FakeDocRef {
  constructor(db, collectionName, id) {
    this._db = db;
    this.collectionName = collectionName;
    this.id = id;
    this.path = `${collectionName}/${id}`;
  }

  async get() {
    const data = this._db._getRaw(this.collectionName, this.id);
    return new FakeDocSnapshot(this.id, data);
  }
}

class FakeQuery {
  constructor(db, collectionName, filters = [], orderBys = [], limitCount = null) {
    this._db = db;
    this.collectionName = collectionName;
    this.filters = filters;
    this.orderBys = orderBys;
    this.limitCount = limitCount;
  }

  where(field, op, value) {
    return new FakeQuery(
      this._db,
      this.collectionName,
      [...this.filters, { field, op, value }],
      this.orderBys,
      this.limitCount,
    );
  }

  orderBy(field, direction = 'asc') {
    return new FakeQuery(
      this._db,
      this.collectionName,
      this.filters,
      [...this.orderBys, { field, direction }],
      this.limitCount,
    );
  }

  limit(n) {
    return new FakeQuery(this._db, this.collectionName, this.filters, this.orderBys, n);
  }

  async get() {
    const map = this._db._collections.get(this.collectionName) || new Map();
    let docs = [];
    for (const [id, data] of map.entries()) {
      let match = true;
      for (const f of this.filters) {
        const v = data[f.field];
        if (f.op === '==' && v !== f.value) match = false;
        else if (f.op === '>' && !(v > f.value)) match = false;
        else if (f.op === '>=' && !(v >= f.value)) match = false;
        else if (f.op === '<=' && !(v <= f.value)) match = false;
        if (!match) break;
      }
      if (match) {
        docs.push(new FakeDocSnapshot(id, data));
      }
    }

    for (const ob of [...this.orderBys].reverse()) {
      docs.sort((a, b) => {
        const av = a.data()[ob.field];
        const bv = b.data()[ob.field];
        if (av === bv) return 0;
        const cmp = av < bv ? -1 : 1;
        return ob.direction === 'desc' ? -cmp : cmp;
      });
    }

    if (this.limitCount !== null) {
      docs = docs.slice(0, this.limitCount);
    }

    return { docs, size: docs.length, empty: docs.length === 0 };
  }
}

export class FakeFirestore {
  constructor() {
    this._collections = new Map();
    this._versions = new Map();
    this._collectionVersions = new Map();
    this._idSeq = 1;
  }

  _getCol(name) {
    if (!this._collections.has(name)) this._collections.set(name, new Map());
    return this._collections.get(name);
  }

  _getRaw(col, id) {
    const map = this._collections.get(col);
    return map ? map.get(id) : undefined;
  }

  _getVersion(path) {
    return this._versions.get(path) || 0;
  }

  _getCollectionVersion(col) {
    return this._collectionVersions.get(col) || 0;
  }

  _setRaw(col, id, data) {
    this._getCol(col).set(id, cloneValue(data));
    const path = `${col}/${id}`;
    this._versions.set(path, this._getVersion(path) + 1);
    this._collectionVersions.set(col, this._getCollectionVersion(col) + 1);
  }

  _deleteRaw(col, id) {
    const map = this._collections.get(col);
    if (map) map.delete(id);
    const path = `${col}/${id}`;
    this._versions.set(path, this._getVersion(path) + 1);
    this._collectionVersions.set(col, this._getCollectionVersion(col) + 1);
  }

  collection(name) {
    const db = this;
    return {
      doc(id) {
        const actualId = id || `doc_${String(db._idSeq++).padStart(6, '0')}`;
        return new FakeDocRef(db, name, actualId);
      },
      where(field, op, value) {
        return new FakeQuery(db, name, [{ field, op, value }]);
      },
      orderBy(field, direction = 'asc') {
        return new FakeQuery(db, name, [], [{ field, direction }]);
      },
      limit(n) {
        return new FakeQuery(db, name, [], [], n);
      },
      async get() {
        return new FakeQuery(db, name).get();
      },
    };
  }

  async runTransaction(fn) {
    const maxAttempts = 10;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const readVersions = new Map();
      const readColVersions = new Map();
      const writes = [];
      let hasWritten = false;

      const tx = {
        async get(refOrQuery) {
          if (hasWritten) {
            throw new Error('Firestore transactions require all reads to be executed before all writes.');
          }
          // Yield to event loop so concurrent test calls interleave realistically.
          await Promise.resolve();
          if (refOrQuery instanceof FakeQuery) {
            if (!readColVersions.has(refOrQuery.collectionName)) {
              readColVersions.set(refOrQuery.collectionName, refOrQuery._db._getCollectionVersion(refOrQuery.collectionName));
            }
            return refOrQuery.get();
          }
          const ver = refOrQuery._db._getVersion(refOrQuery.path);
          if (!readVersions.has(refOrQuery.path)) {
            readVersions.set(refOrQuery.path, ver);
          }
          return new FakeDocSnapshot(refOrQuery.id, refOrQuery._db._getRaw(refOrQuery.collectionName, refOrQuery.id));
        },
        set(ref, data) {
          hasWritten = true;
          writes.push({ op: 'set', ref, data: cloneValue(data) });
        },
        update(ref, data) {
          hasWritten = true;
          writes.push({ op: 'update', ref, data: cloneValue(data) });
        },
      };

      const result = await fn(tx);

      // Optimistic conflict detection on commit.
      let conflicted = false;
      for (const [path, expectedVer] of readVersions.entries()) {
        if (this._getVersion(path) !== expectedVer) {
          conflicted = true;
          break;
        }
      }
      if (!conflicted) {
        for (const [col, expectedColVer] of readColVersions.entries()) {
          if (this._getCollectionVersion(col) !== expectedColVer) {
            conflicted = true;
            break;
          }
        }
      }
      if (conflicted) {
        continue;
      }

      for (const w of writes) {
        if (w.op === 'set') {
          this._setRaw(w.ref.collectionName, w.ref.id, w.data);
        } else if (w.op === 'update') {
          const cur = this._getRaw(w.ref.collectionName, w.ref.id);
          if (cur === undefined) throw new Error(`Doc not found on update: ${w.ref.path}`);
          this._setRaw(w.ref.collectionName, w.ref.id, { ...cur, ...w.data });
        }
      }
      return result;
    }
    throw new Error('Transaction exceeded max retry attempts');
  }

  seed(col, id, data) {
    this._setRaw(col, id, data);
  }

  getDocData(col, id) {
    const raw = this._getRaw(col, id);
    return raw === undefined ? undefined : cloneValue(raw);
  }

  listDocs(col) {
    const map = this._collections.get(col) || new Map();
    return Array.from(map.entries()).map(([id, data]) => ({ id, ...cloneValue(data) }));
  }

  deleteDoc(col, id) {
    this._deleteRaw(col, id);
  }
}

export function createMockReqRes({ method = 'GET', url = '/', headers = {}, rawBody = undefined, body = undefined } = {}) {
  const resHeaders = {};
  let statusCode = 200;
  let sentBody = '';
  const res = {
    setHeader(k, v) {
      resHeaders[k.toLowerCase()] = String(v);
    },
    getHeader(k) {
      return resHeaders[k.toLowerCase()];
    },
    status(code) {
      statusCode = code;
      return res;
    },
    send(payload) {
      sentBody = payload;
      return res;
    },
  };

  let actualRawBody = rawBody;
  if (actualRawBody === undefined && body !== undefined) {
    actualRawBody = Buffer.from(JSON.stringify(body), 'utf8');
  }

  const req = {
    method,
    originalUrl: url,
    url,
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    rawBody: actualRawBody,
  };

  return {
    req,
    res,
    result: () => ({
      status: statusCode,
      headers: resHeaders,
      text: sentBody,
      json: sentBody ? JSON.parse(sentBody) : null,
    }),
  };
}
