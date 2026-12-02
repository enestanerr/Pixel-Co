// The workshop runs under a content security policy without 'unsafe-eval' (docs/18 §7). zod
// compiles its object parsers with `new Function`, and even its probe for that is reported as a
// policy violation. zod decides while a schema is built, so the page imports this module (the
// package's `no-eval` entry) for its effect before anything else. Parsing gives the same results,
// a little slower. The engine never imports it and keeps the compiled parsers.
import { z } from 'zod';

z.config({ jitless: true });
