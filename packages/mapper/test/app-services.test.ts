// group: BRM-DEDEKTOR
// D-14 (external services, docs/10 §7.3): a service package imported in TypeScript and in Python
// becomes one `external-service` item, and each importing file a `calls` edge to it at its first
// use, or at the import when nothing imported is called. A type-only import and a re-export count;
// a declarations file, a relative module with a service's name and a name in a comment are no
// service. Expected values by hand.
import type { MapEdge, MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { npmService, pyService } from '../src/detectors/app/services.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const byId = (a: MapNode, b: MapNode) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const services = (map: ProjectMap) => map.nodes.filter((n) => n.kind === 'external-service').sort(byId);
const callEdges = (map: ProjectMap): string[] =>
  map.edges
    .filter((e: MapEdge) => e.kind === 'calls' && e.to.startsWith('external-service:'))
    .map((e) => `${e.from} -> ${e.to} @${e.evidence?.line} ${e.evidence?.excerpt}`)
    .sort();

describe('[BRM-DEDEKTOR] D-14 external services', () => {
  it('TypeScript: the Supabase client is made where createClient is called; a type-only import counts at its line', async () => {
    const map = await scan({
      'src/db.ts': [
        "import { createClient } from '@supabase/supabase-js';",
        "import type { Stripe as StripeType } from 'stripe';",
        '',
        'export const supabase = createClient(url, key);',
        '',
      ].join('\n'),
      'src/pay.ts': [
        "import Stripe from 'npm:stripe@14';",
        "import * as Sentry from '@sentry/node';",
        '',
        'Sentry.init({ dsn: config.dsn });',
        'export const stripe = new Stripe(config.key);',
        '',
      ].join('\n'),
    });
    expect(services(map)).toEqual([
      {
        id: 'external-service:sentry',
        kind: 'external-service',
        layer: 'external',
        title: 'Sentry',
        facts: { service: 'sentry', category: 'monitoring', packages: ['@sentry/node'] },
        evidence: [{ path: 'src/pay.ts', line: 2, excerpt: "import * as Sentry from '@sentry/node';" }],
        confidence: 'certain',
      },
      {
        id: 'external-service:stripe',
        kind: 'external-service',
        layer: 'external',
        title: 'Stripe',
        facts: { service: 'stripe', category: 'payments', packages: ['stripe'] },
        evidence: [
          { path: 'src/db.ts', line: 2, excerpt: "import type { Stripe as StripeType } from 'stripe';" },
          { path: 'src/pay.ts', line: 1, excerpt: "import Stripe from 'npm:stripe@14';" },
        ],
        confidence: 'certain',
      },
      {
        id: 'external-service:supabase',
        kind: 'external-service',
        layer: 'external',
        title: 'Supabase',
        facts: { service: 'supabase', category: 'backend', packages: ['@supabase/supabase-js'] },
        evidence: [{ path: 'src/db.ts', line: 1, excerpt: "import { createClient } from '@supabase/supabase-js';" }],
        confidence: 'certain',
      },
    ]);
    expect(callEdges(map)).toEqual([
      "file:src/db.ts -> external-service:stripe @2 import type { Stripe as StripeType } from 'stripe';",
      'file:src/db.ts -> external-service:supabase @4 export const supabase = createClient(url, key);',
      'file:src/pay.ts -> external-service:sentry @4 Sentry.init({ dsn: config.dsn });',
      'file:src/pay.ts -> external-service:stripe @5 export const stripe = new Stripe(config.key);',
    ]);
  });

  it('Python: a call through the module, a from-import, and an import that nothing calls', async () => {
    const map = await scan({
      'api/billing.py': [
        'import stripe',
        'from supabase import create_client',
        'from google.cloud import storage',
        '',
        'db = create_client(URL, KEY)',
        '',
        'def charge(amount):',
        '    return stripe.PaymentIntent.create(amount=amount, currency="usd")',
        '',
      ].join('\n'),
    });
    expect(services(map).map((n) => [n.id, n.facts, n.evidence])).toEqual([
      [
        'external-service:google-cloud-storage',
        { service: 'google-cloud-storage', category: 'storage', packages: ['google.cloud.storage'] },
        [{ path: 'api/billing.py', line: 3, excerpt: 'from google.cloud import storage' }],
      ],
      [
        'external-service:stripe',
        { service: 'stripe', category: 'payments', packages: ['stripe'] },
        [{ path: 'api/billing.py', line: 1, excerpt: 'import stripe' }],
      ],
      [
        'external-service:supabase',
        { service: 'supabase', category: 'backend', packages: ['supabase'] },
        [{ path: 'api/billing.py', line: 2, excerpt: 'from supabase import create_client' }],
      ],
    ]);
    expect(callEdges(map)).toEqual([
      'file:api/billing.py -> external-service:google-cloud-storage @3 from google.cloud import storage',
      'file:api/billing.py -> external-service:stripe @8 return stripe.PaymentIntent.create(amount=amount, currency="usd")',
      'file:api/billing.py -> external-service:supabase @5 db = create_client(URL, KEY)',
    ]);
  });

  it('one service imported by two files is one item with both packages', async () => {
    const map = await scan({
      'web/src/store.ts': "import { getFirestore } from 'firebase/firestore';\nexport const db = getFirestore();\n",
      'functions/main.py': 'from firebase_admin import firestore\nclient = firestore.client()\n',
    });
    expect(services(map).map((n) => [n.id, n.facts.packages, n.evidence.map((e) => `${e.path}:${e.line}`)])).toEqual([
      ['external-service:firebase', ['firebase', 'firebase_admin'], ['functions/main.py:1', 'web/src/store.ts:1']],
    ]);
    expect(callEdges(map).map((e) => e.split(' @')[0])).toEqual([
      'file:functions/main.py -> external-service:firebase',
      'file:web/src/store.ts -> external-service:firebase',
    ]);
  });

  it('sign-in, data and mail services of docs/10 §7.3, and a module handed on with export … from', async () => {
    const map = await scan({
      'middleware.ts': "export { default } from 'next-auth/middleware';\n",
      'lib/auth.ts': [
        "import type { NextAuthOptions } from 'next-auth';",
        "import GitHubProvider from 'next-auth/providers/github';",
        '',
        'export const options: NextAuthOptions = { providers: [GitHubProvider({})] };',
        '',
      ].join('\n'),
      'src/login.ts': [
        "import { getAuth, signInWithPopup } from 'firebase/auth';",
        'export const login = (p: unknown) => signInWithPopup(getAuth(), p);',
        '',
      ].join('\n'),
      'server/db.ts': [
        "import mongoose from 'mongoose';",
        "import Redis from 'ioredis';",
        "import nodemailer from 'nodemailer';",
        '',
        'export const cache = new Redis();',
        'await mongoose.connect(uri);',
        'export const mail = nodemailer.createTransport(smtp);',
        '',
      ].join('\n'),
      'worker/tasks.py': 'import redis\nfrom pymongo import MongoClient\n\nr = redis.Redis()\n',
    });
    expect(services(map).map((n) => [n.id, n.title, n.facts, n.evidence.map((e) => `${e.path}:${e.line}`)])).toEqual([
      [
        'external-service:firebase-auth',
        'Firebase Authentication',
        { service: 'firebase-auth', category: 'auth', packages: ['firebase'] },
        ['src/login.ts:1'],
      ],
      [
        'external-service:mongodb',
        'MongoDB',
        { service: 'mongodb', category: 'database', packages: ['mongoose', 'pymongo'] },
        ['server/db.ts:1', 'worker/tasks.py:2'],
      ],
      [
        'external-service:next-auth',
        'NextAuth.js',
        { service: 'next-auth', category: 'auth', packages: ['next-auth'] },
        ['lib/auth.ts:1', 'middleware.ts:1'],
      ],
      [
        'external-service:nodemailer',
        'Nodemailer',
        { service: 'nodemailer', category: 'email', packages: ['nodemailer'] },
        ['server/db.ts:3'],
      ],
      [
        'external-service:redis',
        'Redis',
        { service: 'redis', category: 'database', packages: ['ioredis', 'redis'] },
        ['server/db.ts:2', 'worker/tasks.py:1'],
      ],
    ]);
    expect(callEdges(map)).toEqual([
      'file:lib/auth.ts -> external-service:next-auth @4 export const options: NextAuthOptions = { providers: [GitHubProvider({})] };',
      "file:middleware.ts -> external-service:next-auth @1 export { default } from 'next-auth/middleware';",
      'file:server/db.ts -> external-service:mongodb @6 await mongoose.connect(uri);',
      'file:server/db.ts -> external-service:nodemailer @7 export const mail = nodemailer.createTransport(smtp);',
      'file:server/db.ts -> external-service:redis @5 export const cache = new Redis();',
      'file:src/login.ts -> external-service:firebase-auth @2 export const login = (p: unknown) => signInWithPopup(getAuth(), p);',
      'file:worker/tasks.py -> external-service:mongodb @2 from pymongo import MongoClient',
      'file:worker/tasks.py -> external-service:redis @4 r = redis.Redis()',
    ]);
  });

  it('a relative module named like a service, a declarations file, a comment: no service', async () => {
    const map = await scan({
      'src/checkout.ts': [
        "import { charge } from './stripe';",
        "import 'jsr:@supabase/functions-js/edge-runtime.d.ts';",
        '// TODO: move to sentry',
        'export const pay = (s: number) => charge(s);',
        '',
      ].join('\n'),
      'app/jobs.py': 'from .stripe import charge\n# twilio later\ncharge()\n',
    });
    expect(services(map)).toEqual([]);
    expect(callEdges(map)).toEqual([]);
  });

  it('the most specific package name wins, then the scope', () => {
    expect(npmService('@aws-sdk/client-s3')).toMatchObject({ service: { id: 'aws-s3' }, pkg: '@aws-sdk/client-s3' });
    expect(npmService('@aws-sdk/client-dynamodb')).toMatchObject({ service: { id: 'aws' } });
    expect(npmService('firebase/auth')).toMatchObject({ service: { id: 'firebase-auth' }, pkg: 'firebase' });
    expect(npmService('firebase/firestore')).toMatchObject({ service: { id: 'firebase' }, pkg: 'firebase' });
    expect(npmService('@supabase/auth-helpers-nextjs')).toMatchObject({ service: { id: 'supabase-auth' } });
    expect(npmService('@supabase/supabase-js')).toMatchObject({ service: { id: 'supabase' } });
    expect(npmService('@clerk/nextjs/server')).toMatchObject({ service: { id: 'clerk' }, pkg: '@clerk/nextjs' });
    expect(npmService('@stripe')).toBeUndefined();
    expect(npmService('./stripe')).toBeUndefined();
    expect(pyService('sentry_sdk.integrations.fastapi')).toMatchObject({
      service: { id: 'sentry' },
      pkg: 'sentry_sdk',
    });
    expect(pyService('gotrue')).toMatchObject({ service: { id: 'supabase-auth' } });
    expect(pyService('firebase_admin.auth')).toMatchObject({ service: { id: 'firebase-auth' } });
    expect(pyService('.stripe')).toBeUndefined();
  });

  it('a hostile file is read in bounded time', async () => {
    const deep = `import x from '${'a/'.repeat(20_000)}stripe';\n`;
    const calls = Array.from({ length: 3000 }, () => 'stripe.a.b.c.d.e.f.g.h()').join('\n');
    const started = performance.now();
    const map = await scan({
      'src/deep.ts': deep,
      'src/many.py': `import stripe\n${calls}\n`,
    });
    const ms = performance.now() - started;
    expect(services(map).map((n) => n.id)).toEqual(['external-service:stripe']);
    expect(callEdges(map).map((e) => e.split(' ')[0])).toEqual(['file:src/many.py']);
    expect(ms).toBeLessThan(20_000);
  });
});
