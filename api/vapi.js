import { createClient } from '@supabase/supabase-js';

import { enviarNotificacionCorreo } from './notificar.js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_ANON_KEY,
  { auth: { persistSession: false } }
);

// Normaliza fechas tipo "14/03/1948", "14-03-1948" o "1948-03-14" a "YYYY-MM-DD"
function normalizarFecha(fecha) {
  const texto = String(fecha || '').trim();
  const matchIso = texto.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (matchIso) {
    return `${matchIso[1]}-${matchIso[2].padStart(2, '0')}-${matchIso[3].padStart(2, '0')}`;
  }
  const matchLatam = texto.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (matchLatam) {
    return `${matchLatam[3]}-${matchLatam[2].padStart(2, '0')}-${matchLatam[1].padStart(2, '0')}`;
  }
  return texto;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  try {
    const args = req.body?.message?.toolCalls?.[0]?.function?.arguments || req.body || {};
    const { rut, fecha_nacimiento, token } = args;
    const fechaIso = normalizarFecha(fecha_nacimiento);

    // --- ACCIÓN 2: CANCELAR UNA CITA ESPECÍFICA USANDO SU TOKEN ---
    if (token) {
      if (!fechaIso) {
        return res.status(200).json({
          resultado: 'Falta la fecha de nacimiento para confirmar la cancelación.'
        });
      }

      const { data, error } = await supabase.rpc('actualizar_cita', {
        p_token: token,
        p_fecha_nac: fechaIso,
        p_accion: 'cancelar'
      });

      if (error) throw error;

      if (!data?.ok) {
        if (data?.bloqueado) {
          return res.status(200).json({
            resultado: 'Demasiados intentos fallidos. Por seguridad, el acceso quedó bloqueado por 15 minutos.'
          });
        }
        return res.status(200).json({
          resultado: `No se pudo cancelar la cita: ${data?.error || 'datos incorrectos'}.`
        });
      }
      try {
        await enviarNotificacionCorreo(token, 'cancelar');
        } catch (e) { console.error('Error correo Vapi:', e); }
      return res.status(200).json({
        resultado: 'Listo. La cita fue cancelada correctamente y quedó registrada en el sistema.'
      });
    }

    // --- ACCIÓN 1: VERIFICAR IDENTIDAD Y CONSULTAR CITAS ACTIVAS ---
    if (!rut || !fechaIso) {
      return res.status(200).json({
        resultado: 'Faltan datos. Pida al paciente su RUT y su fecha de nacimiento.'
      });
    }

    const { data, error } = await supabase.rpc('verificar_paciente', {
      p_rut: rut,
      p_fecha_nac: fechaIso
    });

    if (error) throw error;

    if (!data?.ok) {
      if (data?.bloqueado) {
        return res.status(200).json({
          resultado: 'Demasiados intentos fallidos. Por seguridad, el acceso quedó bloqueado por 15 minutos.'
        });
      }
      return res.status(200).json({
        resultado: `Los datos no coinciden con nuestros registros. Quedan ${data?.restantes ?? 'pocos'} intentos. Pida al paciente que verifique su RUT y fecha de nacimiento.`
      });
    }

    const citasActivas = (data.citas || []).filter((c) => c.estado !== 'Cancelada');

    if (citasActivas.length === 0) {
      return res.status(200).json({
        resultado: `Identidad verificada para ${data.nombre}, pero no tiene citas activas para cancelar.`
      });
    }

    const lista = citasActivas.map((c, i) =>
      `${i + 1}) ${c.tipo_atencion} el ${c.fecha} a las ${c.hora} con ${c.medico} en ${c.box} (token: ${c.token})`
    ).join(' | ');

    return res.status(200).json({
      resultado: `Identidad verificada para ${data.nombre}. Tiene ${citasActivas.length} cita(s) activa(s): ${lista}. NUNCA lea el token en voz alta. Si tiene 1 cita, pídale confirmación para cancelarla. Si tiene 2 o más, léale las fechas, horas y tipo de atención y pregúntele cuál desea cancelar.`
    });

  } catch (err) {
    console.error('Error en /api/vapi:', err);
    return res.status(200).json({
      resultado: 'Hubo un problema técnico al procesar la solicitud. Pídale al paciente que intente más tarde.'
    });
  }
}