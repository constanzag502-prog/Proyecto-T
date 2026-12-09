import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_ANON_KEY,
  { auth: { persistSession: false } }
);

// Limpia el RUT y devuelve formato 12345678-9
function formatearRut(rut) {
  const limpio = String(rut).replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return limpio;
  return `${limpio.slice(0, -1)}-${limpio.slice(-1)}`;
}

// Convierte 12345678-9 a 12.345.678-9 (por si en Supabase está guardado con puntos)
function formatearRutConPuntos(rutSinPuntos) {
  const [cuerpo, dv] = rutSinPuntos.split('-');
  if (!dv) return rutSinPuntos;
  const conPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${conPuntos}-${dv}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  try {
    const rutRecibido =
      req.body?.rut ||
      req.body?.message?.toolCalls?.[0]?.function?.arguments?.rut;

    if (!rutRecibido) {
      return res.status(200).json({
        resultado: 'No recibí el RUT. Por favor pídale al paciente que lo repita.'
      });
    }

    const rutSinPuntos = formatearRut(rutRecibido);
    const rutConPuntos = formatearRutConPuntos(rutSinPuntos);

    // 1. Buscar al paciente en la tabla 'pacientes'
    const { data: paciente, error: errorPaciente } = await supabase
      .from('pacientes')
      .select('id, nombre')
      .or(`rut.eq.${rutSinPuntos},rut.eq.${rutConPuntos}`)
      .maybeSingle();

    if (errorPaciente) throw errorPaciente;

    if (!paciente) {
      return res.status(200).json({
        resultado: `No se encontró ningún paciente registrado con el RUT ${rutSinPuntos}.`
      });
    }

    // 2. Buscar su cita activa en la tabla 'citas' usando paciente_id
    const { data: cita, error: errorBuscar } = await supabase
      .from('citas')
      .select('id, fecha, hora')
      .eq('paciente_id', paciente.id)
      .neq('estado', 'Cancelada')
      .neq('estado', 'cancelada')
      .order('fecha', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (errorBuscar) throw errorBuscar;

    if (!cita) {
      return res.status(200).json({
        resultado: `El paciente ${paciente.nombre} no tiene citas activas para cancelar.`
      });
    }

    // 3. Actualizar el estado de la cita a 'Cancelada'
    const { error: errorUpdate } = await supabase
      .from('citas')
      .update({ estado: 'Cancelada' })
      .eq('id', cita.id);

    if (errorUpdate) throw errorUpdate;

    const hora = cita.hora ? cita.hora.slice(0, 5) : '';
    return res.status(200).json({
      resultado: `Listo. La cita de ${paciente.nombre} para el ${cita.fecha} a las ${hora} horas fue cancelada correctamente.`
    });

  } catch (err) {
    console.error('Error en /api/vapi:', err);
    return res.status(200).json({
      resultado: 'Hubo un problema técnico al cancelar la cita. Pídale al paciente que intente más tarde.'
    });
  }
}