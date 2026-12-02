import { NextResponse } from 'next/server';
import { deleteNote, getNote } from '@/lib/notes';
import { currentUser } from '@/lib/session';

type Context = { params: Promise<{ id: string }> };

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });
const notFound = () => NextResponse.json({ error: 'not found' }, { status: 404 });

export async function GET(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const note = await getNote(user.id, id);
  return note ? NextResponse.json(note) : notFound();
}

export async function DELETE(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const removed = await deleteNote(user.id, id);
  return removed ? new NextResponse(null, { status: 204 }) : notFound();
}
