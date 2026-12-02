import { getServerSession } from 'next-auth';
import { authOptions } from './auth';
import { db } from './db';

/** Oturumdaki kullanıcının veritabanı kaydı; giriş yoksa null. */
export async function currentUser() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email) return null;
  return db.user.findUnique({ where: { email } });
}
