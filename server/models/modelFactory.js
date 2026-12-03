import mongoose from 'mongoose';
import { localStore, isUsingMongo } from '../config/db.js';
import { isSupabaseProjectsEnabled, listSupabaseProjects, insertSupabaseProject, saveSupabaseProject, removeSupabaseProject } from '../config/supabaseProjects.js';

const modelCollections = new Map();
const localLocks = new Map();
const plain = value => value == null ? value : JSON.parse(JSON.stringify(value));

export function createModel(name, schemaDefinition, collectionKey) {
  modelCollections.set(name, collectionKey);
  // Both storage adapters return plain JSON records to controllers.
  const mongooseSchema = new mongoose.Schema(schemaDefinition, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  });

  let MongooseModel;
  try {
    MongooseModel = mongoose.model(name, mongooseSchema);
  } catch (e) {
    MongooseModel = mongoose.models[name];
  }

  // 2. Base Local Model Wrapper that mirrors Mongoose API perfectly
  class LocalQuery {
    constructor(collection, filter = {}) {
      this.collection = collection;
      this.filter = filter;
      this._sort = null;
      this._limit = null;
      this._skip = null;
      this._populateFields = [];
      this._single = false;
    }

    sort(sortSpec) {
      this._sort = sortSpec;
      return this;
    }

    limit(n) {
      this._limit = n;
      return this;
    }

    skip(n) {
      this._skip = n;
      return this;
    }

    populate(path, select) {
      this._populateFields.push({ path, select });
      return this;
    }

    async exec() {
      const source = typeof this.collection === 'function' ? await this.collection() : this.collection;
      let results = source.filter(item => matchFilter(item, this.filter));

      // Sorting
      if (this._sort) {
        if (typeof this._sort === 'string') {
          const parts = this._sort.split(' ');
          parts.forEach(part => {
            const desc = part.startsWith('-');
            const field = desc ? part.substring(1) : part;
            results.sort((a, b) => {
              if (a[field] < b[field]) return desc ? 1 : -1;
              if (a[field] > b[field]) return desc ? -1 : 1;
              return 0;
            });
          });
        } else if (typeof this._sort === 'object') {
          for (const [key, dir] of Object.entries(this._sort)) {
            const desc = dir === -1 || dir === 'desc';
            results.sort((a, b) => {
              const valA = a[key] ?? '';
              const valB = b[key] ?? '';
              if (valA < valB) return desc ? 1 : -1;
              if (valA > valB) return desc ? -1 : 1;
              return 0;
            });
          }
        }
      }

      if (this._skip) {
        results = results.slice(this._skip);
      }
      if (this._limit) {
        results = results.slice(0, this._limit);
      }

      // Deep clone to prevent mutation
      results = JSON.parse(JSON.stringify(results));

      // Handle populate
      if (this._populateFields.length > 0) {
        for (const item of results) {
          for (const pop of this._populateFields) {
            const schemaPath = mongooseSchema.path(pop.path);
            const ref = schemaPath?.options?.ref || schemaPath?.caster?.options?.ref;
            if (!ref || !modelCollections.has(ref)) continue;
            const populateAt = async (node, segments) => {
              if (Array.isArray(node)) return Promise.all(node.map(child => populateAt(child, segments)));
              if (!node) return;
              const [key, ...rest] = segments;
              if (rest.length) return populateAt(node[key], rest);
              const resolve = async value => {
                const id = value?._id || value;
                let found = localStore.getCollection(modelCollections.get(ref)).find(doc => doc._id === id);
                if (!found && isUsingMongo && mongoose.models[ref]) found = await mongoose.models[ref].findById(id).lean();
                if (!found) return null;
                let result = { ...found };
                if (pop.select) {
                  const fields = pop.select.split(' ').filter(Boolean);
                  result = Object.fromEntries(Object.entries(result).filter(([key]) => key === '_id' || fields.includes(key)));
                }
                delete result.password;
                delete result.firebaseUid;
                delete result.emailCanonical;
                delete result.resetPasswordToken;
                delete result.resetPasswordExpires;
                return result;
              };
              node[key] = Array.isArray(node[key]) ? await Promise.all(node[key].map(resolve)) : await resolve(node[key]);
            };
            await populateAt(item, pop.path.split('.'));
          }
        }
      }

      return this._single ? (results[0] || null) : results;
    }

    then(resolve, reject) {
      return this.exec().then(resolve, reject);
    }
  }

  function matchFilter(item, filter) {
    if (!filter || Object.keys(filter).length === 0) return true;

    for (const [key, rule] of Object.entries(filter)) {
      if (key === '$or' && Array.isArray(rule)) {
        const matchesOr = rule.some(subFilter => matchFilter(item, subFilter));
        if (!matchesOr) return false;
        continue;
      }

      if (key === '$and' && Array.isArray(rule)) {
        const matchesAnd = rule.every(subFilter => matchFilter(item, subFilter));
        if (!matchesAnd) return false;
        continue;
      }

      const itemVal = item[key];

      if (rule && typeof rule === 'object' && !Array.isArray(rule)) {
        if (rule.$exists !== undefined) {
          const exists = itemVal !== undefined;
          if (exists !== rule.$exists) return false;
          continue;
        }
        if (rule.$regex) {
          const flags = rule.$options || '';
          const reg = new RegExp(rule.$regex, flags);
          if (!reg.test(String(itemVal || ''))) return false;
          continue;
        }
        if (rule.$in && Array.isArray(rule.$in)) {
          if (Array.isArray(itemVal)) {
            const hasAny = rule.$in.some(v => itemVal.includes(v));
            if (!hasAny) return false;
          } else if (!rule.$in.includes(itemVal)) {
            return false;
          }
          continue;
        }
        if (rule.$ne !== undefined) {
          if (itemVal === rule.$ne) return false;
          continue;
        }
        if (rule.$gte !== undefined) {
          if (itemVal < rule.$gte) return false;
        }
        if (rule.$lte !== undefined) {
          if (itemVal > rule.$lte) return false;
        }
        continue;
      }

      if (Array.isArray(itemVal) && !Array.isArray(rule)) {
        if (!itemVal.includes(rule)) return false;
      } else if (itemVal !== rule) {
        return false;
      }
    }
    return true;
  }

  const LocalModel = {
    async compareAndUpdate(id, revision, update) {
      const lockKey = `${name}:${id}`;
      const previous = localLocks.get(lockKey) || Promise.resolve();
      const operation = previous.catch(() => {}).then(async () => {
        const current = await this.findById(id);
        if (!current || (current.revision || 0) !== revision) return null;
        return this.findByIdAndUpdate(id,{ ...update,revision:revision+1 });
      });
      localLocks.set(lockKey,operation);
      try { return await operation; } finally { if (localLocks.get(lockKey) === operation) localLocks.delete(lockKey); }
    },
    find(filter = {}) {
      const coll = name === 'Project' && isSupabaseProjectsEnabled()
        ? listSupabaseProjects
        : localStore.getCollection(collectionKey);
      return new LocalQuery(coll, filter);
    },

    findOne(filter = {}) {
      const query = this.find(filter).limit(1);
      query._single = true;
      return query;
    },

    findById(id) {
      return this.findOne({ _id: id });
    },

    async create(docData) {
      if (name === 'Project' && isSupabaseProjectsEnabled()) {
        const now = new Date().toISOString();
        const document = new MongooseModel({ ...docData, createdAt: docData.createdAt || now, updatedAt: now });
        await document.validate();
        return insertSupabaseProject(plain(document));
      }
      const coll = localStore.getCollection(collectionKey);
      const now = new Date().toISOString();
      const document = new MongooseModel({ ...docData, createdAt: docData.createdAt || now, updatedAt: now });
      await document.validate();
      const doc = plain(document);
      for (const [field, schemaPath] of Object.entries(mongooseSchema.paths)) {
        if (schemaPath.options.unique && coll.some(item => item[field] === doc[field])) {
          const error = new Error(`Duplicate ${field}`);
          error.code = 11000;
          throw error;
        }
      }
      coll.unshift(doc);
      localStore.save();
      return JSON.parse(JSON.stringify(doc));
    },

    async insertMany(docs) {
      const inserted = [];
      for (const d of docs) {
        const item = await this.create(d);
        inserted.push(item);
      }
      return inserted;
    },

    async findByIdAndUpdate(id, update, options = { new: true }) {
      if (name === 'Project' && isSupabaseProjectsEnabled()) {
        const current = await listSupabaseProjects().then(items => items.find(item => String(item._id) === String(id)));
        if (!current) return null;
        let data = { ...current, ...(update.$set || Object.fromEntries(Object.entries(update).filter(([key]) => !key.startsWith('$')))) };
        if (update.$push) for (const [key, value] of Object.entries(update.$push)) data[key] = [...(data[key] || []), value];
        if (update.$addToSet) for (const [key, value] of Object.entries(update.$addToSet)) if (!(data[key] || []).includes(value)) data[key] = [...(data[key] || []), value];
        if (update.$pull) for (const [key, value] of Object.entries(update.$pull)) data[key] = (data[key] || []).filter(item => item !== value && item?._id !== value);
        if (update.$inc) for (const [key, value] of Object.entries(update.$inc)) data[key] = (data[key] || 0) + value;
        data.updatedAt = new Date().toISOString();
        const document = new MongooseModel(data);
        await document.validate();
        const saved = await saveSupabaseProject(plain(document));
        return options.new === false ? current : saved;
      }
      const coll = localStore.getCollection(collectionKey);
      const index = coll.findIndex(item => item._id === id || item.id === id);
      if (index === -1) return null;

      const current = coll[index];
      let updatedData = { ...current };

      if (update.$set) {
        updatedData = { ...updatedData, ...update.$set };
      } else {
        updatedData = { ...updatedData, ...Object.fromEntries(Object.entries(update).filter(([key]) => !key.startsWith('$'))) };
      }

      if (update.$push) {
        for (const [key, value] of Object.entries(update.$push)) {
          updatedData[key] = [...(updatedData[key] || []), value];
        }
      }

      if (update.$addToSet) {
        for (const [arrKey, val] of Object.entries(update.$addToSet)) {
          if (!Array.isArray(updatedData[arrKey])) updatedData[arrKey] = [];
          if (!updatedData[arrKey].includes(val)) {
            updatedData[arrKey].push(val);
          }
        }
      }

      if (update.$pull) {
        for (const [arrKey, val] of Object.entries(update.$pull)) {
          if (Array.isArray(updatedData[arrKey])) {
            updatedData[arrKey] = updatedData[arrKey].filter(v => v !== val && (v._id ? v._id !== val : true));
          }
        }
      }

      if (update.$inc) {
        for (const [numKey, val] of Object.entries(update.$inc)) {
          updatedData[numKey] = (updatedData[numKey] || 0) + val;
        }
      }

      updatedData.updatedAt = new Date().toISOString();
      const document = new MongooseModel(updatedData);
      await document.validate();
      updatedData = plain(document);
      coll[index] = updatedData;
      localStore.save();
      return JSON.parse(JSON.stringify(options.new ? updatedData : current));
    },

    async findByIdAndDelete(id) {
      if (name === 'Project' && isSupabaseProjectsEnabled()) return removeSupabaseProject(id);
      const coll = localStore.getCollection(collectionKey);
      const index = coll.findIndex(item => item._id === id || item.id === id);
      if (index === -1) return null;
      const removed = coll.splice(index, 1)[0];
      localStore.save();
      return removed;
    },

    async deleteMany(filter = {}) {
      if (name === 'Project' && isSupabaseProjectsEnabled()) {
        const matches = (await listSupabaseProjects()).filter(item => matchFilter(item, filter));
        for (const item of matches) await removeSupabaseProject(item._id);
        return { deletedCount: matches.length };
      }
      const coll = localStore.getCollection(collectionKey);
      let count = 0;
      for (let i = coll.length - 1; i >= 0; i--) {
        if (matchFilter(coll[i], filter)) {
          coll.splice(i, 1);
          count++;
        }
      }
      localStore.save();
      return { deletedCount: count };
    },

    async countDocuments(filter = {}) {
      const items = await this.find(filter).exec();
      return items.length;
    }
  };

  // Bind real statics to the real model: Mongoose internally calls other statics
  // and constructs documents using `this`. A proxy can break those operations.
  return Object.fromEntries(Object.keys(LocalModel).map(method => [method, (...args) => {
    if (!isUsingMongo || (name === 'Project' && isSupabaseProjectsEnabled())) return LocalModel[method](...args);
    if (method === 'compareAndUpdate') {
      const [id,revision,update] = args;
      return MongooseModel.findOneAndUpdate({ _id:id,$or:[{ revision },...(revision === 0 ? [{ revision:{ $exists:false } }] : [])] },{ $set:{ ...update,revision:revision+1 } },{ new:true,runValidators:true }).lean().transform(plain);
    }
    if (method === 'findByIdAndUpdate') {
      args[2] = { new: true, ...args[2], runValidators: true };
    }
    const result = MongooseModel[method](...args);
    if (result && typeof result.lean === 'function') return result.lean().transform(plain);
    return Promise.resolve(result).then(plain);
  }]));
}
