import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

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

function correoComprobanteHtml(nombre, cita, esCancelada, link) {
  const titulo = esCancelada ? "Su hora fue cancelada" : "Su hora quedó confirmada";
  const colorBadge = esCancelada ? "#b91c1c" : "#0b6b3a";
  const textoBadge = esCancelada ? "ANULADA" : "CONFIRMADA";
  const mensaje = esCancelada
    ? "Gracias por avisarnos. Su hora quedó liberada para otro paciente. Si más adelante necesita una nueva hora, puede solicitarla en el SOME."
    : "Recuerde llegar con anticipación y traer su cédula de identidad el día de su atención.";

  const bloqueCancelar = esCancelada
    ? ""
    : `
      <p style="margin-top:24px;margin-bottom:12px">Si surge algún imprevisto y no puede asistir, por favor libere su hora aquí:</p>
      <p style="text-align:center;margin:20px 0">
        <a href="${link}" style="background:#b91c1c;color:#ffffff;padding:14px 24px;border-radius:10px;text-decoration:none;font-weight:bold;font-size:18px;display:inline-block">
          Cancelar mi hora
        </a>
      </p>
      <p style="font-size:14px;color:#3f4f63">Si el botón no funciona, copie este link en su navegador:<br>${link}</p>
    `;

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
      <p style="margin-top:0">
        <span style="background:${colorBadge};color:#ffffff;padding:4px 10px;border-radius:6px;font-size:14px;font-weight:bold">
          ${textoBadge}
        </span>
      </p>
      <h2 style="margin:12px 0 8px">${titulo}</h2>
      <p>Hola, ${limpiar(nombre)}.</p>
      <p>Le enviamos el comprobante de su hora de <strong>${limpiar(cita.tipo_atencion)}</strong>:</p>
      <p style="font-size:22px;margin:0"><strong>${limpiar(fechaLarga(cita.fecha))}</strong></p>
      <p style="font-size:32px;color:#0a4a8f;margin:4px 0"><strong>${limpiar(cita.hora.slice(0, 5))} hrs</strong></p>
      <p>${limpiar(cita.medico)} · ${limpiar(cita.box)}</p>
      <p>${mensaje}</p>
      ${bloqueCancelar}
      <p style="font-size:14px;color:#3f4f63;margin-top:24px">Prototipo académico, Proyecto Calidad UCN. Datos ficticios.</p>
    </div>
  </div>`;
}

export async function enviarNotificacionCorreo(token, accion) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return;

  const db = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY,
    { auth: { persistSession: false } }
  );

  const { data: cita, error } = await db
    .from("citas")
    .select("fecha, hora, medico, box, tipo_atencion, estado, pacientes(nombre, correo)")
    .eq("token", token)
    .maybeSingle();

  if (error || !cita || !cita.pacientes?.correo) return;

  const paciente = cita.pacientes;
  const nombre = paciente.nombre.split(" ")[0];
  const esCancelada = accion === "cancelar" || cita.estado === "Cancelada";
  const sitio = (process.env.SITE_URL || "https://portal-traumatologia.vercel.app").replace(/\/$/, "");
  const link = `${sitio}/?t=${token}`;

  const correo = nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
  });

  const asunto = esCancelada
    ? `Comprobante de cancelación: hora de traumatología (${fechaLarga(cita.fecha)})`
    : `Comprobante de confirmación: hora de traumatología (${fechaLarga(cita.fecha)})`;

  const texto = esCancelada
    ? `Hola ${nombre}, su hora de ${cita.tipo_atencion} el ${fechaLarga(cita.fecha)} a las ${cita.hora.slice(0, 5)} hrs fue cancelada correctamente.`
    : `Hola ${nombre}, su hora de ${cita.tipo_atencion} el ${fechaLarga(cita.fecha)} a las ${cita.hora.slice(0, 5)} hrs (${cita.medico}, ${cita.box}) quedó confirmada. Si no puede asistir, puede cancelarla aquí: ${link}`;

  await correo.sendMail({
    from: `"Traumatología Hospital San Pablo" <${process.env.GMAIL_USER}>`,
    to: paciente.correo,
    subject: asunto,
    text: texto,
    html: correoComprobanteHtml(nombre, cita, esCancelada, link)
  });
}

// Endpoint que llama la página web (js/app.js)
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Método no permitido" });
  }
  try {
    const { token, accion } = req.body || {};
    if (!token) return res.status(400).json({ ok: false, error: "Falta token" });

    await enviarNotificacionCorreo(token, accion);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Error enviando comprobante:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
}