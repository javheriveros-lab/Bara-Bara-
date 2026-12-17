// Cuentas temporales para QA de la web (@barabara.test). Uso:
//   node prisma/qa-accounts.js create   → imprime JSON con los tokens (usuario y admin)
//   node prisma/qa-accounts.js clean    → borra las cuentas qa-* y lo que crearon
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const loadEnv = require('./load-env');

loadEnv(path.join(__dirname, '..', '.env'));
const API = `http://localhost:${process.env.PORT ?? 4000}/api`;
const prisma = new PrismaClient();

async function register(tag) {
  const email = `qa-${tag}-${Date.now().toString(36)}@barabara.test`;
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: `QA ${tag}`, email, password: 'Prueba1234', neighborhood: 'Centro', acceptTerms: true }),
  });
  const data = await res.json();
  if (!data.accessToken) throw new Error(`registro ${tag}: ${res.status}`);
  return { email, token: data.accessToken, id: data.user.id };
}

async function clean() {
  const users = await prisma.user.findMany({ where: { email: { startsWith: 'qa-', endsWith: '@barabara.test' } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  if (ids.length) {
    const convs = await prisma.conversationParticipant.findMany({ where: { userId: { in: ids } }, select: { conversationId: true } });
    const convIds = [...new Set(convs.map((c) => c.conversationId))];
    await prisma.message.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.delivery.deleteMany({
      where: { OR: [{ sellerId: { in: ids } }, { buyerId: { in: ids } }, { courierId: { in: ids } }, { conversationId: { in: convIds } }] },
    });
    await prisma.courierProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.deal.deleteMany({ where: { OR: [{ sellerId: { in: ids } }, { buyerId: { in: ids } }] } });
    await prisma.conversationParticipant.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.conversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.commissionPayment.deleteMany({ where: { userId: { in: ids } } });
    await prisma.report.deleteMany({ where: { OR: [{ reporterId: { in: ids } }, { reportedUserId: { in: ids } }] } });
    await prisma.savedItem.deleteMany({ where: { userId: { in: ids } } });
    await prisma.passwordReset.deleteMany({ where: { userId: { in: ids } } });
    await prisma.listing.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.service.deleteMany({ where: { providerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  return ids.length;
}

(async () => {
  if (process.argv[2] === 'clean') {
    console.log(JSON.stringify({ cleaned: await clean() }));
  } else {
    const user = await register('user');
    const admin = await register('admin');
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    console.log(JSON.stringify({ user, admin }));
  }
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e.message);
  await prisma.$disconnect();
  process.exit(1);
});
