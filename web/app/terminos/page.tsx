import { COMMISSION_DUE_DAYS, RELIABLE_PAYER_MIN_PAID } from '@bara/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/Legal/LegalShell';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Términos de uso · Bara Bara',
  description: 'Reglas para comprar, rentar, intercambiar y ofrecer servicios en Bara Bara.',
  alternates: { canonical: '/terminos' },
};

const mail = <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>;

export default function TerminosPage() {
  return (
    <LegalShell current="/terminos" title="Términos y condiciones de uso">
      <p>
        Estos términos regulan el uso del sitio Bara Bara, operado por {LEGAL.responsible} (“Bara Bara”). Al crear una
        cuenta aceptas estos términos y el <Link href="/privacidad">aviso de privacidad</Link>. Si no estás de acuerdo, no
        uses el servicio.
      </p>

      <h2>1. Qué es Bara Bara</h2>
      <p>
        Bara Bara es un espacio para que personas y negocios de la comunidad publiquen objetos en venta, renta o
        intercambio, y ofrezcan servicios. <strong>Bara Bara no vende, no compra, no renta ni presta los servicios
        publicados</strong>: solo pone en contacto a las partes. Cada trato es un acuerdo directo entre quien publica y
        quien responde.
      </p>

      <h2>2. Tu cuenta</h2>
      <ul>
        <li>Debes ser mayor de 18 años y dar datos verdaderos.</li>
        <li>Una persona, una cuenta. Eres responsable de lo que pase con tu cuenta; cuida tu contraseña.</li>
        <li>
          La insignia “Verificado” solo indica que revisamos una identificación y un comprobante de domicilio. “Vecino
          Confiable” solo indica que esa persona ha pagado a tiempo sus comisiones a Bara Bara (al menos{' '}
          {RELIABLE_PAYER_MIN_PAID}). Ninguna garantiza cómo se comportará en un trato ni que devuelva una fianza.
        </li>
      </ul>

      <h2>3. Qué se puede publicar</h2>
      <p>Publica solo lo que es tuyo o tienes derecho a ofrecer, con descripción y fotos reales. Está prohibido publicar:</p>
      <ul>
        <li>Objetos robados o de procedencia dudosa.</li>
        <li>Armas, municiones, explosivos o sus réplicas.</li>
        <li>Drogas, medicamentos controlados, tabaco o alcohol.</li>
        <li>Contenido sexual o servicios sexuales.</li>
        <li>Animales vivos, productos falsificados, documentos oficiales o datos personales de terceros.</li>
        <li>Cualquier cosa ilegal en México, engañosa, ofensiva o discriminatoria.</li>
      </ul>
      <p>
        Un filtro automático rechaza textos que mencionan artículos robados, armas, drogas o servicios sexuales. No detecta
        todo: lo demás lo revisamos cuando alguien lo reporta. Podemos quitar publicaciones que incumplan estas reglas, con
        o sin aviso previo.
      </p>

      <h2 id="tratos">4. Cómo se cierra y se paga un trato</h2>
      <ol>
        <li>Se ponen de acuerdo por el chat.</li>
        <li>Quien publica registra el trato con el precio final. En una renta también se muestra la fianza publicada.</li>
        <li>La otra persona lo confirma o lo rechaza. Mientras no lo confirme, cualquiera de las dos puede cancelarlo.</li>
        <li>
          Al confirmarlo, quien paga ve la CLABE y el nombre del titular de la cuenta de quien publica, y le transfiere
          directamente.
        </li>
      </ol>
      <ul>
        <li>
          <strong>Solo pagos digitales.</strong> El precio, la renta, la fianza y el servicio se pagan únicamente por
          transferencia SPEI. No se acepta efectivo.
        </li>
        <li>
          <strong>Bara Bara no recibe, no retiene y no puede devolver ese dinero.</strong> Tampoco comprueba que la
          transferencia se haya hecho: eso lo confirman ustedes.
        </li>
        <li>Para publicar una venta, renta o servicio necesitas registrar tu CLABE en tu perfil. El intercambio no la pide.</li>
      </ul>

      <h2 id="comisiones">5. Comisiones de Bara Bara</h2>
      <ul>
        <li>Publicar es gratis. Intercambiar no paga comisión.</li>
        <li>
          En venta, renta y servicios, quien publica le paga a Bara Bara <strong>5% del precio acordado</strong>. Quien
          compra, renta o contrata no paga comisión.
        </li>
        <li>
          La comisión se genera <strong>cuando la otra persona confirma el trato</strong>, no cuando llega el pago. En rentas
          y servicios se genera una por cada trato confirmado.
        </li>
        <li>En rentas se calcula solo sobre la tarifa. La fianza no paga comisión.</li>
        <li>
          Hay {COMMISSION_DUE_DAYS} días naturales para pagarla, contados desde la confirmación, por transferencia SPEI y con
          la referencia que te damos en “Comisiones”, dentro de tu perfil.
        </li>
        <li>
          Si una comisión vence sin pagarse, tus publicaciones dejan de aparecer en los listados y en el mapa, y no puedes
          publicar hasta que quede pagada.
        </li>
        <li>
          Un trato confirmado ya no se puede cancelar desde el sitio. Si se cae sin que haya habido pago ni entrega,
          escríbenos a {mail} antes de que venza la comisión y explícanos qué pasó. Lo revisaremos con las dos partes y, si
          se confirma, cancelaremos la comisión.
        </li>
      </ul>

      <h2 id="fianzas">6. Rentas y fianzas</h2>
      <p>
        La fianza (o depósito en garantía) es el dinero que puede pedir quien publica una renta para cubrir daños o la falta de
        devolución. Es opcional y su monto aparece en la publicación y antes de confirmar el trato.
      </p>
      <ul>
        <li>
          <strong>La fianza va directo a la cuenta de quien publica</strong>, junto con el pago de la renta. Bara Bara no la
          recibe, no la guarda, no la administra y no la asegura.
        </li>
        <li>
          <strong>Quien la recibió es quien debe devolverla.</strong> Debe hacerlo completa cuando el objeto regrese en las
          condiciones acordadas. Solo puede descontar daños o faltantes que pueda demostrar.
        </li>
        <li>
          <strong>Bara Bara no garantiza la devolución de la fianza</strong> y no la paga si la otra persona no la devuelve.
        </li>
      </ul>
      <p>Antes de transferir una fianza, dejen por escrito en el chat:</p>
      <ul>
        <li>la fecha y el lugar de devolución del objeto;</li>
        <li>en qué condiciones se entrega, con fotos que guarde cada quien;</li>
        <li>qué se puede descontar y cuánto;</li>
        <li>qué día y a qué cuenta se devolverá la fianza.</li>
      </ul>
      <p>
        Si no te la devuelven, guarda el chat y tu comprobante SPEI, usa “Reportar publicación” y escríbenos a {mail}. Podemos
        revisar el caso y suspender la cuenta, pero no podemos obligar a nadie a pagar ni recuperar el dinero. Conservas tu
        derecho de reclamar ante la autoridad que corresponda.
      </p>

      <h2>7. Entregas con repartidor</h2>
      <ul>
        <li>Cualquiera de las dos partes de un trato confirmado puede pedir un repartidor y proponer la tarifa.</li>
        <li>
          Los repartidores son otros usuarios con identidad verificada que deciden qué entregas aceptan. No son empleados ni
          representantes de Bara Bara.
        </li>
        <li>
          La tarifa se paga directo al repartidor. Bara Bara no cobra comisión por ella, no la recibe y no garantiza su pago.
        </li>
        <li>Bara Bara no transporta ni asegura los objetos. Acuerden puntos de encuentro públicos, no domicilios.</li>
      </ul>

      <h2>8. Cómo tratar con otras personas</h2>
      <ul>
        <li>Usa el chat de Bara Bara para acordar; tu correo nunca se comparte con otros usuarios.</li>
        <li>Revisa el objeto antes de transferir y, si se reúnen para la entrega, háganlo en lugares públicos.</li>
        <li>No transfieras si algo no te convence, aunque ya hayas confirmado, y nunca compartas contraseñas o códigos.</li>
        <li>Si algo te parece sospechoso, usa el botón “Reportar publicación”.</li>
      </ul>

      <h2>9. Responsabilidad</h2>
      <p>
        Bara Bara no garantiza la calidad, legalidad, seguridad ni entrega de lo publicado, ni que las partes cumplan lo que
        acuerdan, incluidos los pagos y la devolución de fianzas. En la medida que la ley lo permita, Bara Bara no responde por daños derivados de los tratos entre
        usuarios. Esto no limita los derechos que te da la Ley Federal de Protección al Consumidor.
      </p>

      <h2>10. Suspensión y cancelación</h2>
      <p>
        Podemos suspender o cancelar cuentas que incumplan estos términos, reciban reportes fundados o adeuden comisiones.
        Puedes cancelar tu cuenta cuando quieras escribiendo a {mail}; las comisiones pendientes se
        deben pagar de todas formas.
      </p>

      <h2>11. Contenido que subes</h2>
      <p>
        Sigues siendo dueño de tus textos y fotos. Nos das permiso de mostrarlos en Bara Bara (sitio, buscadores y redes de
        la comunidad) mientras tu publicación esté activa. Si la borras, deja de verse en el sitio, pero la conservamos para
        respaldar los chats, tratos y reportes relacionados.
      </p>

      <h2>12. Cambios y ley aplicable</h2>
      <p>
        Podemos actualizar estos términos; publicaremos la nueva versión aquí con su fecha y, si el cambio es importante, te
        avisaremos por correo o en el sitio antes de que se aplique. Estos términos se rigen por las leyes de los Estados Unidos Mexicanos. Para cualquier
        controversia, las partes se someten a los tribunales competentes del domicilio del responsable, sin perjuicio de la
        competencia de la PROFECO.
      </p>
    </LegalShell>
  );
}
