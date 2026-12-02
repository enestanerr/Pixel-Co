import { db } from '../lib/db';

async function main() {
  const user = await db.user.upsert({
    where: { email: 'demo@example.com' },
    update: {},
    create: { email: 'demo@example.com', name: 'Demo' },
  });

  await db.note.create({
    data: {
      title: 'İlk not',
      body: 'Bu not örnek veridir; silebilirsin.',
      authorId: user.id,
      tags: { connectOrCreate: [{ where: { name: 'örnek' }, create: { name: 'örnek' } }] },
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
