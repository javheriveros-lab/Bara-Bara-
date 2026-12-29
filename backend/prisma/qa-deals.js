// QA de tratos: doble venta, carreras al confirmar y cancelación por admin. Cuentas temporales qa-*@barabara.test.
//   node prisma/qa-deals.js            → todo
//   node prisma/qa-deals.js confirmar  → solo la parte de confirmaciones
// Requiere el backend en localhost:PORT con la MISMA base. Solo corre contra una base local: escribe y borra datos.
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const loadEnv = require('./load-env');

loadEnv(path.join(__dirname, '..', '.env'));
// Se revisa el host, no el texto completo: una contraseña podría contener "localhost".
const dbHost = (process.env.DATABASE_URL ?? '').replace(/^mongodb(\+srv)?:\/\//, '').split('/')[0].split('@').pop();
if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(dbHost)) {
  console.error('Alto: DATABASE_URL no es una base local. Esta prueba no corre contra una base en internet.');
  process.exit(2);
}

const API = `http://localhost:${process.env.PORT ?? 4000}/api`;
const prisma = new PrismaClient();
const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${extra ? ` · ${extra}` : ''}`);
};

async function call(token, method, url, body) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

async function register(tag) {
  const email = `qa-${tag}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@barabara.test`;
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: `QA ${tag}`, email, password: 'Prueba1234', neighborhood: 'Portales', acceptTerms: true }),
  });
  const data = await res.json();
  if (!data.accessToken) throw new Error(`registro ${tag}: ${res.status}`);
  return { token: data.accessToken, id: data.user.id };
}

const newListing = (ownerId, type, title) =>
  prisma.listing.create({
    data: {
      ownerId, type, title, description: 'Publicación de prueba de tratos', category: 'Otros', neighborhood: 'Portales', images: [],
      barterWants: type === 'BARTER' ? ['Libros'] : [],
      ...(type === 'SALE' && { price: 200 }),
      ...(type === 'RENT' && { rentalRate: 200, rentalPeriod: 'DAY', deposit: 100 }),
    },
  });

/** Abre chat y deja una propuesta lista para confirmar. */
async function propose(seller, buyer, ref, amount) {
  const conv = await call(buyer.token, 'POST', '/conversations', ref);
  if (!conv.data?.id) throw new Error(`chat: ${conv.status}`);
  const res = await call(seller.token, 'POST', `/conversations/${conv.data.id}/deal`, amount === undefined ? {} : { amount });
  return { status: res.status, dealId: res.data?.id, convId: conv.data.id, message: res.data?.message };
}
const confirm = (buyer, dealId) => call(buyer.token, 'POST', `/deals/${dealId}/confirm`);
const tally = async (where) => ({
  confirmed: await prisma.deal.count({ where: { ...where, status: 'CONFIRMED' } }),
  commissions: await prisma.deal.count({ where: { ...where, status: 'CONFIRMED', commissionStatus: 'PENDING' } }),
});

async function confirmations({ seller, a, b }) {
  console.log('\n— Confirmaciones');
  for (let i = 1; i <= 5; i++) {
    const l = await newListing(seller.id, 'SALE', `QA Venta simultánea ${i}`);
    const [pa, pb] = [await propose(seller, a, { listingId: l.id }, 200), await propose(seller, b, { listingId: l.id }, 200)];
    const r = await Promise.all([confirm(a, pa.dealId), confirm(b, pb.dealId)]);
    const t = await tally({ listingId: l.id });
    const statuses = r.map((x) => x.status).sort().join('/');
    check(`venta, dos a la vez (${i}): 1 trato y 1 comisión`, statuses === '200/409' && t.confirmed === 1 && t.commissions === 1, `respuestas ${statuses}, tratos ${t.confirmed}, comisiones ${t.commissions}`);
  }

  const seq = await newListing(seller.id, 'SALE', 'QA Venta una tras otra');
  const [sa, sb] = [await propose(seller, a, { listingId: seq.id }, 200), await propose(seller, b, { listingId: seq.id }, 200)];
  await confirm(a, sa.dealId);
  const second = await confirm(b, sb.dealId);
  check('venta, uno después del otro: el segundo se rechaza', second.status === 409, `${second.status} ${second.data?.message ?? ''}`);
  const loser = await prisma.deal.findUnique({ where: { id: sb.dealId } });
  check('la propuesta rechazada no genera comisión', loser.status === 'PROPOSED' && loser.commissionStatus === 'NONE', `${loser.status}/${loser.commissionStatus}`);
  const late = await call(seller.token, 'POST', `/conversations/${sa.convId}/deal`, { amount: 200 });
  check('no se propone otra venta de algo apartado', late.status === 409 || late.status === 400, String(late.status));

  const bar = await newListing(seller.id, 'BARTER', 'QA Intercambio simultáneo');
  const [ba, bb] = [await propose(seller, a, { listingId: bar.id }), await propose(seller, b, { listingId: bar.id })];
  const br = await Promise.all([confirm(a, ba.dealId), confirm(b, bb.dealId)]);
  const bt = await tally({ listingId: bar.id });
  check('intercambio, dos a la vez: 1 trato y 0 comisiones', bt.confirmed === 1 && bt.commissions === 0, `respuestas ${br.map((x) => x.status).sort().join('/')}, tratos ${bt.confirmed}`);

  const paused = await newListing(seller.id, 'SALE', 'QA Venta pausada');
  const pp = await propose(seller, a, { listingId: paused.id }, 200);
  await prisma.listing.update({ where: { id: paused.id }, data: { status: 'PAUSED' } });
  const pr = await confirm(a, pp.dealId);
  check('no se confirma algo pausado', pr.status === 409, String(pr.status));

  const dbl = await newListing(seller.id, 'SALE', 'QA Doble toque');
  const pd = await propose(seller, a, { listingId: dbl.id }, 200);
  const dr = await Promise.all([confirm(a, pd.dealId), confirm(a, pd.dealId)]);
  const dt = await tally({ listingId: dbl.id });
  const after = await prisma.listing.findUnique({ where: { id: dbl.id } });
  check('doble toque del mismo comprador: 1 trato', dr.map((x) => x.status).sort().join('/') === '200/409' && dt.confirmed === 1 && after.status === 'RESERVED', `${dr.map((x) => x.status).sort().join('/')}, ${after.status}`);

  const rent = await newListing(seller.id, 'RENT', 'QA Renta');
  const [ra, rb] = [await propose(seller, a, { listingId: rent.id }, 200), await propose(seller, b, { listingId: rent.id }, 200)];
  await Promise.all([confirm(a, ra.dealId), confirm(b, rb.dealId)]);
  const rt = await tally({ listingId: rent.id });
  const rentAfter = await prisma.listing.findUnique({ where: { id: rent.id } });
  check('renta sin cambios: admite dos tratos y sigue activa', rt.confirmed === 2 && rt.commissions === 2 && rentAfter.status === 'ACTIVE', `tratos ${rt.confirmed}`);

  const svc = await prisma.service.create({
    data: { providerId: seller.id, category: 'OTHER', title: 'QA Servicio', description: 'Servicio de prueba de tratos', pricingModel: 'FIXED', basePrice: 200, neighborhood: 'Portales', images: [] },
  });
  const [va, vb] = [await propose(seller, a, { serviceId: svc.id }, 200), await propose(seller, b, { serviceId: svc.id }, 200)];
  await Promise.all([confirm(a, va.dealId), confirm(b, vb.dealId)]);
  const vt = await tally({ serviceId: svc.id });
  check('servicios sin cambios: admite dos tratos', vt.confirmed === 2 && vt.commissions === 2, `tratos ${vt.confirmed}`);
}

async function adminCancel({ seller, a, b, admin }) {
  console.log('\n— Cancelación por admin');
  const note = 'QA: la venta se cayó sin pago ni entrega';
  const voidDeal = (who, id, body = { note }) => call(who.token, 'POST', `/admin/deals/${id}/cancel`, body);

  const l = await newListing(seller.id, 'SALE', 'QA Trato que se cae');
  const p = await propose(seller, a, { listingId: l.id }, 200);
  check('una propuesta sin confirmar no se cancela desde admin', (await voidDeal(admin, p.dealId)).status === 409);
  await confirm(a, p.dealId);

  check('comprador no puede usar el botón de admin', (await voidDeal(a, p.dealId)).status === 403);
  check('vendedor no puede usar el botón de admin', (await voidDeal(seller, p.dealId)).status === 403);
  check('vendedor no puede cancelar por la vía normal', (await call(seller.token, 'POST', `/deals/${p.dealId}/cancel`)).status === 409);
  check('exige motivo', (await voidDeal(admin, p.dealId, { note: '' })).status === 400);

  const list = await call(admin.token, 'GET', `/admin/commissions?q=${encodeURIComponent('Trato que se cae')}`);
  check('admin encuentra la comisión por título', list.status === 200 && list.data.length === 1 && list.data[0].id === p.dealId, String(list.status));
  check('la lista es solo para admin', (await call(seller.token, 'GET', '/admin/commissions')).status === 403);

  // Vencida: el vendedor queda bloqueado; al cancelar se levanta. Además había una referencia abierta con ella.
  const past = new Date(Date.now() - 86_400_000);
  await prisma.deal.update({ where: { id: p.dealId }, data: { dueAt: past } });
  await prisma.deal.updateMany({ where: { sellerId: seller.id, id: { not: p.dealId }, commissionStatus: 'PENDING' }, data: { commissionStatus: 'NONE' } });
  await prisma.user.update({ where: { id: seller.id }, data: { billingHoldSince: past } });
  const ref = () => `BB-QA${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const open = await prisma.commissionPayment.create({
    data: { userId: seller.id, reference: ref(), amount: 10, dealIds: [p.dealId], expiresAt: new Date(Date.now() + 86_400_000) },
  });

  const both = await Promise.all([voidDeal(admin, p.dealId), voidDeal(admin, p.dealId)]);
  check('admin cancela; el doble toque no se repite', both.map((x) => x.status).sort().join('/') === '200/409', both.map((x) => x.status).join('/'));
  const d = await prisma.deal.findUnique({ where: { id: p.dealId } });
  check('trato cancelado, sin comisión y con registro de quién y por qué', d.status === 'CANCELLED' && d.commissionStatus === 'NONE' && d.cancelledById === admin.id && d.cancelNote === note);
  check('se levanta el bloqueo del vendedor', (await prisma.user.findUnique({ where: { id: seller.id } })).billingHoldSince === null);
  check('la referencia de pago abierta se anula', (await prisma.commissionPayment.findUnique({ where: { id: open.id } })).status === 'CANCELLED');
  check('el objeto queda pausado para que el dueño lo reactive', (await prisma.listing.findUnique({ where: { id: l.id } })).status === 'PAUSED');
  const summary = await call(seller.token, 'GET', '/commissions');
  check('ya no aparece en las comisiones del vendedor', !summary.data.deals.some((x) => x.id === p.dealId));
  const pay = await call(a.token, 'GET', `/deals/${p.dealId}/pay-to`);
  check('el comprador ya no ve la CLABE', pay.data.payTo === null);
  const seen = await call(a.token, 'GET', `/conversations/${p.convId}/deal`);
  check('el motivo interno no llega a los vecinos', seen.data.deal.status === 'CANCELLED' && !JSON.stringify(seen.data).includes(note) && !JSON.stringify(seen.data).includes(admin.id));
  const notices = await prisma.message.findMany({ where: { conversationId: p.convId, kind: 'SYSTEM' } });
  check('un solo aviso en el chat, sin el motivo', notices.length === 1 && !notices[0].body.includes(note), notices[0]?.body);

  // El objeto se puede volver a vender.
  await call(seller.token, 'POST', `/listings/${l.id}/status`, { status: 'ACTIVE' });
  const again = await propose(seller, b, { listingId: l.id }, 180);
  check('tras reactivar, se vende a otra persona', (await confirm(b, again.dealId)).status === 200);

  // Con comprobante en revisión, pagada o con entrega en curso: no se cancela.
  const proof = await prisma.commissionPayment.create({
    data: { userId: seller.id, reference: ref(), amount: 9, status: 'PROOF_SUBMITTED', dealIds: [again.dealId], expiresAt: new Date(Date.now() + 86_400_000) },
  });
  check('con comprobante en revisión no se cancela', (await voidDeal(admin, again.dealId)).status === 409);
  await prisma.commissionPayment.update({ where: { id: proof.id }, data: { status: 'REJECTED' } });
  const delivery = await prisma.delivery.create({
    data: {
      dealId: again.dealId, conversationId: again.convId, requesterId: b.id, sellerId: seller.id, buyerId: b.id, fee: 30,
      pickupLat: 19.37, pickupLng: -99.14, pickupLabel: 'Metro', dropoffLat: 19.38, dropoffLng: -99.14, dropoffLabel: 'Parque', track: [],
    },
  });
  check('con entrega en curso no se cancela', (await voidDeal(admin, again.dealId)).status === 409);
  await prisma.delivery.update({ where: { id: delivery.id }, data: { status: 'CANCELLED' } });
  await prisma.deal.update({ where: { id: again.dealId }, data: { commissionStatus: 'PAID' } });
  check('una comisión ya pagada no se cancela', (await voidDeal(admin, again.dealId)).status === 409);
}

(async () => {
  const people = { seller: await register('vende'), a: await register('compra1'), b: await register('compra2'), admin: await register('admin') };
  await prisma.user.update({ where: { id: people.admin.id }, data: { role: 'ADMIN' } });
  await confirmations(people);
  if (process.argv[2] !== 'confirmar') await adminCancel(people);
  const ok = results.filter(Boolean).length;
  console.log(`\n${ok}/${results.length} verificaciones OK`);
  process.exitCode = ok === results.length ? 0 : 1;
})()
  .catch((e) => {
    console.error('ERROR', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    console.log(execFileSync(process.execPath, [path.join(__dirname, 'qa-accounts.js'), 'clean']).toString().trim());
    await prisma.$disconnect();
  });
