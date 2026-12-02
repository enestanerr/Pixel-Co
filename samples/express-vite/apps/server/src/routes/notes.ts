import { type NewNote, type Note, validateNewNote } from '@demo/shared';
import { Router } from 'express';
import { query } from '../db.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const notes = await query<Note>(
      'SELECT id, user_id AS "userId", title, body, tags, created_at AS "createdAt" FROM notes ORDER BY created_at DESC',
    );
    res.json(notes);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const input = req.body as Partial<NewNote>;
  const problems = validateNewNote(input);
  if (problems.length > 0) {
    res.status(400).json({ error: problems.join('; ') });
    return;
  }
  try {
    const [note] = await query<Note>(
      `INSERT INTO notes (user_id, title, body, tags) VALUES ($1, $2, $3, $4)
       RETURNING id, user_id AS "userId", title, body, tags, created_at AS "createdAt"`,
      [input.userId, input.title, input.body, input.tags ?? []],
    );
    res.status(201).json(note);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM notes WHERE id = $1', [Number(req.params.id)]);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
