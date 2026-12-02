import { NextResponse } from 'next/server';
import { createNote, listNotes } from '@/lib/notes';
import { currentUser } from '@/lib/session';
import { summarize } from '@/lib/summarize';
import { newNoteSchema } from '@/lib/validation';

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthorized();
  return NextResponse.json(await listNotes(user.id));
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();

  const parsed = newNoteSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const summary = await summarize(parsed.data.body);
  const note = await createNote(user.id, parsed.data, summary);
  return NextResponse.json(note, { status: 201 });
}
