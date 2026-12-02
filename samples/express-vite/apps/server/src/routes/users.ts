import type { User } from '@demo/shared';
import { Router } from 'express';
import { query } from '../db.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const users = await query<User>(
      'SELECT id, email, display_name AS "displayName", created_at AS "createdAt" FROM users ORDER BY id',
    );
    res.json(users);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const [user] = await query<User>(
      'SELECT id, email, display_name AS "displayName", created_at AS "createdAt" FROM users WHERE id = $1',
      [Number(req.params.id)],
    );
    if (!user) {
      res.status(404).json({ error: 'user not found' });
      return;
    }
    res.json(user);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const { email, displayName } = req.body as { email?: string; displayName?: string };
  if (!email || !displayName) {
    res.status(400).json({ error: 'email and displayName are required' });
    return;
  }
  try {
    const [user] = await query<User>(
      `INSERT INTO users (email, display_name) VALUES ($1, $2)
       RETURNING id, email, display_name AS "displayName", created_at AS "createdAt"`,
      [email, displayName],
    );
    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
});

export default router;
