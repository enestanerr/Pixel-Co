// The database detectors (docs/10 §6.3): SQL schema and migrations (D-07), Prisma (D-08),
// SQLAlchemy (D-09), Alembic (D-10), Django (D-11), Drizzle (D-12) and Supabase (D-20). Each writes
// `table:<name>` nodes; one table found by several of them is joined by `mergeTable`. D-21 keeps
// what each function does with tables; `dataEdges` turns that into the endpoints' reads and writes.
import type { Detector } from '../detector.ts';
import { alembic } from './alembic.ts';
import { django } from './django.ts';
import { drizzle } from './drizzle.ts';
import { prisma } from './prisma.ts';
import { sqlSchema, supabase } from './sql.ts';
import { sqlalchemy } from './sqlalchemy.ts';
import { dataUses } from './uses.ts';

export const DATABASE_DETECTORS: readonly Detector[] = [
  sqlSchema,
  prisma,
  sqlalchemy,
  alembic,
  django,
  drizzle,
  supabase,
  dataUses,
];

export { dataEdges } from './data-edges.ts';
export { mergeTable, mergeTables } from './model.ts';
export type { FileUses } from './uses.ts';
