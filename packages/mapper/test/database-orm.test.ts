// group: BRM-DEDEKTOR
// D-08 (Prisma), D-09 (SQLAlchemy), D-10 (Alembic), D-11 (Django) and D-12 (Drizzle), docs/10 §6.3:
// tables named as the database knows them (`table:` + the name in lower case), their columns, keys,
// references and indexes, and the code names that stand for them (`models`). Two fragments each
// that make tables and one that must make none; Alembic revisions applied in chain order, not file
// order. Expected values are worked out by hand from the fragments below.
import type { Confidence, MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { django } from '../src/detectors/database/django.ts';
import { drizzle } from '../src/detectors/database/drizzle.ts';
import { sqlalchemy } from '../src/detectors/database/sqlalchemy.ts';
import type { Detector, ScanContext } from '../src/detectors/detector.ts';
import { withTree } from '../src/grammar/parsers.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const byId = (a: MapNode, b: MapNode) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const tables = (map: ProjectMap) => map.nodes.filter((n) => n.kind === 'table').sort(byId);
const lines = (...l: string[]) => `${l.join('\n')}\n`;

interface Ref {
  table: string;
  column?: string;
}
interface Col {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  references?: Ref;
}
const col = (name: string, type: string, nullable: boolean, primaryKey = false, references?: Ref): Col =>
  references ? { name, type, nullable, primaryKey, references } : { name, type, nullable, primaryKey };

/** The node of a table one file defines once. */
function table(t: {
  key: string;
  title: string;
  path: string;
  line: number;
  excerpt: string;
  source: 'prisma' | 'sqlalchemy' | 'alembic' | 'django' | 'drizzle';
  columns: Col[];
  indexes?: Array<{ name?: string; columns: string[]; unique: boolean }>;
  models?: string[];
  provider?: string;
  rls?: 'enabled' | 'disabled' | 'unknown';
  policies?: unknown[];
  confidence?: Confidence;
}): MapNode {
  return {
    id: `table:${t.key}`,
    kind: 'table',
    layer: 'data',
    title: t.title,
    path: t.path,
    line: t.line,
    facts: {
      columns: t.columns,
      indexes: t.indexes ?? [],
      rls: t.rls ?? 'unknown',
      policies: t.policies ?? [],
      source: t.source,
      definedIn: [{ path: t.path, line: t.line, source: t.source }],
      models: t.models ?? [],
      mismatches: [],
      ...(t.provider ? { provider: t.provider } : {}),
    },
    evidence: [{ path: t.path, line: t.line, excerpt: t.excerpt }],
    confidence: t.confidence ?? 'certain',
  };
}

const MANAGE = lines('import sys', '', 'if __name__ == "__main__":', '    sys.exit(0)');

describe('[BRM-DEDEKTOR] D-08 Prisma', () => {
  it('models, @id, @unique, @map, @@map, @relation and @@index; a relation field is not a column', async () => {
    const map = await scan({
      'prisma/schema.prisma': lines(
        'datasource db {',
        '  provider = "postgresql"',
        '  url      = env("DATABASE_URL")',
        '}',
        '',
        'model User {',
        '  id        Int      @id @default(autoincrement())',
        '  email     String   @unique',
        '  name      String?',
        '  createdAt DateTime @default(now()) @map("created_at")',
        '  posts     Post[]',
        '',
        '  @@map("users")',
        '}',
        '',
        'model Post {',
        '  id       Int      @id @default(autoincrement())',
        '  title    String',
        '  authorId Int      @map("author_id")',
        '  author   User     @relation(fields: [authorId], references: [id])',
        '  tags     String[]',
        '',
        '  @@index([authorId, title], map: "post_author_title")',
        '}',
      ),
    });
    expect(tables(map)).toEqual([
      // No `@@map`: the model's name in lower case.
      table({
        key: 'post',
        title: 'Post',
        path: 'prisma/schema.prisma',
        line: 16,
        excerpt: 'model Post {',
        source: 'prisma',
        columns: [
          col('id', 'Int', false, true),
          col('title', 'String', false),
          col('author_id', 'Int', false, false, { table: 'users', column: 'id' }),
          col('tags', 'String[]', false),
        ],
        indexes: [{ name: 'post_author_title', columns: ['author_id', 'title'], unique: false }],
        models: ['Post'],
        provider: 'postgresql',
      }),
      table({
        key: 'users',
        title: 'users',
        path: 'prisma/schema.prisma',
        line: 6,
        excerpt: 'model User {',
        source: 'prisma',
        columns: [
          col('id', 'Int', false, true),
          col('email', 'String', false),
          col('name', 'String', true),
          col('created_at', 'DateTime', false),
        ],
        indexes: [{ columns: ['email'], unique: true }],
        models: ['User'],
        provider: 'postgresql',
      }),
    ]);
  });

  it('a schema in several files: enums are column types, @@schema names the table, public is dropped', async () => {
    const map = await scan({
      'prisma/schema/base.prisma': lines(
        'datasource db {',
        '  provider = "cockroachdb"',
        '  schemas  = ["public", "auth"]',
        '}',
        '',
        'enum Role {',
        '  ADMIN',
        '  MEMBER',
        '',
        '  @@schema("public")',
        '}',
      ),
      'prisma/schema/account.prisma': lines(
        'model Account {',
        '  id     String  @id @default(uuid())',
        '  role   Role    @default(MEMBER)',
        '  teamId String? @map("team_id")',
        '  team   Team?   @relation(fields: [teamId], references: [id])',
        '',
        '  @@unique([id, role], map: "account_role")',
        '  @@schema("public")',
        '}',
        '',
        'model Team {',
        '  id       String    @id',
        '  accounts Account[]',
        '',
        '  @@schema("auth")',
        '}',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'account',
        title: 'Account',
        path: 'prisma/schema/account.prisma',
        line: 1,
        excerpt: 'model Account {',
        source: 'prisma',
        columns: [
          col('id', 'String', false, true),
          col('role', 'Role', false),
          col('team_id', 'String', true, false, { table: 'auth.team', column: 'id' }),
        ],
        indexes: [{ name: 'account_role', columns: ['id', 'role'], unique: true }],
        models: ['Account'],
        provider: 'cockroachdb',
      }),
      table({
        key: 'auth.team',
        title: 'auth.Team',
        path: 'prisma/schema/account.prisma',
        line: 11,
        excerpt: 'model Team {',
        source: 'prisma',
        columns: [col('id', 'String', false, true)],
        models: ['Team'],
        provider: 'cockroachdb',
      }),
    ]);
  });

  it('a generator, a commented-out model and a view are no tables', async () => {
    const map = await scan({
      'prisma/schema.prisma': lines(
        'generator client {',
        '  provider = "prisma-client-js"',
        '}',
        '',
        '// model Old {',
        '//   id Int @id',
        '// }',
        '',
        'view UserInfo {',
        '  id    Int    @unique',
        '  email String',
        '}',
      ),
    });
    expect(map.coverage.detectorsRun).toContain('D-08');
    expect(tables(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] D-09 SQLAlchemy', () => {
  it('2.0 declarative classes: mapped_column, Mapped annotations, a mixin, ForeignKey; relationship is no column', async () => {
    const map = await scan({
      'app/models.py': lines(
        'from typing import Optional',
        '',
        'from sqlalchemy import ForeignKey, String',
        'from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship',
        '',
        '',
        'class Base(DeclarativeBase):',
        '    pass',
        '',
        '',
        'class TimestampMixin:',
        '    created_at: Mapped[str] = mapped_column(String(30))',
        '',
        '',
        'class Author(TimestampMixin, Base):',
        '    __tablename__ = "authors"',
        '',
        '    id: Mapped[int] = mapped_column(primary_key=True)',
        '    email: Mapped[str] = mapped_column(String(120), unique=True)',
        '    nickname: Mapped[Optional[str]]',
        '    books: Mapped[list["Book"]] = relationship(back_populates="author")',
        '',
        '',
        'class Book(Base):',
        '    __tablename__ = "books"',
        '',
        '    id: Mapped[int] = mapped_column(primary_key=True)',
        '    author_id: Mapped[int] = mapped_column(ForeignKey("authors.id"))',
        '    title: Mapped[str] = mapped_column("book_title", String(200))',
        '    author: Mapped["Author"] = relationship(back_populates="books")',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'authors',
        title: 'authors',
        path: 'app/models.py',
        line: 15,
        excerpt: 'class Author(TimestampMixin, Base):',
        source: 'sqlalchemy',
        columns: [
          col('id', 'int', false, true),
          col('email', 'String(120)', false),
          col('nickname', 'str', true),
          // From the mixin, after the class's own columns.
          col('created_at', 'String(30)', false),
        ],
        indexes: [{ columns: ['email'], unique: true }],
        models: ['Author'],
      }),
      table({
        key: 'books',
        title: 'books',
        path: 'app/models.py',
        line: 24,
        excerpt: 'class Book(Base):',
        source: 'sqlalchemy',
        columns: [
          col('id', 'int', false, true),
          col('author_id', 'int', false, false, { table: 'authors', column: 'id' }),
          col('book_title', 'String(200)', false),
        ],
        models: ['Book'],
      }),
    ]);
  });

  it('Flask-SQLAlchemy: db.Model named after the class (likely), __table_args__, and a Core db.Table', async () => {
    const map = await scan({
      'app/db.py': lines(
        'from flask_sqlalchemy import SQLAlchemy',
        '',
        'db = SQLAlchemy()',
        '',
        '',
        'post_tags = db.Table(',
        '    "post_tags",',
        '    db.Column("post_id", db.Integer, db.ForeignKey("blog_post.id"), primary_key=True),',
        '    db.Column("tag", db.String(40), primary_key=True),',
        ')',
        '',
        '',
        'class BlogPost(db.Model):',
        '    id = db.Column(db.Integer, primary_key=True)',
        '    title = db.Column(db.String(80), nullable=False)',
        '    tags = db.relationship("Tag", secondary=post_tags)',
        '',
        '    __table_args__ = (db.UniqueConstraint("title", name="uq_blog_post_title"),)',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'blog_post',
        title: 'blog_post',
        path: 'app/db.py',
        line: 13,
        excerpt: 'class BlogPost(db.Model):',
        source: 'sqlalchemy',
        columns: [col('id', 'Integer', false, true), col('title', 'String(80)', false)],
        indexes: [{ name: 'uq_blog_post_title', columns: ['title'], unique: true }],
        models: ['BlogPost'],
        confidence: 'likely',
      }),
      table({
        key: 'post_tags',
        title: 'post_tags',
        path: 'app/db.py',
        line: 6,
        excerpt: 'post_tags = db.Table(',
        source: 'sqlalchemy',
        columns: [
          col('post_id', 'Integer', false, true, { table: 'blog_post', column: 'id' }),
          col('tag', 'String(40)', false, true),
        ],
        models: ['post_tags'],
      }),
    ]);
  });

  it('pydantic models, a class without a table name and an abstract model are no tables', async () => {
    const map = await scan({
      'app/schemas.py': lines(
        'import sqlalchemy  # noqa: F401',
        'from pydantic import BaseModel',
        '',
        '',
        'class UserIn(BaseModel):',
        '    name: str',
        '    email: str',
        '',
        '',
        'class Placeholder:',
        '    __tablename__ = None',
        '    count = 0',
        '',
        '',
        'class Stamped(db.Model):',
        '    __abstract__ = True',
        '    created = db.Column(db.DateTime)',
      ),
    });
    expect(map.coverage.detectorsRun).toContain('D-09');
    expect(tables(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] D-10 Alembic', () => {
  const head = (revision: string, down: string) => [
    'import sqlalchemy as sa',
    'from alembic import op',
    '',
    `revision = "${revision}"`,
    `down_revision = ${down}`,
    '',
    '',
  ];

  it('revisions are applied in the order of their chain, not of their file names', async () => {
    const map = await scan({
      // In name order this revision would come first and change a table not yet created.
      'alembic/versions/aaa_add_phone.py': lines(
        ...head('b2', '"a1"'),
        'def upgrade():',
        '    op.add_column("users", sa.Column("phone", sa.String(20)))',
        '    op.alter_column("users", "email", new_column_name="email_address", type_=sa.String(length=120))',
        '',
        '',
        'def downgrade():',
        '    op.alter_column("users", "email_address", new_column_name="email")',
        '    op.drop_column("users", "phone")',
      ),
      'alembic/versions/mmm_drop_legacy.py': lines(
        ...head('c3', '"b2"'),
        'def upgrade():',
        '    op.drop_table("legacy")',
        '    with op.batch_alter_table("users") as batch_op:',
        '        batch_op.drop_column("phone")',
        '',
        '',
        'def downgrade():',
        '    pass',
      ),
      'alembic/versions/zzz_initial.py': lines(
        ...head('a1', 'None'),
        'def upgrade():',
        '    # the first tables',
        '    op.create_table(',
        '        "users",',
        '        sa.Column("id", sa.Integer(), primary_key=True),',
        '        sa.Column("email", sa.String(length=80), nullable=False),',
        '    )',
        '    op.create_table("legacy", sa.Column("id", sa.Integer(), primary_key=True))',
        '    op.create_index(op.f("ix_users_email"), "users", ["email"], unique=True)',
        '',
        '',
        'def downgrade():',
        '    op.drop_index(op.f("ix_users_email"), table_name="users")',
        '    op.drop_table("legacy")',
        '    op.drop_table("users")',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'users',
        title: 'users',
        path: 'alembic/versions/zzz_initial.py',
        line: 10,
        excerpt: 'op.create_table(',
        source: 'alembic',
        columns: [col('id', 'Integer', false, true), col('email_address', 'String(length=120)', false)],
        // The index follows the column's new name.
        indexes: [{ name: 'ix_users_email', columns: ['email_address'], unique: true }],
      }),
    ]);
  });

  it('constraints of create_table, and row level security and a policy run by op.execute', async () => {
    const path = 'migrations/versions/0001_orders.py';
    const map = await scan({
      [path]: lines(
        ...head('0001', 'None'),
        'def upgrade() -> None:',
        '    op.create_table("customers", sa.Column("id", sa.Integer(), primary_key=True), schema="public")',
        '    op.create_table(',
        '        "orders",',
        '        sa.Column("id", sa.BigInteger(), nullable=False),',
        '        sa.Column("customer_id", sa.Integer(), nullable=False),',
        '        sa.Column("note", sa.Text()),',
        '        sa.PrimaryKeyConstraint("id"),',
        '        sa.ForeignKeyConstraint(["customer_id"], ["public.customers.id"], ondelete="CASCADE"),',
        '    )',
        '    op.execute("ALTER TABLE orders ENABLE ROW LEVEL SECURITY")',
        '    op.execute("CREATE POLICY orders_owner ON orders FOR SELECT TO app_user USING (customer_id = app_customer())")',
      ),
    });
    expect(tables(map)).toEqual([
      // Row level security is used, so the schema is PostgreSQL's: never enabled here means off.
      table({
        key: 'customers',
        title: 'customers',
        path,
        line: 9,
        excerpt: 'op.create_table("customers", sa.Column("id", sa.Integer(), primary_key=True), schema="public")',
        source: 'alembic',
        columns: [col('id', 'Integer', false, true)],
        rls: 'disabled',
      }),
      table({
        key: 'orders',
        title: 'orders',
        path,
        line: 10,
        excerpt: 'op.create_table(',
        source: 'alembic',
        columns: [
          col('id', 'BigInteger', false, true),
          col('customer_id', 'Integer', false, false, { table: 'customers', column: 'id' }),
          col('note', 'Text', true),
        ],
        rls: 'enabled',
        policies: [
          {
            name: 'orders_owner',
            command: 'SELECT',
            roles: ['app_user'],
            using: 'customer_id = app_customer()',
            path,
            line: 19,
          },
        ],
      }),
    ]);
  });

  it('tables created in downgrade() or outside versions/ are no tables', async () => {
    const map = await scan({
      'alembic/versions/d4_restore.py': lines(
        ...head('d4', 'None'),
        'def upgrade():',
        '    pass',
        '',
        '',
        'def downgrade():',
        '    op.create_table("restored", sa.Column("id", sa.Integer(), primary_key=True))',
      ),
      'alembic/helpers.py': lines(
        ...head('x9', 'None'),
        'def upgrade():',
        '    op.create_table("outside", sa.Column("id", sa.Integer(), primary_key=True))',
      ),
    });
    expect(map.coverage.detectorsRun).toContain('D-10');
    expect(tables(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] D-11 Django', () => {
  it('<app>_<model> names, an implicit id, abstract bases, keys as <field>_id, Meta.db_table and indexes', async () => {
    const map = await scan({
      'manage.py': MANAGE,
      'blog/models.py': lines(
        'from django.conf import settings',
        'from django.db import models',
        '',
        '',
        'class TimeStamped(models.Model):',
        '    created = models.DateTimeField(auto_now_add=True)',
        '',
        '    class Meta:',
        '        abstract = True',
        '',
        '',
        'class Category(TimeStamped):',
        '    name = models.CharField(max_length=50, unique=True)',
        '',
        '',
        'class Post(TimeStamped):',
        '    title = models.CharField(max_length=200, db_index=True)',
        '    category = models.ForeignKey(Category, null=True, on_delete=models.SET_NULL)',
        '    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)',
        '    tags = models.ManyToManyField("Tag", blank=True)',
        '',
        '    class Meta:',
        '        db_table = "blog_posts"',
        '        indexes = [models.Index(fields=["-created", "title"], name="post_recent")]',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'blog_category',
        title: 'blog_category',
        path: 'blog/models.py',
        line: 12,
        excerpt: 'class Category(TimeStamped):',
        source: 'django',
        columns: [
          col('id', 'AutoField', false, true),
          col('created', 'DateTimeField', false),
          col('name', 'CharField', false),
        ],
        indexes: [{ columns: ['name'], unique: true }],
        models: ['Category'],
      }),
      table({
        key: 'blog_posts',
        title: 'blog_posts',
        path: 'blog/models.py',
        line: 16,
        excerpt: 'class Post(TimeStamped):',
        source: 'django',
        columns: [
          col('id', 'AutoField', false, true),
          col('created', 'DateTimeField', false),
          col('title', 'CharField', false),
          col('category_id', 'ForeignKey', true, false, { table: 'blog_category', column: 'id' }),
          // No AUTH_USER_MODEL in the settings: Django's own user table.
          col('author_id', 'ForeignKey', false, false, { table: 'auth_user', column: 'id' }),
        ],
        indexes: [
          { columns: ['title'], unique: false },
          { columns: ['category_id'], unique: false },
          { columns: ['author_id'], unique: false },
          { name: 'post_recent', columns: ['created', 'title'], unique: false },
        ],
        models: ['Post'],
      }),
    ]);
  });

  it('a models package, AUTH_USER_MODEL from settings, unique_together and multi-table inheritance', async () => {
    const path = 'accounts/models/member.py';
    const map = await scan({
      'manage.py': MANAGE,
      'config/settings.py': lines('INSTALLED_APPS = ["accounts"]', 'AUTH_USER_MODEL = "accounts.Member"'),
      'accounts/models/__init__.py': lines('from .member import Member, Place, Restaurant'),
      [path]: lines(
        'from django.conf import settings',
        'from django.contrib.auth.models import AbstractUser',
        'from django.db import models',
        '',
        '',
        'class Member(AbstractUser):',
        '    code = models.CharField(primary_key=True, max_length=20)',
        '',
        '',
        'class Place(models.Model):',
        '    name = models.CharField(max_length=80)',
        '    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)',
        '',
        '    class Meta:',
        '        unique_together = ("name", "owner")',
        '',
        '',
        'class Restaurant(Place):',
        '    serves_pizza = models.BooleanField(default=False)',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'accounts_member',
        title: 'accounts_member',
        path,
        line: 6,
        excerpt: 'class Member(AbstractUser):',
        source: 'django',
        columns: [col('code', 'CharField', false, true)],
        models: ['Member'],
      }),
      table({
        key: 'accounts_place',
        title: 'accounts_place',
        path,
        line: 10,
        excerpt: 'class Place(models.Model):',
        source: 'django',
        columns: [
          col('id', 'AutoField', false, true),
          col('name', 'CharField', false),
          col('owner_id', 'ForeignKey', false, false, { table: 'accounts_member', column: 'code' }),
        ],
        indexes: [
          { columns: ['owner_id'], unique: false },
          { columns: ['name', 'owner_id'], unique: true },
        ],
        models: ['Place'],
      }),
      table({
        key: 'accounts_restaurant',
        title: 'accounts_restaurant',
        path,
        line: 18,
        excerpt: 'class Restaurant(Place):',
        source: 'django',
        columns: [
          col('place_ptr_id', 'OneToOneField', false, true, { table: 'accounts_place', column: 'id' }),
          col('serves_pizza', 'BooleanField', false),
        ],
        models: ['Restaurant'],
      }),
    ]);
  });

  it('an abstract model, a manager and a model outside models files are no tables', async () => {
    const map = await scan({
      'manage.py': MANAGE,
      'shop/models.py': lines(
        'from django.db import models',
        '',
        '',
        'class Base(models.Model):',
        '    created = models.DateTimeField()',
        '',
        '    class Meta:',
        '        abstract = True',
        '',
        '',
        'class PublishedManager(models.Manager):',
        '    def get_queryset(self):',
        '        return super().get_queryset().filter(published=True)',
      ),
      'shop/views.py': lines(
        'from django.db import models',
        '',
        '',
        'class NotRead(models.Model):',
        '    name = models.CharField(max_length=10)',
      ),
    });
    expect(map.coverage.detectorsRun).toContain('D-11');
    expect(tables(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] D-12 Drizzle', () => {
  it('pgTable columns as builder chains, references(), and the indexes of the third argument', async () => {
    const path = 'src/db/schema.ts';
    const map = await scan({
      [path]: lines(
        "import { index, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';",
        '',
        'export const users = pgTable(',
        "  'users',",
        '  {',
        "    id: serial('id').primaryKey(),",
        "    email: varchar('email', { length: 256 }).notNull(),",
        "    bio: text('bio'),",
        '  },',
        "  (t) => [uniqueIndex('users_email_idx').on(t.email)],",
        ');',
        '',
        "export const posts = pgTable('posts', {",
        '  id: serial().primaryKey(),',
        "  authorId: integer('author_id')",
        '    .notNull()',
        '    .references(() => users.id),',
        "  createdAt: timestamp('created_at'),",
        "}, (t) => ({ byAuthor: index('posts_author_idx').on(t.authorId) }));",
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'posts',
        title: 'posts',
        path,
        line: 13,
        excerpt: "export const posts = pgTable('posts', {",
        source: 'drizzle',
        columns: [
          // A builder without a name takes its key.
          col('id', 'serial', false, true),
          col('author_id', 'integer', false, false, { table: 'users', column: 'id' }),
          col('created_at', 'timestamp', true),
        ],
        indexes: [{ name: 'posts_author_idx', columns: ['author_id'], unique: false }],
        models: ['posts'],
        provider: 'postgresql',
      }),
      table({
        key: 'users',
        title: 'users',
        path,
        line: 3,
        excerpt: 'export const users = pgTable(',
        source: 'drizzle',
        columns: [col('id', 'serial', false, true), col('email', 'varchar', false), col('bio', 'text', true)],
        indexes: [{ name: 'users_email_idx', columns: ['email'], unique: true }],
        models: ['users'],
        provider: 'postgresql',
      }),
    ]);
  });

  it('sqliteTable with a column callback, a composite primary key and a reference to another file', async () => {
    const map = await scan({
      'src/db/accounts.ts': lines(
        "import { sqliteTable } from 'drizzle-orm/sqlite-core';",
        '',
        "export const accounts = sqliteTable('accounts', (t) => ({",
        '  id: t.integer().primaryKey({ autoIncrement: true }),',
        '  handle: t.text().notNull().unique(),',
        "  displayName: t.text('display_name'),",
        '}));',
      ),
      'src/db/follows.ts': lines(
        "import { foreignKey, integer, primaryKey, sqliteTable } from 'drizzle-orm/sqlite-core';",
        "import { accounts } from './accounts';",
        '',
        'export const follows = sqliteTable(',
        "  'follows',",
        '  {',
        "    followerId: integer('follower_id')",
        '      .notNull()',
        '      .references(() => accounts.id),',
        "    followeeId: integer('followee_id').notNull(),",
        '  },',
        '  (t) => [',
        '    primaryKey({ columns: [t.followerId, t.followeeId] }),',
        "    foreignKey({ columns: [t.followeeId], foreignColumns: [accounts.id], name: 'follows_followee_fk' }),",
        '  ],',
        ');',
      ),
    });
    expect(tables(map)).toEqual([
      table({
        key: 'accounts',
        title: 'accounts',
        path: 'src/db/accounts.ts',
        line: 3,
        excerpt: "export const accounts = sqliteTable('accounts', (t) => ({",
        source: 'drizzle',
        columns: [col('id', 'integer', false, true), col('handle', 'text', false), col('display_name', 'text', true)],
        indexes: [{ columns: ['handle'], unique: true }],
        models: ['accounts'],
        provider: 'sqlite',
      }),
      table({
        key: 'follows',
        title: 'follows',
        path: 'src/db/follows.ts',
        line: 4,
        excerpt: 'export const follows = sqliteTable(',
        source: 'drizzle',
        columns: [
          col('follower_id', 'integer', false, true, { table: 'accounts', column: 'id' }),
          col('followee_id', 'integer', false, true, { table: 'accounts', column: 'id' }),
        ],
        models: ['follows'],
        provider: 'sqlite',
      }),
    ]);
  });

  it('queries, and a pgTable of a file that does not use Drizzle, are no tables', async () => {
    const map = await scan({
      'src/routes/users.ts': lines(
        "import { eq } from 'drizzle-orm';",
        "import { db } from '../db';",
        "import { users } from '../db/schema';",
        '',
        'export const byId = (id: number) => db.select().from(users).where(eq(users.id, id));',
      ),
      'src/fake.ts': lines(
        'const pgTable = (name: string, columns: Record<string, number>) => ({ name, columns });',
        "export const notATable = pgTable('fake', { id: 1 });",
      ),
    });
    expect(map.coverage.detectorsRun).toContain('D-12');
    expect(tables(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] model readers on hostile code', () => {
  const ctx: ScanContext = { files: [], stacks: [], packageManagers: {}, projectDirs: [''] };
  /** One detector on one file, `finalize` included: the time and the tables. */
  async function run(d: Detector, rel: string, text: string): Promise<{ ms: number; found: MapNode[] }> {
    const python = rel.endsWith('.py');
    const t0 = performance.now();
    const parsed = await withTree(python ? 'python' : 'typescript', text, (root) =>
      d.detect({ rel, lang: python ? 'python' : 'typescript', text, root }, ctx),
    );
    const all = parsed?.value ?? [];
    const out = d.finalize ? d.finalize(all, ctx) : all;
    const ms = performance.now() - t0;
    return { ms, found: out.flatMap((f) => (f.type === 'node' && f.node.kind === 'table' ? [f.node] : [])) };
  }
  const names = (n: MapNode | undefined): string[] =>
    ((n?.facts.columns ?? []) as Array<{ name: string }>).map((c) => c.name);

  it('inheritance cycles and lattices, a class too wide and a builder chain too long are read in bounded time', async () => {
    // Django: two models that inherit each other, and 40 levels of abstract bases, each with two parents.
    const lattice: string[] = ['from django.db import models', ''];
    lattice.push('class A(B):', '    x = models.IntegerField()', 'class B(A):', '    y = models.IntegerField()');
    for (const s of ['a', 'b'])
      lattice.push(
        `class L0${s}(models.Model):`,
        `    f0${s} = models.IntegerField()`,
        '    class Meta:',
        '        abstract = True',
      );
    for (let i = 1; i < 40; i++)
      for (const s of ['a', 'b'])
        lattice.push(
          `class L${i}${s}(L${i - 1}a, L${i - 1}b):`,
          `    f${i}${s} = models.IntegerField()`,
          '    class Meta:',
          '        abstract = True',
        );
    lattice.push('class Leaf(L39a, L39b):', '    name = models.CharField(max_length=10)');
    const dj = await run(django, 'big/models.py', lines(...lattice));
    expect(dj.ms).toBeLessThan(3000);
    const ids = dj.found.map((n) => n.id);
    expect(ids).not.toContain('table:big_a');
    expect(ids).not.toContain('table:big_b');
    const leaf = names(dj.found.find((n) => n.id === 'table:big_leaf'));
    expect(leaf[0]).toBe('id');
    expect(leaf[leaf.length - 1]).toBe('name');

    // SQLAlchemy: mixins that inherit each other and a table of 3000 columns, of which 2000 are kept.
    const wide = ['from sqlalchemy import Column, Integer', 'from sqlalchemy.orm import declarative_base', ''];
    wide.push(
      'Base = declarative_base()',
      'class M0(M1):',
      '    a = Column(Integer)',
      'class M1(M0):',
      '    b = Column(Integer)',
    );
    wide.push('class Wide(M0, Base):', '    __tablename__ = "wide"');
    for (let i = 0; i < 3000; i++) wide.push(`    c${i} = Column(Integer)`);
    const sa = await run(sqlalchemy, 'big/sa.py', lines(...wide));
    expect(sa.ms).toBeLessThan(3000);
    expect(sa.found.map((n) => n.id)).toEqual(['table:wide']);
    const cols = names(sa.found[0]);
    expect([cols.length, cols[0], cols[cols.length - 1]]).toEqual([2000, 'c0', 'c1999']);

    // Drizzle: a builder chain of 500 calls, and 2000 tables each pointing at the next.
    const dz = ["import { integer, pgTable, serial } from 'drizzle-orm/pg-core';"];
    dz.push(
      `export const chained = pgTable('chained', { id: serial('id'), deep: integer('deep')${'.notNull()'.repeat(500)} });`,
    );
    for (let i = 0; i < 2000; i++)
      dz.push(
        `export const t${i} = pgTable('t${i}', { id: serial('id'), next: integer('next').references(() => t${i + 1}.id) });`,
      );
    const dr = await run(drizzle, 'big/schema.ts', lines(...dz));
    expect(dr.ms).toBeLessThan(3000);
    expect(dr.found).toHaveLength(2001);
    expect(names(dr.found.find((n) => n.id === 'table:chained'))).toEqual(['id']);
    const t0 = dr.found.find((n) => n.id === 'table:t0');
    expect(t0?.facts.columns).toEqual([
      { name: 'id', type: 'serial', nullable: false, primaryKey: false },
      { name: 'next', type: 'integer', nullable: true, primaryKey: false, references: { table: 't1', column: 'id' } },
    ]);
  });
});
