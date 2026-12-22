import type { Metadata } from 'next';
import { LegalShell } from '@/components/Legal/LegalShell';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Aviso de privacidad · Bara Bara',
  description: 'Qué datos recaba Bara Bara, para qué los usa y cómo ejercer tus derechos ARCO.',
  alternates: { canonical: '/privacidad' },
};

export default function PrivacidadPage() {
  const mail = <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>;
  return (
    <LegalShell current="/privacidad" title="Aviso de privacidad integral">
      <p>
        Este aviso se emite conforme a la Ley Federal de Protección de Datos Personales en Posesión de los Particulares
        (LFPDPPP), publicada en el Diario Oficial de la Federación el 20 de marzo de 2025.
      </p>

      <h2>1. Quién es responsable de tus datos</h2>
      <p>
        {LEGAL.responsible}, con domicilio en {LEGAL.address} (en adelante, “Bara Bara”), es responsable del tratamiento
        de tus datos personales. Contacto: {mail}.
      </p>

      <h2>2. Qué datos recabamos</h2>
      <ul>
        <li>
          <strong>Cuenta:</strong> nombre o apodo, correo electrónico, contraseña (guardada de forma que nadie puede
          leerla, ni nosotros), la fecha en que aceptaste los términos y, si la das, tu colonia.
        </li>
        <li>
          <strong>Publicaciones y mensajes:</strong> lo que publicas (textos y fotos), los mensajes que envías por el
          chat, los tratos que registras (precio, fianza y comisión), lo que guardas en “Guardados” y los reportes que haces
          o que otras personas hacen sobre ti.
        </li>
        <li>
          <strong>Ubicación (opcional):</strong> la zona aproximada que eliges para tus publicaciones, que guardamos en un
          cuadro de unos 300 metros; los puntos de encuentro de una entrega; y, si eres repartidor, tu zona de trabajo y tu
          posición en vivo mientras llevas un pedido. Tu navegador te pide permiso antes de compartir tu posición. Si la
          usas para centrar el mapa general, Bara Bara no la recibe.
        </li>
        <li>
          <strong>Verificación de identidad (opcional; necesaria para ser repartidor):</strong> fotografía de tu INE por ambos lados y un comprobante de
          domicilio. La INE contiene datos de identificación (nombre, domicilio, CURP, fecha de nacimiento, fotografía y
          firma). <strong>No recabamos datos personales sensibles</strong> en términos de la LFPDPPP; la fotografía de tu
          rostro se usa solo para confirmar que la identificación es tuya.
        </li>
        <li>
          <strong>Pagos de comisiones:</strong> referencia de pago, monto y el comprobante de transferencia que subes.
          No guardamos números de tarjeta ni contraseñas bancarias.
        </li>
        <li>
          <strong>Cuenta para recibir pagos:</strong> CLABE y nombre del titular que registras para vender, rentar u
          ofrecer servicios. Son datos financieros: al guardarlos en tu perfil nos das tu consentimiento expreso para
          tratarlos y mostrarlos a quien confirma un trato contigo. Puedes borrarlos de tu perfil cuando quieras.
        </li>
        <li>
          <strong>Datos técnicos:</strong> dirección IP y datos del navegador, usados para seguridad (límite de intentos y
          prevención de abuso) y para detectar errores.
        </li>
      </ul>

      <h2>3. Para qué los usamos</h2>
      <p>Finalidades necesarias para darte el servicio:</p>
      <ol>
        <li>Crear y administrar tu cuenta e iniciar sesión.</li>
        <li>Mostrar tus publicaciones y permitir que otras personas te contacten por el chat.</li>
        <li>Registrar tratos y mostrar a quien paga la cuenta a la que debe transferir.</li>
        <li>Calcular, cobrar y conciliar la comisión de 5% en venta, renta y servicios.</li>
        <li>Mostrar publicaciones y repartidores en el mapa, y coordinar y seguir las entregas.</li>
        <li>Verificar tu identidad y domicilio cuando lo solicitas, para otorgarte la insignia “Verificado”.</li>
        <li>Prevenir fraudes, atender reportes, moderar contenido y suspender cuentas que incumplan los términos.</li>
        <li>Enviarte correos operativos (recuperar tu contraseña o avisarte de algo importante sobre tu cuenta).</li>
        <li>Cumplir obligaciones legales y atender requerimientos de autoridades competentes.</li>
      </ol>
      <p>
        No usamos tus datos para publicidad de terceros ni los vendemos. Si en el futuro quisiéramos usarlos para una
        finalidad distinta, te pediremos tu consentimiento antes.
      </p>

      <h2>4. Qué ven otras personas</h2>
      <p>
        Cualquier persona, incluso sin cuenta, puede ver tu nombre o apodo, tu colonia, tus publicaciones y su zona
        aproximada, tu reputación y tus insignias (“Verificado” y “Vecino Confiable”, que indica que pagas a tiempo tus
        comisiones). Además:
      </p>
      <ul>
        <li>
          <strong>Quien confirma un trato contigo y te va a pagar</strong> ve tu CLABE y el nombre del titular. Tú no ves
          los datos bancarios de esa persona.
        </li>
        <li>
          <strong>Si te pones en línea como repartidor</strong>, el mapa público muestra tu primer nombre, tu transporte y tu
          zona aproximada, nunca tu posición real.
        </li>
        <li>
          <strong>En una entrega</strong>, comprador, vendedor y repartidor asignado ven los puntos de encuentro, las notas y,
          mientras el pedido va en camino, la posición del repartidor. Antes de aceptar, los repartidores solo ven zonas
          aproximadas.
        </li>
        <li>
          <strong>Quien administra Bara Bara</strong> puede ver tu correo, tus documentos de verificación, tus comprobantes de
          comisión y los reportes para revisarlos.
        </li>
      </ul>
      <p>
        <strong>Nunca</strong> mostramos a otros usuarios tu correo, tus documentos de identidad ni tus comprobantes. No
        escribas tu domicilio ni tu teléfono en publicaciones, chats o puntos de encuentro.
      </p>

      <h2>5. Dónde se guardan y con quién se comparten</h2>
      <p>
        Para operar usamos proveedores que tratan datos por cuenta nuestra (encargados), con servidores que pueden estar
        fuera de México:
      </p>
      <ul>
        <li>MongoDB Atlas: base de datos.</li>
        <li>ImageKit: almacenamiento de fotos. Los documentos de identidad y comprobantes se guardan en una carpeta privada, accesible solo con enlaces temporales para revisión.</li>
        <li>Vercel y Railway: alojamiento del sitio y del servidor.</li>
        <li>Resend: envío de correos.</li>
        <li>Sentry: registro de errores técnicos, cuando está activado.</li>
      </ul>
      <p>
        El mapa se carga desde OpenFreeMap: al abrirlo, tu navegador se conecta a ese servicio, que recibe tu dirección IP y
        la zona del mapa que ves.
      </p>
      <p>
        Aparte de lo que ven
        otros usuarios según la sección 4, solo comunicaremos tus datos a terceros sin tu consentimiento en los casos que
        permite el artículo 36 de la LFPDPPP, por ejemplo cuando una autoridad competente lo exija.
      </p>

      <h2>6. Cuánto tiempo los conservamos</h2>
      <ul>
        <li>Datos de cuenta y publicaciones: mientras tu cuenta esté activa y hasta 12 meses después de cancelarla.</li>
        <li>Documentos de verificación: hasta 12 meses después de revisarlos, o antes si cancelas tu cuenta.</li>
        <li>
          Entregas: el recorrido y la última posición del repartidor se borran al entregar o cancelar. Conservamos los puntos
          de encuentro, la tarifa y la distancia total como parte del trato.
        </li>
        <li>Publicaciones que borras: dejan de verse de inmediato, pero las conservamos con el resto de tu cuenta.</li>
        <li>Información de pagos y tratos: el plazo que exijan las leyes fiscales y mercantiles (hasta 5 años).</li>
      </ul>
      <p>
        El borrado de cuentas y documentos lo hacemos manualmente: cuando nos lo pides o cuando se cumple el plazo. Antes de
        borrarlos podemos mantenerlos bloqueados el tiempo que marque la ley, solo para atender posibles responsabilidades.
      </p>

      <h2>7. Tus derechos ARCO y cómo revocar tu consentimiento</h2>
      <p>
        Puedes <strong>acceder</strong> a tus datos, <strong>rectificarlos</strong>, pedir su <strong>cancelación</strong>{' '}
        u <strong>oponerte</strong> a su uso, así como revocar tu consentimiento o limitar su uso. Escribe a {mail} desde el
        correo de tu cuenta con:
      </p>
      <ol>
        <li>Tu nombre, el correo de tu cuenta y dónde quieres recibir la respuesta.</li>
        <li>Una copia de tu identificación (o la de tu representante y el documento que lo acredite).</li>
        <li>Qué derecho quieres ejercer y sobre qué datos.</li>
      </ol>
      <p>
        Te responderemos en un máximo de 20 días hábiles y, si procede, lo haremos efectivo dentro de los 15 días hábiles
        siguientes; la ley permite ampliar una vez cada plazo si se justifica. Es gratis, salvo gastos de copias o envío. Tu
        nombre, colonia y CLABE los puedes cambiar en cualquier momento desde “Editar perfil”. Si consideras que
        tu derecho no fue atendido, puedes acudir a la Secretaría Anticorrupción y Buen Gobierno, que es la autoridad en
        protección de datos personales.
      </p>

      <h2>8. Cookies</h2>
      <p>
        Usamos una sola cookie propia (<code>bb_session</code>), necesaria para mantener tu sesión. No usamos cookies de
        publicidad ni de rastreo de terceros.
      </p>

      <h2>9. Cambios a este aviso</h2>
      <p>
        Publicaremos cualquier cambio en esta página con su fecha de actualización. Si el cambio es importante, te
        avisaremos por correo o al entrar al sitio.
      </p>
    </LegalShell>
  );
}
