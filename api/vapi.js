import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY
);

// Limpia el RUT (quita puntos/espacios y deja formato 12345678-9)
function formatearRut(rut) {
  const limpio = String(rut).replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return limpio;
  return `${limpio.slice(0, -1)}-${limpio.slice(-1)}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  try {
    // Vapi API Request envía los parámetros directo en req.body
    const rutRecibido = req.body?.rut || req.body?.message?.toolCalls?.[0]?.function?.arguments?.rut;

    if (!rutRecibido) {
      return res.status(200).json({
        resultado: 'No recibí el RUT. Por favor pídale al paciente que lo repita.'
      });
    }

    const rutFormateado = formatearRut(rutRecibido);

    // 1. Buscar la cita pendiente del paciente en Supabase
    const { data: citas, error: errorBuscar } = await supabase
      .from('citas')
      .select('*')
      .eq('rut', rutFormateado)
      .neq('estado', 'cancelada')
      .limit(1);

    if (errorBuscar) throw errorBuscar;

    if (!citas || citas.length === 0) {
      return res.status(200).json({
        resultado: `No se encontró ninguna cita activa para el RUT ${rutFormateado}.`
      });
    }

    // 2. Actualizar el estado de la cita a 'cancelada'
    const cita = citas[0];
    const { error: errorUpdate } = await supabase
      .from('citas')
      .update({ estado: 'cancelada' })
      .eq('id', cita.id);

    if (errorUpdate) throw errorUpdate;

    return res.status(200).json({
      resultado: `Listo. La cita del paciente con RUT ${rutFormateado} fue cancelada correctamente.`
    });

  } catch (err) {
    console.error('Error en /api/vapi:', err);
    return res.status(200).json({
      resultado: 'Hubo un problema técnico al cancelar la cita. Pídale al paciente que intente más tarde.'
    });
  }
}