// D-11 · Django models (docs/10 §6.3): `class X(models.Model)` in an app's `models.py` or `models/`
// package, its fields, `ForeignKey` and `OneToOneField`, and `Meta` (`db_table`, `abstract`,
// `proxy`, `app_label`, `indexes`, `constraints`, `unique_together`). Django names the table
// `<app>_<model>` in lower case, adds an `id` key when no field is one, and stores a foreign key in
// the column `<field>_id`. Abstract bases give their fields to subclasses, a proxy has no table,
// and a many-to-many field's join table is not shown. `AUTH_USER_MODEL` is read from settings.
import type { Node } from 'web-tree-sitter';
import { baseOf, dirOf } from '../../scan/manifests.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import {
  type ColumnRef,
  carrier,
  direct,
  excerptOf,
  joinTables,
  lineReader,
  MAX_COLUMNS,
  MAX_INDEXES,
  naturalCompare,
  payloads,
  type TableColumn,
  type TableIndex,
  tableName,
  tableNode,
} from './model.ts';
import {
  argsOf,
  assignmentOf,
  bool,
  calleeOf,
  classesOf,
  dotted,
  innerClass,
  items,
  lastPart,
  statements,
  str,
  strings,
} from './py.ts';

const ID = 'D-11';

interface DjField {
  attr: string;
  column: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  unique: boolean;
  index: boolean;
  /** A foreign key's target as written: `app.Model`, `Model`, `self`, or `@user` for the user model. */
  fk?: string;
}

interface DjIndex {
  name?: string;
  fields: string[];
  unique: boolean;
}

interface DjClass {
  name: string;
  bases: string[];
  line: number;
  excerpt: string;
  app: string;
  dbTable?: string;
  abstract: boolean;
  proxy: boolean;
  fields: DjField[];
  indexes: DjIndex[];
}

interface DjFile {
  classes: DjClass[];
  authUserModel?: string;
}

const isModels = (rel: string): boolean => baseOf(rel) === 'models.py' || baseOf(dirOf(rel)) === 'models';
const isSettings = (rel: string): boolean => baseOf(rel) === 'settings.py' || baseOf(dirOf(rel)) === 'settings';
const djangoFiles = (ctx: ScanContext): string[] =>
  ctx.files.filter((f) => f.lang === 'python' && (isModels(f.rel) || isSettings(f.rel))).map((f) => f.rel);

/** The app a models file belongs to: the folder that holds `models.py` or `models/`. */
const appOf = (rel: string): string => baseOf(baseOf(rel) === 'models.py' ? dirOf(rel) : dirOf(dirOf(rel)));

/** Bases that make a class a model: Django's own, and its abstract user models (their fields are Django's, not read). */
const ROOTS = new Set(['models.Model', 'Model', 'django.db.models.Model']);
const USER_ROOTS = new Set(['AbstractUser', 'AbstractBaseUser']);
const isRoot = (base: string): boolean => ROOTS.has(base) || USER_ROOTS.has(lastPart(base));
const NOT_COLUMNS = new Set(['ManyToManyField', 'GenericForeignKey', 'GenericRelation', 'ParentalManyToManyField']);
const KEYS = new Set(['ForeignKey', 'OneToOneField', 'ParentalKey']);
/** The parent link of multi-table inheritance: a one-to-one key that is the table's primary key. */
const PTR = { nullable: false, primaryKey: true, unique: true, index: false } as const;

function fieldOf(attr: string, v: Node | undefined): DjField | undefined {
  if (v?.type !== 'call') return undefined;
  const kind = lastPart(calleeOf(v));
  const key = KEYS.has(kind);
  if (kind === '' || NOT_COLUMNS.has(kind) || (!key && !kind.endsWith('Field'))) return undefined;
  const { positional, keywords } = argsOf(v);
  const primaryKey = bool(keywords.get('primary_key')) === true;
  const field: DjField = {
    attr,
    column: str(keywords.get('db_column')) ?? (key ? `${attr}_id` : attr),
    type: kind,
    nullable: !primaryKey && bool(keywords.get('null')) === true,
    primaryKey,
    unique: bool(keywords.get('unique')) === true || kind === 'OneToOneField',
    // A foreign key has an index unless it says otherwise.
    index: bool(keywords.get('db_index')) ?? (key && kind !== 'OneToOneField'),
  };
  if (key) {
    // `'app.Model'`, `'self'`, `Model`, `settings.AUTH_USER_MODEL`, `get_user_model()`.
    const to = positional[0] ?? keywords.get('to');
    const name = dotted(to);
    const user = name === 'settings.AUTH_USER_MODEL' || lastPart(calleeOf(to)) === 'get_user_model';
    const fk = str(to) ?? (user ? '@user' : name ? lastPart(name) : undefined);
    if (fk !== undefined) field.fk = fk;
  }
  return field;
}

/** `models.Index(fields=['a', '-b'], name='ix')` and `models.UniqueConstraint(fields=[…], name=…)`. */
function metaIndex(x: Node, unique: boolean): DjIndex | undefined {
  const kind = lastPart(calleeOf(x));
  if (kind !== 'Index' && kind !== 'UniqueConstraint') return undefined;
  const { keywords } = argsOf(x);
  const fields = strings(keywords.get('fields'));
  if (!fields || fields.length === 0) return undefined;
  const name = str(keywords.get('name'));
  const ix: DjIndex = {
    fields: fields.map((f) => (f.startsWith('-') ? f.slice(1) : f)),
    unique: unique || kind === 'UniqueConstraint',
  };
  if (name) ix.name = name;
  return ix;
}

/** `unique_together = ('a', 'b')` or `(('a', 'b'), ('c', 'd'))`. */
function together(v: Node | undefined, unique: boolean): DjIndex[] {
  const one = strings(v);
  if (one) return one.length > 0 ? [{ fields: one, unique }] : [];
  const out: DjIndex[] = [];
  for (const x of items(v)) {
    const fields = strings(x);
    if (fields && fields.length > 0) out.push({ fields, unique });
  }
  return out;
}

function readModels(root: Node, text: string, rel: string): DjClass[] {
  const lineOf = lineReader(text);
  const out: DjClass[] = [];
  for (const c of classesOf(root)) {
    const k: DjClass = {
      name: c.name,
      bases: c.bases,
      line: c.line,
      excerpt: excerptOf(lineOf(c.line)),
      app: appOf(rel),
      abstract: false,
      proxy: false,
      fields: [],
      indexes: [],
    };
    const attrs = new Set<string>();
    for (const s of statements(c.body)) {
      const a = assignmentOf(s);
      const f = a ? fieldOf(a.name, a.value) : undefined;
      if (!f || k.fields.length >= MAX_COLUMNS || attrs.has(f.attr)) continue;
      attrs.add(f.attr);
      k.fields.push(f);
    }
    const addIndexes = (list: readonly DjIndex[]): void => {
      for (const ix of list) if (k.indexes.length < MAX_INDEXES) k.indexes.push(ix);
    };
    for (const s of statements(innerClass(c.body, 'Meta') ?? null)) {
      const a = assignmentOf(s);
      if (!a) continue;
      if (a.name === 'db_table') {
        const v = str(a.value);
        if (v) k.dbTable = v;
      } else if (a.name === 'app_label') {
        const v = str(a.value);
        if (v) k.app = v;
      } else if (a.name === 'abstract') k.abstract = bool(a.value) === true;
      else if (a.name === 'proxy') k.proxy = bool(a.value) === true;
      else if (a.name === 'indexes' || a.name === 'constraints')
        addIndexes(items(a.value).flatMap((x) => metaIndex(x, false) ?? []));
      else if (a.name === 'unique_together') addIndexes(together(a.value, true));
      else if (a.name === 'index_together') addIndexes(together(a.value, false));
    }
    out.push(k);
  }
  return out;
}

function readSettings(root: Node): string | undefined {
  for (const s of statements(root)) {
    const a = assignmentOf(s);
    if (a?.name === 'AUTH_USER_MODEL') return str(a.value);
  }
  return undefined;
}

interface Placed {
  c: DjClass;
  rel: string;
}

function finalize(all: Finding[]): Finding[] {
  const files = payloads<DjFile>(all, ID).sort((a, b) => naturalCompare(a.rel, b.rel));
  const user = files.find((f) => typeof f.data.authUserModel === 'string')?.data.authUserModel;
  const placed: Placed[] = files.flatMap((f) =>
    (Array.isArray(f.data.classes) ? f.data.classes : []).map((c) => ({ c, rel: f.rel })),
  );
  const byLabel = new Map<string, Placed>();
  const byName = new Map<string, Placed>();
  for (const p of placed) {
    const label = `${p.c.app}.${p.c.name}`.toLowerCase();
    if (!byLabel.has(label)) byLabel.set(label, p);
    if (!byName.has(p.c.name)) byName.set(p.c.name, p);
  }

  const parentsOf = (p: Placed): Placed[] =>
    p.c.bases.map((b) => byName.get(lastPart(b))).filter((b): b is Placed => b !== undefined && b !== p);
  const modelMemo = new Map<Placed, boolean>();
  const isModel = (p: Placed, depth = 0): boolean => {
    const known = modelMemo.get(p);
    if (known !== undefined) return known;
    if (depth > 16) return false;
    const yes = p.c.bases.some(isRoot) || parentsOf(p).some((b) => isModel(b, depth + 1));
    modelMemo.set(p, yes);
    return yes;
  };
  const concrete = (p: Placed): boolean => isModel(p) && !p.c.abstract && !p.c.proxy;

  const fieldMemo = new Map<Placed, DjField[]>();
  /** Own fields after those of the abstract bases; a concrete parent gives a `<parent>_ptr_id` key. */
  const fieldsOf = (p: Placed, depth = 0): DjField[] => {
    const known = fieldMemo.get(p);
    if (known) return known;
    const out: DjField[] = [];
    if (depth > 16) return out;
    const at = new Map<string, number>();
    const put = (f: DjField, replace: boolean): void => {
      const i = at.get(f.attr);
      if (i !== undefined) {
        if (replace) out[i] = f;
      } else if (out.length < MAX_COLUMNS) {
        at.set(f.attr, out.length);
        out.push(f);
      }
    };
    for (const b of parentsOf(p)) {
      if (b.c.abstract) for (const f of fieldsOf(b, depth + 1)) put(f, false);
      else if (concrete(b)) {
        const attr = `${b.c.name.toLowerCase()}_ptr`;
        const fk = `${b.c.app}.${b.c.name}`;
        put({ attr, column: `${attr}_id`, type: 'OneToOneField', ...PTR, fk }, false);
      }
    }
    for (const f of p.c.fields) put(f, true);
    fieldMemo.set(p, out);
    return out;
  };

  const tableOf = (p: Placed): { key: string; title: string } | undefined =>
    tableName([p.c.dbTable ?? (p.c.app ? `${p.c.app}_${p.c.name.toLowerCase()}` : p.c.name.toLowerCase())]);
  const keyMemo = new Map<Placed, string>();
  const keyColumn = (p: Placed): string => {
    let key = keyMemo.get(p);
    if (key === undefined) {
      key = fieldsOf(p).find((f) => f.primaryKey)?.column ?? 'id';
      keyMemo.set(p, key);
    }
    return key;
  };

  const resolve = (fk: string | undefined, self: Placed): ColumnRef | undefined => {
    if (fk === undefined) return undefined;
    const label = fk === '@user' ? (user ?? 'auth.User') : fk;
    let target: Placed | undefined;
    if (label === 'self') target = self;
    else if (label.includes('.')) target = byLabel.get(label.toLowerCase());
    else target = byLabel.get(`${self.c.app}.${label}`.toLowerCase()) ?? byName.get(label);
    if (target && concrete(target)) {
      const t = tableOf(target);
      return t ? { table: t.key, column: keyColumn(target) } : undefined;
    }
    // A model of another app (Django's own `auth.User`): its table by Django's naming.
    const [app, model] = label.split('.');
    return app && model ? { table: `${app}_${model}`.toLowerCase(), column: 'id' } : undefined;
  };

  const out: Finding[] = [];
  for (const p of placed) {
    if (!concrete(p) || byLabel.get(`${p.c.app}.${p.c.name}`.toLowerCase()) !== p) continue;
    const name = tableOf(p);
    if (!name) continue;
    const fields = fieldsOf(p);
    const columns: TableColumn[] = [];
    const taken = new Set<string>();
    if (!fields.some((f) => f.primaryKey)) {
      columns.push({ name: 'id', type: 'AutoField', nullable: false, primaryKey: true });
      taken.add('id');
    }
    const indexes: TableIndex[] = [];
    for (const f of fields) {
      if (taken.has(f.column.toLowerCase())) continue;
      taken.add(f.column.toLowerCase());
      const col: TableColumn = { name: f.column, type: f.type, nullable: f.nullable, primaryKey: f.primaryKey };
      const ref = resolve(f.fk, p);
      if (ref) col.references = ref;
      columns.push(col);
      if ((f.unique || f.index) && !f.primaryKey) indexes.push({ columns: [f.column], unique: f.unique });
    }
    const columnByAttr = new Map(fields.map((f) => [f.attr, f.column] as const));
    const columnOfField = (attr: string): string => columnByAttr.get(attr) ?? attr;
    for (const ix of p.c.indexes) {
      const index: TableIndex = { columns: ix.fields.map(columnOfField), unique: ix.unique };
      if (ix.name) index.name = ix.name;
      indexes.push(index);
    }
    const node = tableNode({
      key: name.key,
      title: name.title,
      columns,
      indexes,
      rls: 'unknown',
      policies: [],
      definedIn: [{ path: p.rel, line: p.c.line, source: 'django', excerpt: p.c.excerpt }],
      models: [p.c.name],
      confidence: 'certain',
    });
    if (node) out.push({ type: 'node', node });
  }
  return [...direct(all), ...joinTables(out)];
}

export const django: Detector = {
  id: ID,
  title: 'Django models',
  applies: (ctx) => ctx.stacks.some((s) => s.name === 'django') || ctx.files.some((f) => baseOf(f.rel) === 'manage.py'),
  files: djangoFiles,
  detect(file: ParsedFile): Finding[] {
    if (!file.root) return [];
    if (isModels(file.rel)) {
      if (!file.text.includes('Model')) return [];
      const classes = readModels(file.root, file.text, file.rel);
      return classes.length > 0 ? [carrier(ID, file.rel, { classes })] : [];
    }
    if (!file.text.includes('AUTH_USER_MODEL')) return [];
    const model = readSettings(file.root);
    return model ? [carrier(ID, file.rel, { classes: [], authUserModel: model })] : [];
  },
  finalize,
};
