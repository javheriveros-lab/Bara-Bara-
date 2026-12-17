// Escena de QA visual del mapa y del rastreo (cuentas temporales qa-*@barabara.test).
//   node prisma/qa-map-scene.js   → crea figuras en Portales y una entrega en camino; imprime JSON con tokens e ids
//   node prisma/qa-accounts.js clean   → borra todo lo creado
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const loadEnv = require('./load-env');

loadEnv(path.join(__dirname, '..', '.env'));
const API = `http://localhost:${process.env.PORT ?? 4000}/api`;
const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(token, method, url, body) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function register(tag, name) {
  const email = `qa-${tag}-${Date.now().toString(36)}@barabara.test`;
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: name, email, password: 'Prueba1234', neighborhood: 'Portales', acceptTerms: true }),
  });
  const data = await res.json();
  if (!data.accessToken) throw new Error(`registro ${tag}: ${res.status}`);
  return { token: data.accessToken, id: data.user.id };
}

(async () => {
  const seller = await register('vende', 'QA Rocío');
  const buyer = await register('compra', 'QA Tomás');
  const courier = await register('reparte', 'QA Memo');
  await prisma.user.update({ where: { id: courier.id }, data: { verificationStatus: 'VERIFIED' } });

  const base = { lat: 19.3672, lng: -99.1453 };
  const at = (dLat, dLng) => ({ approxLat: base.lat + dLat, approxLng: base.lng + dLng });
  // Figuras de cada tipo alrededor de Portales (zona aproximada, ya encajada por el backend).
  await call(seller.token, 'POST', '/listings', {
    type: 'BARTER', title: 'Patineta por libros de prepa', description: 'Intercambio de prueba para el mapa',
    category: 'Deportes', neighborhood: 'Portales', barterWants: ['Libros de prepa', 'Discos de vinil'], ...at(0.002, 0.003),
  });
  const sale = await prisma.listing.create({
    data: {
      ownerId: seller.id, type: 'SALE', title: 'Silla de oficina ergonómica', description: 'Prueba de venta en el mapa',
      category: 'Muebles', neighborhood: 'Portales', price: 900, images: [], barterWants: [], approxLat: 19.3695, approxLng: -99.1485,
    },
  });
  await prisma.listing.create({
    data: {
      ownerId: seller.id, type: 'RENT', title: 'Escalera de aluminio 3 m', description: 'Prueba de renta en el mapa',
      category: 'Herramientas', neighborhood: 'Portales', rentalRate: 80, rentalPeriod: 'DAY', deposit: 200,
      images: [], barterWants: [], approxLat: 19.3645, approxLng: -99.1425,
    },
  });
  await prisma.service.create({
    data: {
      providerId: seller.id, category: 'PLUMBING', title: 'Plomería y destapes', description: 'Prueba de chamba en el mapa',
      pricingModel: 'FIXED', basePrice: 300, neighborhood: 'Portales', images: [], approxLat: 19.3665, approxLng: -99.1515,
    },
  });

  await call(courier.token, 'PUT', '/couriers/me', { vehicle: 'MOTO', zoneLat: 19.3705, zoneLng: -99.1440, zoneLabel: 'Portales', radiusKm: 5 });
  await call(courier.token, 'PATCH', '/couriers/me/status', { status: 'ONLINE' });

  // Trato confirmado + entrega en camino con recorrido.
  const conv = await call(buyer.token, 'POST', '/conversations', { listingId: sale.id });
  const deal = await call(seller.token, 'POST', `/conversations/${conv.id}/deal`, { amount: 900 });
  await call(buyer.token, 'POST', `/deals/${deal.id}/confirm`);
  const pickup = { lat: 19.3701, lng: -99.1451 };
  const dropoff = { lat: 19.3792, lng: -99.1392 };
  const delivery = await call(buyer.token, 'POST', `/deals/${deal.id}/delivery`, {
    pickupLat: pickup.lat, pickupLng: pickup.lng, pickupLabel: 'Afuera del metro Portales',
    dropoffLat: dropoff.lat, dropoffLng: dropoff.lng, dropoffLabel: 'Parque de los Venados, entrada norte', fee: 60,
    notes: 'Es frágil',
  });
  await call(courier.token, 'POST', `/deliveries/${delivery.id}/accept`);
  await call(courier.token, 'POST', `/deliveries/${delivery.id}/pickup`);
  // Recorrido con una vuelta (no en línea recta).
  const path_ = [
    [19.3701, -99.1451], [19.3712, -99.1449], [19.3722, -99.1447], [19.3724, -99.1436],
    [19.3735, -99.1433], [19.3746, -99.1431], [19.3748, -99.1419],
  ];
  for (const [lat, lng] of path_) {
    await call(courier.token, 'POST', `/deliveries/${delivery.id}/ping`, { lat, lng });
    await sleep(2600);
  }

  // Segunda solicitud abierta para que el repartidor vea su lista (otro comprador).
  const buyer2 = await register('compra2', 'QA Lucía');
  const conv2 = await call(buyer2.token, 'POST', '/conversations', { listingId: sale.id });
  const deal2 = await call(seller.token, 'POST', `/conversations/${conv2.id}/deal`, { amount: 850 });
  await call(buyer2.token, 'POST', `/deals/${deal2.id}/confirm`).catch(() => undefined);

  console.log(JSON.stringify({ seller, buyer, courier, buyer2, deliveryId: delivery.id, conversationId: conv.id, conversation2: conv2.id, deal2: deal2.id }));
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e.message);
  await prisma.$disconnect();
  process.exit(1);
});
