// =========================================================
// APP · Portal Traumatología
// Controla las pantallas: RUT -> fecha de nacimiento -> horas -> confirmar/anular
// También funciona entrando desde el link del recordatorio (?t=codigo)
// =========================================================

// ---------- 1. Conexión con Supabase ----------
const configurado =
  window.CONFIG &&
  !window.CONFIG.SUPABASE_URL.includes("TU-PROYECTO") &&
  !window.CONFIG.SUPABASE_KEY.includes("PEGA_AQUI");

const db = configurado
  ? window.supabase.createClient(window.CONFIG.SUPABASE_URL, window.CONFIG.SUPABASE_KEY)
  : null;

// ---------- 2. Estado de la página ----------
const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
];

let estado = {
  modo: "rut",          // "rut" o "link"
  token: null,          // código que viene en el link del recordatorio
  rut: "",
  fechaNac: "",         // formato AAAA-MM-DD
  nombre: "",
  citas: [],
  accion: null          // { token, tipo: "confirmar" | "cancelar" }
};

const app = document.getElementById("app");

// ---------- 3. Utilidades ----------

// Evita que un texto se interprete como código HTML
function limpiar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Calcula el dígito verificador de un RUT chileno (módulo 11)
function digitoVerificador(cuerpo) {
  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return "0";
  if (resto === 10) return "K";
  return String(resto);
}

// Revisa el RUT. Devuelve "12345678-5" si es válido, o null si no lo es
function validarRut(texto) {
  const limpio = String(texto).toUpperCase().replace(/[^0-9K]/g, "");
  if (limpio.length < 2) return null;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  if (!/^\d+$/.test(cuerpo)) return null;
  if (digitoVerificador(cuerpo) !== dv) return null;
  return cuerpo + "-" + dv;
}

// "2026-12-14" -> "Lunes 14 de diciembre"
function fechaLarga(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  const fecha = new Date(a, m - 1, d);
  const texto = fecha.toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function barraPasos(paso) {
  let barras = "";
  for (let i = 1; i <= 3; i++) {
    barras += `<span class="pasos__barra ${i <= paso ? "pasos__barra--activa" : ""}"></span>`;
  }
  return `<div class="pasos" aria-label="Paso ${paso} de 3"><span>Paso ${paso} de 3</span>${barras}</div>`;
}

function claseEstado(est) {
  if (est === "Confirmada") return "estado--confirmada";
  if (est === "Cancelada") return "estado--cancelada";
  return "estado--pendiente";
}

function textoEstado(est) {
  if (est === "Confirmada") return "Confirmada";
  if (est === "Cancelada") return "Anulada";
  return "Sin confirmar";
}

function mostrar(html) {
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

function errorConexion() {
  return "No pudimos conectarnos. Revise su conexión a internet e intente de nuevo.";
}

// ---------- 4. Pantallas ----------

// Aviso si falta configurar Supabase (solo lo ve quien programa)
function pantallaSinConfigurar() {
  mostrar(`
    <h1>Falta conectar la base de datos</h1>
    <p>Abra el archivo <strong>js/config.js</strong> y pegue la URL y la clave pública de su proyecto Supabase.</p>
  `);
}

// PASO 1: pedir el RUT
function pantallaRut(error = "") {
  estado.modo = "rut";
  mostrar(`
    ${barraPasos(1)}
    <h1>Confirme o anule su hora de traumatología</h1>
    <p>Si no puede asistir, avísenos aquí. Su hora quedará libre para otro paciente que la necesita. No necesita ir al hospital.</p>
    <form id="formRut" novalidate>
      <label class="etiqueta" for="rut">Escriba su RUT</label>
      <span class="ayuda" id="rutAyuda">Con el número o la letra K del final. Ejemplo: 12.345.678-5</span>
      <input class="campo" id="rut" name="rut" autocomplete="off" inputmode="text"
             aria-describedby="rutAyuda" value="${limpiar(estado.rut)}">
      ${error ? `<div class="mensaje mensaje--error" role="alert">${limpiar(error)}</div>` : ""}
      <button class="boton boton--principal" type="submit">Continuar</button>
    </form>
  `);

  document.getElementById("formRut").addEventListener("submit", (e) => {
    e.preventDefault();
    const escrito = document.getElementById("rut").value;
    estado.rut = escrito;
    const rut = validarRut(escrito);
    if (!rut) {
      pantallaRut("El RUT no es válido. Revise los números y el dígito final.");
      return;
    }
    estado.rut = rut;
    pantallaFecha();
  });
}

// PASO 2: pedir la fecha de nacimiento
function pantallaFecha(error = "") {
  const opcionesMes = MESES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("");
  const intro = estado.modo === "link"
    ? `<p>Usted abrió el link de su recordatorio. Para proteger sus datos, confirme su fecha de nacimiento.</p>`
    : `<p>Por su seguridad, escriba su fecha de nacimiento. Así nadie más puede cambiar su hora.</p>`;

  mostrar(`
    ${barraPasos(2)}
    <h1>Confirme que es usted</h1>
    ${intro}
    <form id="formFecha" novalidate>
      <div class="fecha">
        <div>
          <label for="dia">Día</label>
          <input class="campo" id="dia" inputmode="numeric" maxlength="2" autocomplete="bday-day">
        </div>
        <div>
          <label for="mes">Mes</label>
          <select class="campo" id="mes" autocomplete="bday-month">
            <option value="">Elija</option>
            ${opcionesMes}
          </select>
        </div>
        <div>
          <label for="anio">Año</label>
          <input class="campo" id="anio" inputmode="numeric" maxlength="4" autocomplete="bday-year">
        </div>
      </div>
      ${error ? `<div class="mensaje mensaje--error" role="alert">${limpiar(error)}</div>` : ""}
      <button class="boton boton--principal" type="submit" id="botonVerificar">Verificar</button>
    </form>
    ${estado.modo === "rut" ? `<button class="boton boton--secundario" type="button" id="botonVolver">Volver</button>` : ""}
  `);

  const volver = document.getElementById("botonVolver");
  if (volver) volver.addEventListener("click", () => pantallaRut());

  document.getElementById("formFecha").addEventListener("submit", async (e) => {
    e.preventDefault();
    const dia = Number(document.getElementById("dia").value);
    const mes = Number(document.getElementById("mes").value);
    const anio = Number(document.getElementById("anio").value);

    if (!dia || !mes || !anio) {
      pantallaFecha("Complete el día, el mes y el año.");
      return;
    }
    const prueba = new Date(anio, mes - 1, dia);
    const esFechaReal = prueba.getFullYear() === anio && prueba.getMonth() === mes - 1 && prueba.getDate() === dia;
    if (!esFechaReal || anio < 1900 || anio > new Date().getFullYear()) {
      pantallaFecha("Esa fecha no existe. Revise el día, el mes y el año.");
      return;
    }

    estado.fechaNac = `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    const boton = document.getElementById("botonVerificar");
    boton.disabled = true;
    boton.textContent = "Verificando...";
    await verificar();
  });
}

// Consulta a la base de datos si el RUT/link y la fecha coinciden
async function verificar() {
  let respuesta;
  try {
    if (estado.modo === "link") {
      respuesta = await db.rpc("verificar_por_token", { p_token: estado.token, p_fecha_nac: estado.fechaNac });
    } else {
      respuesta = await db.rpc("verificar_paciente", { p_rut: estado.rut, p_fecha_nac: estado.fechaNac });
    }
  } catch (err) {
    pantallaFecha(errorConexion());
    return;
  }

  if (respuesta.error) {
    console.error(respuesta.error);
    pantallaFecha(errorConexion());
    return;
  }

  const r = respuesta.data;
  if (r.ok) {
    estado.nombre = r.nombre;
    estado.citas = r.citas;
    pantallaCitas();
  } else if (r.bloqueado) {
    pantallaBloqueado();
  } else if (r.link_invalido) {
    pantallaLinkInvalido();
  } else {
    const quedan = r.restantes;
    const textoIntentos = quedan === 1 ? "Le queda 1 intento." : `Le quedan ${quedan} intentos.`;
    const revisar = estado.modo === "rut" ? "Revise su RUT y su fecha de nacimiento." : "Revise su fecha de nacimiento.";
    pantallaFecha(`Los datos no coinciden con nuestros registros. ${revisar} ${textoIntentos}`);
  }
}

// PASO 3: mostrar las horas del paciente
function pantallaCitas() {
  let citas = [...estado.citas];
  // Si entró por el link, la hora del link aparece primero
  if (estado.modo === "link") {
    citas.sort((a, b) => (a.token === estado.token ? -1 : b.token === estado.token ? 1 : 0));
  }

  let tarjetas = "";
  if (citas.length === 0) {
    tarjetas = `<div class="mensaje mensaje--info">No tiene horas agendadas desde hoy en adelante.</div>`;
  }

  for (const c of citas) {
    const destacada = estado.modo === "link" && c.token === estado.token;
    let acciones = "";
    if (c.estado === "Pendiente") {
      acciones = `
        <button class="boton boton--confirmar" type="button" data-accion="confirmar" data-token="${limpiar(c.token)}">Confirmar hora</button>
        <button class="boton boton--cancelar" type="button" data-accion="cancelar" data-token="${limpiar(c.token)}">Cancelar hora</button>`;
    } else if (c.estado === "Confirmada") {
      acciones = `
        <p class="texto-suave">Usted ya confirmó esta hora. Si le surge un imprevisto, todavía puede anularla.</p>
        <button class="boton boton--cancelar" type="button" data-accion="cancelar" data-token="${limpiar(c.token)}">Cancelar hora</button>`;
    } else {
      acciones = `<p class="texto-suave">Esta hora fue anulada. Si necesita una nueva, pídala en el SOME.</p>`;
    }

    tarjetas += `
      <article class="cita ${destacada ? "cita--destacada" : ""}">
        <div class="cita__cabecera">
          <span class="cita__tipo">${limpiar(c.tipo_atencion)}</span>
          <span class="estado ${claseEstado(c.estado)}">${textoEstado(c.estado)}</span>
        </div>
        <div class="cita__cuerpo">
          <p class="cita__fecha">${limpiar(fechaLarga(c.fecha))}</p>
          <p class="cita__hora">${limpiar(c.hora)} hrs</p>
          <p class="cita__detalle">${limpiar(c.medico)} · ${limpiar(c.box)}</p>
        </div>
        <div class="cita__acciones">${acciones}</div>
      </article>`;
  }

  mostrar(`
    ${barraPasos(3)}
    <div class="saludo">
      <span>Hola, <strong>${limpiar(estado.nombre)}</strong></span>
      <button class="enlace" type="button" id="botonSalir">Salir</button>
    </div>
    <h1>Sus horas de traumatología</h1>
    ${tarjetas}
  `);

  document.getElementById("botonSalir").addEventListener("click", salir);
  app.querySelectorAll("[data-accion]").forEach((boton) => {
    boton.addEventListener("click", () => {
      estado.accion = { token: boton.dataset.token, tipo: boton.dataset.accion };
      pantallaSeguro();
    });
  });
}

// Pantalla "¿Está seguro?" para evitar errores
function pantallaSeguro(error = "") {
  const c = estado.citas.find((x) => x.token === estado.accion.token);
  const cancelar = estado.accion.tipo === "cancelar";

  mostrar(`
    <h1>${cancelar ? "¿Está seguro de cancelar esta hora?" : "¿Confirma que asistirá a esta hora?"}</h1>
    <article class="cita">
      <div class="cita__cabecera"><span class="cita__tipo">${limpiar(c.tipo_atencion)}</span></div>
      <div class="cita__cuerpo">
        <p class="cita__fecha">${limpiar(fechaLarga(c.fecha))}</p>
        <p class="cita__hora">${limpiar(c.hora)} hrs</p>
        <p class="cita__detalle">${limpiar(c.medico)} · ${limpiar(c.box)}</p>
      </div>
    </article>
    <p>${cancelar
      ? "Al cancelarla, la hora se entregará a otro paciente. Si después necesita una nueva hora, deberá pedirla en el SOME."
      : "Recuerde llegar con anticipación y traer su cédula de identidad."}</p>
    ${error ? `<div class="mensaje mensaje--error" role="alert">${limpiar(error)}</div>` : ""}
    <button class="boton ${cancelar ? "boton--cancelar" : "boton--confirmar"}" type="button" id="botonSi">
      ${cancelar ? "Sí, cancelar mi hora" : "Sí, confirmo que asistiré"}
    </button>
    <button class="boton boton--secundario" type="button" id="botonNo">No, volver atrás</button>
  `);

  document.getElementById("botonNo").addEventListener("click", pantallaCitas);
  document.getElementById("botonSi").addEventListener("click", async (e) => {
    const boton = e.currentTarget;
    boton.disabled = true;
    boton.textContent = "Guardando...";
    await guardarAccion();
  });
}

// Guarda la confirmación o cancelación en la base de datos
async function guardarAccion() {
  let respuesta;
  try {
    respuesta = await db.rpc("actualizar_cita", {
      p_token: estado.accion.token,
      p_fecha_nac: estado.fechaNac,
      p_accion: estado.accion.tipo
    });
  } catch (err) {
    pantallaSeguro(errorConexion());
    return;
  }

  if (respuesta.error) {
    console.error(respuesta.error);
    pantallaSeguro(errorConexion());
    return;
  }

  const r = respuesta.data;
  if (r.ok) {
    const c = estado.citas.find((x) => x.token === estado.accion.token);
    c.estado = r.estado;
    fetch("/api/notificar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: estado.accion.token, accion: estado.accion.tipo })
    }).catch(() => {});
    pantallaResultado(c);
  } else if (r.bloqueado) {
    pantallaBloqueado();
  } else {
    pantallaSeguro(r.error || "No se pudo guardar el cambio. Intente de nuevo.");
  }
}

// Resultado final
function pantallaResultado(c) {
  const cancelada = c.estado === "Cancelada";
  const color = cancelada ? "#0a4a8f" : "#0b6b3a";
  const fondo = cancelada ? "#e8f0fa" : "#e3f3ea";

  mostrar(`
    <div class="resultado">
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <circle cx="48" cy="48" r="46" fill="${fondo}"/>
        <path d="M29 49l13 13 25-27" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <h1>${cancelada ? "Su hora fue cancelada" : "Su hora quedó confirmada"}</h1>
      <p>${cancelada
        ? "Gracias por avisar. Ahora otro paciente podrá atenderse en ese horario."
        : `Le esperamos el ${limpiar(fechaLarga(c.fecha).toLowerCase())} a las ${limpiar(c.hora)} hrs en el ${limpiar(c.box)}.`}</p>
    </div>
    <button class="boton boton--principal" type="button" id="botonOtras">Ver mis horas</button>
    <button class="boton boton--secundario" type="button" id="botonSalir">Salir</button>
  `);

  document.getElementById("botonOtras").addEventListener("click", pantallaCitas);
  document.getElementById("botonSalir").addEventListener("click", salir);
}

function pantallaBloqueado() {
  mostrar(`
    <h1>Acceso bloqueado por seguridad</h1>
    <p>Los datos no coincidieron varias veces. Para proteger su información, el ingreso quedó bloqueado por 15 minutos.</p>
    <p>Si necesita ayuda, acérquese a la ventanilla del SOME.</p>
    <button class="boton boton--principal" type="button" id="botonInicio">Volver al inicio</button>
  `);
  document.getElementById("botonInicio").addEventListener("click", salir);
}

function pantallaLinkInvalido() {
  mostrar(`
    <h1>Este link no es válido</h1>
    <p>Puede que esté incompleto o que la hora ya no exista. Puede ingresar con su RUT.</p>
    <button class="boton boton--principal" type="button" id="botonInicio">Ingresar con mi RUT</button>
  `);
  document.getElementById("botonInicio").addEventListener("click", salir);
}

// Borra los datos de la pantalla y vuelve al inicio (importante en computadores compartidos)
function salir() {
  estado = { modo: "rut", token: null, rut: "", fechaNac: "", nombre: "", citas: [], accion: null };
  history.replaceState(null, "", window.location.pathname);
  pantallaRut();
}

// ---------- 5. Tamaño de letra ----------
function aplicarTamano(valor) {
  document.documentElement.style.setProperty("--tamano-base", valor + "px");
  document.querySelectorAll(".tamano__boton").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.tamano === String(valor)));
  });
  try { localStorage.setItem("tamanoLetra", valor); } catch (e) { /* sin memoria del navegador */ }
}

document.querySelectorAll(".tamano__boton").forEach((b) => {
  b.addEventListener("click", () => aplicarTamano(b.dataset.tamano));
});

try {
  const guardado = localStorage.getItem("tamanoLetra");
  if (guardado) aplicarTamano(guardado);
} catch (e) { /* sin memoria del navegador */ }

// ---------- 6. Inicio ----------
function iniciar() {
  if (!configurado) {
    pantallaSinConfigurar();
    return;
  }
  const parametros = new URLSearchParams(window.location.search);
  const token = parametros.get("t");
  const esCodigoValido = token && /^[0-9a-f-]{36}$/i.test(token);

  if (esCodigoValido) {
    estado.modo = "link";
    estado.token = token;
    pantallaFecha();
  } else if (token) {
    pantallaLinkInvalido();
  } else {
    pantallaRut();
  }
}

iniciar();
