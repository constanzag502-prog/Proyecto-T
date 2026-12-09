// =========================================================
// FUNCIÓN DEL SERVIDOR · Envía recordatorios por correo (Gmail) y WhatsApp (Twilio)
// Vercel la ejecuta sola una vez al día (ver vercel.json) o tú la abres a mano:
//   https://TU-SITIO.vercel.app/api/enviar-recordatorios?clave=TU_CRON_SECRET
// Opciones para probar:
//   &dias=3      -> busca citas en 3 días más (por defecto usa DIAS_ANTES, o 2)
//   &forzar=si   -> reenvía aunque ya se haya enviado antes
// Las claves secretas NO van aquí: se guardan en Vercel > Settings > Environment Variables
// =========================================================
import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

// Fecha de Chile en formato AAAA-MM-DD, sumando días
function fechaChile(diasExtra) {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
  const fecha = new Date(hoy + "T12:00:00Z");
  fecha.setUTCDate(fecha.getUTCDate() + diasExtra);
  return fecha.toISOString().slice(0, 10);
}

// "2026-12-14" -> "lunes 14 de diciembre"
function fechaLarga(iso) {
  return new Date(iso + "T12:00:00Z").toLocaleDateString("es-CL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC"
  });
}

function limpiar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function correoHtml(nombre, cita, link) {
  return `
  <div style="font-family:Arial,sans-serif;font-size:18px;color:#0d1826;max-width:560px">
    <div style="background:#0a3f7d;color:#ffffff;padding:16px 20px;border-radius:12px 12px 0 0">
      <table role="presentation" style="border-collapse:collapse">
        <tr>
          <td style="padding-right:14px;vertical-align:middle">
            <img src="https://portal-traumatologia.vercel.app/img/logo-hospital.png"
                 alt="Hospital San Pablo"
                 width="44" height="44"
                 style="display:block;background:#ffffff;border-radius:8px;padding:4px;object-fit:contain">
          </td>
          <td style="vertical-align:middle;color:#ffffff;font-family:Arial,sans-serif">
            <strong style="font-size:18px">Hospital San Pablo de Coquimbo</strong><br>
            <span style="font-size:15px">Policlínico de Traumatología</span>
          </td>
        </tr>
      </table>
    </div>
    <div style="border:2px solid #b9c7d8;border-top:0;padding:20px;border-radius:0 0 12px 12px">
      <p>Hola, ${limpiar(nombre)}.</p>
      <p>Le recordamos su hora de <strong>${limpiar(cita.tipo_atencion)}</strong>:</p>
      <p style="font-size:22px;margin:0"><strong>${limpiar(fechaLarga(cita.fecha))}</strong></p>
      <p style="font-size:36px;color:#0a4a8f;margin:4px 0"><strong>${limpiar(cita.hora.slice(0, 5))} hrs</strong></p>
      <p>${limpiar(cita.medico)} · ${limpiar(cita.box)}</p>
      <p>Por favor confirme si asistirá. Si no puede ir, cancele su hora para que otro paciente la pueda usar.</p>
      <p style="text-align:center;margin:28px 0">
        <a href="${link}" style="background:#0a4a8f;color:#ffffff;padding:16px 28px;border-radius:12px;text-decoration:none;font-weight:bold;font-size:20px;display:inline-block">
          Confirmar o cancelar mi hora
        </a>
      </p>
      <p style="font-size:14px;color:#3f4f63">Si el botón no funciona, copie este link en su navegador:<br>${link}</p>
      <p style="font-size:14px;color:#3f4f63">Prototipo académico, Proyecto Calidad UCN. Datos ficticios.</p>
    </div>
  </div>`;
}

export default async function handler(req, res) {
  // 1. Seguridad: solo se ejecuta con la clave correcta
  const secreto = process.env.CRON_SECRET;
  const autorizacion = req.headers["authorization"];
  const clave = req.query.clave;
  if (!secreto || (autorizacion !== `Bearer ${secreto}` && clave !== secreto)) {
    return res.status(401).json({ ok: false, error: "No autorizado" });
  }

  // 2. Revisar que estén las variables obligatorias
  const faltan = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SITE_URL"].filter((v) => !process.env[v]);
  if (faltan.length) {
    return res.status(500).json({ ok: false, error: "Faltan variables en Vercel: " + faltan.join(", ") });
  }

  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false }
  });

  const dias = Number(req.query.dias ?? process.env.DIAS_ANTES ?? 2);
  const fechaObjetivo = fechaChile(dias);
  const forzar = req.query.forzar === "si";

  // 3. Buscar las citas pendientes de esa fecha
  let consulta = db
    .from("citas")
    .select("id, fecha, hora, medico, box, tipo_atencion, token, pacientes(nombre, correo, telefono)")
    .eq("fecha", fechaObjetivo)
    .eq("estado", "Pendiente");
  if (!forzar) consulta = consulta.eq("recordatorio_enviado", false);

  const { data: citas, error } = await consulta;
  if (error) {
    return res.status(500).json({ ok: false, error: error.message });
  }

  // 4. Preparar el envío de correos (solo si están las variables de Gmail)
  const usaGmail = process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD;
  const correo = usaGmail
    ? nodemailer.createTransport({
        service: "gmail",
        auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
      })
    : null;

  // 5. WhatsApp con Twilio (solo si están las variables de Twilio)
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const tokenTwilio = process.env.TWILIO_AUTH_TOKEN;
  const desde = process.env.TWILIO_WHATSAPP_FROM; // sandbox: whatsapp:+14155238886
  const usaWhatsapp = sid && tokenTwilio && desde;

  const sitio = process.env.SITE_URL.replace(/\/$/, "");
  const resultados = [];

  for (const cita of citas) {
    const paciente = cita.pacientes;
    const nombre = paciente.nombre.split(" ")[0];
    const link = `${sitio}/?t=${cita.token}`;
    const hora = cita.hora.slice(0, 5);
    const texto =
      `Hola ${nombre}, le recordamos su hora de ${cita.tipo_atencion} en Traumatología del Hospital San Pablo ` +
      `el ${fechaLarga(cita.fecha)} a las ${hora} hrs (${cita.medico}, ${cita.box}). ` +
      `Confirme o cancele aquí: ${link}`;

    const resultado = { cita: cita.id, paciente: nombre, correo: "no enviado", whatsapp: "no enviado" };

    if (correo && paciente.correo) {
      try {
        await correo.sendMail({
          from: `"Traumatología Hospital San Pablo" <${process.env.GMAIL_USER}>`,
          to: paciente.correo,
          subject: `Recordatorio: su hora de traumatología el ${fechaLarga(cita.fecha)}`,
          text: texto,
          html: correoHtml(nombre, cita, link)
        });
        resultado.correo = "enviado";
      } catch (e) {
        resultado.correo = "error: " + e.message;
      }
    }

    if (usaWhatsapp && paciente.telefono) {
      try {
        const respuesta = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
          method: "POST",
          headers: {
            Authorization: "Basic " + Buffer.from(`${sid}:${tokenTwilio}`).toString("base64"),
            "Content-Type": "application/x-www-form-urlencoded"
          },
          body: new URLSearchParams({ From: desde, To: `whatsapp:${paciente.telefono}`, Body: texto })
        });
        const datos = await respuesta.json();
        resultado.whatsapp = respuesta.ok ? "enviado" : "error: " + (datos.message || respuesta.status);
      } catch (e) {
        resultado.whatsapp = "error: " + e.message;
      }
    }

    if (resultado.correo === "enviado" || resultado.whatsapp === "enviado") {
      await db.from("citas").update({ recordatorio_enviado: true }).eq("id", cita.id);
    }
    resultados.push(resultado);
  }

  return res.status(200).json({
    ok: true,
    fecha_buscada: fechaObjetivo,
    citas_encontradas: citas.length,
    gmail_activo: Boolean(correo),
    whatsapp_activo: Boolean(usaWhatsapp),
    resultados
  });
}