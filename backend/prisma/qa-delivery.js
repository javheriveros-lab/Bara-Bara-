// QA de punta a punta de entregas locales (API + socket), con cuentas temporales qa-*@barabara.test.
//   node prisma/qa-delivery.js         → corre el flujo y lo verifica; al final borra todo lo creado
// Requiere el backend corriendo en localhost:PORT (4000 por defecto).
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { io } = require('socket.io-client');
const loadEnv = require('./load-env');

loadEnv(path.join(__dirname, '..', '.env'));
const ORIGIN = `http://localhost:${process.env.PORT ?? 4000}`;
const API = `${ORIGIN}/api`;
const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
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

(async () => {
  const seller = await register('vende');
  const buyer = await register('compra');
  const courier = await register('reparte');
  const stranger = await register('ajeno');

  // Publicación con zona aproximada: debe guardarse encajada a ~330 m.
  const listing = await prisma.listing.create({
    data: {
      ownerId: seller.id, type: 'SALE', title: 'QA Silla de prueba', description: 'Publicación de prueba de entregas',
      category: 'Muebles', neighborhood: 'Portales', price: 300, images: [], barterWants: [],
    },
  });
  // Publicar por la API con un punto exacto: se debe guardar encajado y salir en el mapa.
  const exact = { approxLat: 19.36654321, approxLng: -99.14212345 };
  const barter = await call(seller.token, 'POST', '/listings', {
    type: 'BARTER', title: 'QA Patineta por libros', description: 'Intercambio de prueba para el mapa',
    category: 'Deportes', neighborhood: 'Portales', barterWants: ['Libros', 'Discos'], ...exact,
  });
  check('publica con zona aproximada', barter.status === 201, String(barter.status));
  check(
    'la zona se guarda encajada (no el punto exacto)',
    barter.data?.approxLat !== exact.approxLat && Math.abs(barter.data.approxLat - exact.approxLat) < 0.003,
    `${barter.data?.approxLat},${barter.data?.approxLng}`,
  );
  const mapItems = await fetch(`${API}/map?w=-99.2&s=19.33&e=-99.1&n=19.40&kinds=BARTER`).then((r) => r.json());
  const fig = mapItems.items.find((i) => i.id === barter.data?.id);
  check('figura de intercambio en el mapa con lo que busca', !!fig && fig.wants.includes('Libros') && !fig.approxFromColonia);
  const badPoint = await call(seller.token, 'POST', '/listings', {
    type: 'BARTER', title: 'QA Fuera de México', description: 'No debe aceptarse este punto',
    category: 'Otros', neighborhood: 'Portales', barterWants: ['Algo'], approxLat: 48.85, approxLng: 2.35,
  });
  check('rechaza zona fuera de México', badPoint.status === 400, String(badPoint.status));

  // Chat + trato confirmado.
  const conv = await call(buyer.token, 'POST', '/conversations', { listingId: listing.id });
  check('comprador abre chat', conv.status === 201 || conv.status === 200, String(conv.status));
  const convId = conv.data.id;
  const proposed = await call(seller.token, 'POST', `/conversations/${convId}/deal`, { amount: 300 });
  check('vendedor propone trato', proposed.status === 201, String(proposed.status));
  const confirmed = await call(buyer.token, 'POST', `/deals/${proposed.data.id}/confirm`);
  check('comprador confirma', confirmed.status === 200 && confirmed.data.status === 'CONFIRMED');
  const dealId = proposed.data.id;

  // Modo repartidor: sin verificar se rechaza.
  const zone = { vehicle: 'BIKE', zoneLat: 19.36712345, zoneLng: -99.14398765, zoneLabel: 'Portales', radiusKm: 4 };
  const unverified = await call(courier.token, 'PUT', '/couriers/me', zone);
  check('repartidor sin verificar es rechazado', unverified.status === 403, String(unverified.status));
  await prisma.user.update({ where: { id: courier.id }, data: { verificationStatus: 'VERIFIED' } });
  const upsert = await call(courier.token, 'PUT', '/couriers/me', zone);
  check('activa modo repartidor', upsert.status === 200, String(upsert.status));
  const snapped = upsert.data?.courier;
  check('zona encajada a la cuadrícula', snapped && snapped.zoneLat !== zone.zoneLat && Math.abs(snapped.zoneLat - zone.zoneLat) < 0.003, `${snapped?.zoneLat},${snapped?.zoneLng}`);
  const online = await call(courier.token, 'PATCH', '/couriers/me/status', { status: 'ONLINE' });
  check('se pone en línea', online.data?.courier?.status === 'ONLINE');

  const map = await fetch(`${API}/map?w=-99.2&s=19.33&e=-99.1&n=19.40&couriers=true`).then((r) => r.json());
  const mc = map.couriers.find((c) => c.firstName === 'QA');
  check('repartidor aparece en el mapa (zona aproximada)', !!mc && Math.abs(mc.lat - zone.zoneLat) < 0.004, mc ? `${mc.lat},${mc.lng}` : 'no');
  check('el mapa no expone ids de usuario', !JSON.stringify(map).includes(courier.id));

  // Sockets: comprador y repartidor escuchan.
  const events = { buyer: [], courier: [] };
  const connect = (who, token) =>
    new Promise((resolve, reject) => {
      const s = io(`${ORIGIN}/chat`, { auth: { token }, transports: ['websocket'], forceNew: true });
      for (const ev of ['delivery:update', 'delivery:track', 'delivery:open', 'message:new']) s.on(ev, (p) => events[who].push({ ev, p }));
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });
  const sBuyer = await connect('buyer', buyer.token);
  const sCourier = await connect('courier', courier.token);

  // Pedir entrega: datos inválidos y válidos.
  const bad = await call(buyer.token, 'POST', `/deals/${dealId}/delivery`, { pickupLat: 40, pickupLng: -99, pickupLabel: 'x', dropoffLat: 19.3, dropoffLng: -99.1, dropoffLabel: 'y', fee: 5 });
  check('rechaza punto fuera de México y tarifa mínima', bad.status === 400, JSON.stringify(bad.data?.fields ?? bad.data?.message).slice(0, 120));
  const pickup = { lat: 19.3701, lng: -99.1451 };
  const dropoff = { lat: 19.3802, lng: -99.1395 };
  const req = await call(buyer.token, 'POST', `/deals/${dealId}/delivery`, {
    pickupLat: pickup.lat, pickupLng: pickup.lng, pickupLabel: 'Afuera del metro Portales',
    dropoffLat: dropoff.lat, dropoffLng: dropoff.lng, dropoffLabel: 'Parque de los Venados, entrada norte', fee: 60,
  });
  check('comprador pide repartidor', req.status === 201 && req.data.status === 'REQUESTED', String(req.status));
  const deliveryId = req.data.id;
  const dup = await call(seller.token, 'POST', `/deals/${dealId}/delivery`, { pickupLat: pickup.lat, pickupLng: pickup.lng, pickupLabel: 'Otro punto', dropoffLat: dropoff.lat, dropoffLng: dropoff.lng, dropoffLabel: 'Otro destino', fee: 60 });
  check('no se duplica la entrega del trato', dup.status === 409, String(dup.status));
  await sleep(500);
  check('repartidor cercano recibe aviso en vivo', events.courier.some((e) => e.ev === 'delivery:open' && e.p.id === deliveryId));

  const open = await call(courier.token, 'GET', '/deliveries/open');
  const o = open.data.requests.find((r) => r.id === deliveryId);
  check('aparece en solicitudes abiertas', !!o, o ? `a ${o.fromYouKm} km, trayecto ${o.tripKm} km` : '');
  check('solicitud abierta solo trae zonas aproximadas', o && o.pickupZone.lat !== pickup.lat && !('pickup' in o) && !('pickupLabel' in o));
  const peek = await call(courier.token, 'GET', `/deliveries/${deliveryId}`);
  check('repartidor no ve el detalle antes de aceptar', peek.status === 404, String(peek.status));
  const strangerGet = await call(stranger.token, 'GET', `/deliveries/${deliveryId}`);
  check('un ajeno no ve la entrega', strangerGet.status === 404);

  const pingEarly = await call(courier.token, 'POST', `/deliveries/${deliveryId}/ping`, pickup);
  check('sin aceptar no puede mandar ubicación', pingEarly.status === 404, String(pingEarly.status));

  const acc = await call(courier.token, 'POST', `/deliveries/${deliveryId}/accept`);
  check('repartidor acepta', acc.status === 200 && acc.data.status === 'ASSIGNED' && acc.data.role === 'COURIER', String(acc.status));
  check('tras aceptar ve los puntos de encuentro', acc.data?.pickup?.label === 'Afuera del metro Portales');
  const me = await call(courier.token, 'GET', '/couriers/me');
  check('repartidor queda ocupado', me.data.courier.status === 'BUSY');
  const pingAssigned = await call(courier.token, 'POST', `/deliveries/${deliveryId}/ping`, pickup);
  check('antes de recoger no hay rastreo', pingAssigned.status === 409, String(pingAssigned.status));

  const up = await call(courier.token, 'POST', `/deliveries/${deliveryId}/pickup`);
  check('recoge: en camino', up.data?.status === 'EN_ROUTE');

  // Recorrido: 4 puntos de recogida a entrega.
  for (let i = 0; i <= 3; i++) {
    // Pasos de ~80 m cada 2.7 s (≈ 100 km/h como máximo): realistas para el filtro de saltos de GPS.
    const p = { lat: pickup.lat + i * 0.0007, lng: pickup.lng + i * 0.0002 };
    const r = await call(courier.token, 'POST', `/deliveries/${deliveryId}/ping`, p);
    if (r.status !== 200) check(`ping ${i}`, false, String(r.status));
    await sleep(2700);
  }
  const buyerPing = await call(buyer.token, 'POST', `/deliveries/${deliveryId}/ping`, pickup);
  check('el comprador no puede mandar ubicación', buyerPing.status === 404);
  const view = await call(buyer.token, 'GET', `/deliveries/${deliveryId}`);
  check('comprador ve el recorrido', view.data.track.length === 4 && !!view.data.last, `${view.data.track.length} puntos, ${view.data.distanceKm} km`);
  const tracks = events.buyer.filter((e) => e.ev === 'delivery:track' && e.p.deliveryId === deliveryId);
  check('comprador recibe la ubicación en vivo por socket', tracks.length === 4, `${tracks.length} eventos`);
  const strangerView = await call(stranger.token, 'GET', `/deliveries/${deliveryId}`);
  check('ajeno sigue sin acceso en ruta', strangerView.status === 404);

  const done = await call(courier.token, 'POST', `/deliveries/${deliveryId}/deliver`);
  check('repartidor marca entregado', done.data?.status === 'DELIVERED');
  const after = await prisma.delivery.findUnique({ where: { id: deliveryId } });
  check('el recorrido se borra al entregar', after.track.length === 0 && after.lastLat == null && after.distanceKm > 0.15, `queda solo ${after.distanceKm} km`);
  const late = await call(courier.token, 'POST', `/deliveries/${deliveryId}/ping`, dropoff);
  check('tras entregar ya no acepta ubicación', late.status === 409);
  const me2 = await call(courier.token, 'GET', '/couriers/me');
  check('repartidor vuelve a en línea', me2.data.courier.status === 'ONLINE');

  await sleep(400);
  const notices = await prisma.message.findMany({ where: { conversationId: convId, kind: 'DELIVERY' }, orderBy: { createdAt: 'asc' } });
  check('avisos de la entrega en el chat', notices.length === 4, notices.map((n) => n.body.slice(0, 40)).join(' | '));
  const updates = events.buyer.filter((e) => e.ev === 'delivery:update').map((e) => e.p.delivery.status);
  check('estados en vivo por socket', ['REQUESTED', 'ASSIGNED', 'EN_ROUTE', 'DELIVERED'].every((s) => updates.includes(s)), updates.join('→'));

  // Cancelación: segunda entrega, cancelada por el vendedor en camino → se detiene el rastreo.
  const req2 = await call(seller.token, 'POST', `/deals/${dealId}/delivery`, {
    pickupLat: pickup.lat, pickupLng: pickup.lng, pickupLabel: 'Afuera del metro Portales',
    dropoffLat: dropoff.lat, dropoffLng: dropoff.lng, dropoffLabel: 'Parque de los Venados', fee: 50,
  });
  await call(courier.token, 'POST', `/deliveries/${req2.data.id}/accept`);
  await call(courier.token, 'POST', `/deliveries/${req2.data.id}/pickup`);
  await call(courier.token, 'POST', `/deliveries/${req2.data.id}/ping`, pickup);
  const cancel = await call(seller.token, 'POST', `/deliveries/${req2.data.id}/cancel`);
  const after2 = await prisma.delivery.findUnique({ where: { id: req2.data.id } });
  check('cancelar en camino detiene y borra el rastreo', cancel.data?.status === 'CANCELLED' && after2.track.length === 0 && after2.lastLat == null);

  sCourier.close();
  sBuyer.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} verificaciones OK`);
  process.exitCode = failed.length ? 1 : 0;
})()
  .catch((e) => {
    console.error('ERROR', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Limpieza: todo lo de las cuentas qa-* (incluye entregas y perfil de repartidor).
    const { execFileSync } = require('node:child_process');
    console.log(execFileSync(process.execPath, [path.join(__dirname, 'qa-accounts.js'), 'clean']).toString().trim());
    await prisma.$disconnect();
    // Los sockets abiertos (si algo falló a medias) mantendrían vivo el proceso.
    process.exit(process.exitCode ?? 0);
  });
