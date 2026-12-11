// Editor de libros — interfaz.
// Lee y guarda los capítulos en el repositorio a través de /api (funciones de Netlify).
'use strict';

const $ = (id) => document.getElementById(id);
const cargarYaml = (t) => (window.jsyaml.safeLoad || window.jsyaml.load)(t);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const estado = {
  usuario: null,
  libros: [],
  libro: null,      // { id, base, ficha, fichaRaw, estilos, capitulos }
  cap: null,        // { ruta, titulo, sha, original }
  viendoVersion: null,
};

// ------------------------------------------------------------ API
async function api(ruta, { metodo = 'GET', cuerpo } = {}) {
  const opciones = { method: metodo, headers: { 'x-editor': '1' }, credentials: 'same-origin' };
  if (cuerpo !== undefined) { opciones.body = JSON.stringify(cuerpo); opciones.headers['content-type'] = 'application/json'; }
  let r;
  try { r = await fetch(ruta, opciones); }
  catch { throw Object.assign(new Error('Sin conexión. Revisá internet y volvé a intentar.'), { status: 0 }); }
  const datos = await r.json().catch(() => ({}));
  if (r.status === 401 && !ruta.startsWith('/api/sesion')) { mostrarEntrada('Tu sesión venció. Volvé a entrar.'); }
  if (!r.ok) throw Object.assign(new Error(datos.error || `Error ${r.status}`), { status: r.status, datos });
  return datos;
}

function aviso(texto, ms = 2600) {
  const t = $('toast'); t.textContent = texto; t.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { t.hidden = true; }, ms);
}

const almacen = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* nada */ } },
};

// ------------------------------------------------------------ Entrada con Google
function cargarGoogle() {
  return new Promise((ok, mal) => {
    if (window.google?.accounts?.id) return ok();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar el inicio de sesión de Google.'));
    document.head.appendChild(s);
  });
}

async function mostrarEntrada(mensaje = '') {
  $('app').hidden = true; $('pantalla-entrada').hidden = false;
  $('entrada-error').textContent = mensaje;
  try {
    const cfg = await api('/api/config');
    if (!cfg.googleClientId) { $('entrada-error').textContent = 'Falta configurar el ID de Google en Netlify (GOOGLE_CLIENT_ID).'; return; }
    await cargarGoogle();
    google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: alEntrar, auto_select: true, ux_mode: 'popup' });
    $('boton-google').innerHTML = '';
    google.accounts.id.renderButton($('boton-google'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'es' });
  } catch (e) { $('entrada-error').textContent = e.message; }
}

async function alEntrar(resp) {
  try {
    estado.usuario = await api('/api/sesion', { metodo: 'POST', cuerpo: { credential: resp.credential } });
    iniciar();
  } catch (e) { $('entrada-error').textContent = e.message; }
}

$('b-salir').onclick = async () => {
  if (hayCambios() && !confirm('Tenés cambios sin guardar. ¿Salir igual? (quedan guardados en este navegador)')) return;
  await api('/api/salir', { metodo: 'POST' }).catch(() => {});
  window.google?.accounts?.id?.disableAutoSelect?.();
  estado.usuario = null; mostrarEntrada();
};

// ------------------------------------------------------------ Edición en conjunto (estado)
const SYNC = { guardando: false, tAuto: 0, tSondeo: 0, etag: '', fallo: false, reintentar: false };

// ------------------------------------------------------------ Arranque
async function iniciar() {
  $('pantalla-entrada').hidden = true; $('app').hidden = false;
  $('nombre-usuario').textContent = estado.usuario.nombre;
  try {
    estado.libros = await api('/api/libros');
  } catch (e) { aviso(e.message, 5000); return; }
  const sel = $('sel-libro'); sel.innerHTML = '';
  estado.libros.forEach((l) => sel.add(new Option(l.titulo, l.id)));
  const q = new URLSearchParams(location.search);   // enlace desde el modo escucha: ?libro=…&cap=…
  const ultimo = q.get('libro') ? { libro: q.get('libro'), cap: q.get('cap') } : (almacen.get('ultimo') || {});
  const id = estado.libros.some((l) => l.id === ultimo.libro) ? ultimo.libro : estado.libros[0]?.id;
  if (id) { sel.value = id; await abrirLibro(id, ultimo.cap); }
}

(async () => {
  try { estado.usuario = await api('/api/sesion'); iniciar(); }
  catch { mostrarEntrada(); }
})();

// ------------------------------------------------------------ Libro y ficha
async function abrirLibro(id, capPreferido) {
  if (hayCambios() && !estado.viendoVersion) await guardar(null, { auto: true });
  if (hayCambios() && !confirm('Tenés cambios sin guardar en este capítulo. ¿Cambiar de libro igual? (quedan guardados en este navegador)')) {
    $('sel-libro').value = estado.libro?.id; return;
  }
  $('estado').textContent = 'Cargando libro…';
  let d;
  try { d = await api(`/api/libro?id=${encodeURIComponent(id)}`); }
  catch (e) { aviso(e.message, 5000); return; }
  let ficha = {}, libroYaml = {};
  try { ficha = cargarYaml(d.ficha.texto) || {}; } catch (e) { aviso('La ficha tiene un error de formato: ' + e.message, 6000); }
  try { libroYaml = cargarYaml(d.libro.texto) || {}; } catch { /* se usa la ficha sin ajustes */ }
  ficha = mezclar(ficha, libroYaml.ajustes || {});
  estado.libro = { id, base: d.base, ficha, fichaRuta: d.ficha.ruta, fichaDir: d.ficha.dir, estilos: d.estilos.texto, capitulos: d.capitulos, datos: libroYaml };
  estado.libro.diccionarioRuta = d.diccionario?.ruta;
  estado.libro.palabrasDiccionario = (d.diccionario?.texto || '').split('\n').filter((l) => l.trim() && !l.startsWith('#')).length;
  window.Ortografia?.diccionario((d.diccionario?.texto || '').split('\n'));
  construirToolbar(ficha.etiquetas || []);
  construirFicha();
  prepararVista();
  const sel = $('sel-cap'); sel.innerHTML = '';
  d.capitulos.forEach((c, i) => sel.add(new Option(nombreCapitulo(c, i), c.ruta)));
  actualizarPendientes();
  const ruta = d.capitulos.some((c) => c.ruta === capPreferido) ? capPreferido : d.capitulos[0]?.ruta;
  estado.cap = null;
  if (ruta) await abrirCapitulo(ruta, true);
}

function mezclar(a, b) {
  const out = structuredClone(a);
  for (const [k, v] of Object.entries(b || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof out[k] === 'object' ? mezclar(out[k], v) : v;
  }
  return out;
}

$('sel-libro').onchange = (e) => abrirLibro(e.target.value);

// ------------------------------------------------------------ Capítulos
const claveBorrador = (ruta) => `borrador:${ruta}`;
const hayCambios = () => !!estado.cap && $('src').value !== estado.cap.original;

async function abrirCapitulo(ruta, forzar = false) {
  if (!forzar && hayCambios() && !estado.viendoVersion) {
    for (let k = 0; k < 50 && SYNC.guardando; k++) await new Promise((ok) => setTimeout(ok, 100));
    await guardar(null, { auto: true });
  }
  if (!forzar && hayCambios() && !confirm('Tenés cambios sin guardar. ¿Cambiar de capítulo igual? (quedan guardados en este navegador)')) {
    $('sel-cap').value = estado.cap.ruta; return;
  }
  $('sel-cap').value = ruta;
  $('estado').textContent = 'Cargando…'; $('estado').className = 'estado';
  let a;
  try { a = await api(`/api/archivo?ruta=${encodeURIComponent(ruta)}`); }
  catch (e) { aviso(e.message, 5000); return; }
  const info = estado.libro.capitulos.find((c) => c.ruta === ruta);
  estado.cap = { ruta, titulo: info?.titulo || ruta, sha: a.sha, original: a.texto, commit: null };
  estado.viendoVersion = null; SYNC.etag = ''; SYNC.fallo = false;
  clearTimeout(SYNC.tAuto);
  $('src').value = a.texto; $('src').readOnly = false; $('src').scrollTop = 0;
  window.Deshacer?.reiniciar(); window.Colaborar?.reiniciarResaltado(); $('b-ircambio').hidden = true;
  $('nota').value = '';
  ocultarAviso();
  almacen.set('ultimo', { libro: estado.libro.id, cap: ruta });
  // ¿Quedó un borrador sin guardar de una sesión anterior?
  const b = almacen.get(claveBorrador(ruta));
  if (b && b.texto !== a.texto) {
    const cuando = new Date(b.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
    const cambio = b.sha !== a.sha ? ' Ojo: desde entonces otra persona guardó cambios en este capítulo.' : '';
    mostrarAviso(`Tenés cambios sin guardar (${cuando}).${cambio}`, [
      ['Recuperarlos', () => { $('src').value = b.texto; ocultarAviso(); alEditar(); }],
      ['Descartarlos', () => { almacen.del(claveBorrador(ruta)); ocultarAviso(); }],
    ]);
  } else if (b) almacen.del(claveBorrador(ruta));
  actualizarEstado(); renderizar(); $('vista').contentWindow?.scrollTo(0, 0);
  volverAlLugar(ruta);
  window.Comentarios?.cargar(ruta);
  window.Original?.abrir(ruta, estado.libro.capitulos.findIndex((c) => c.ruta === ruta) + 1);
}

$('sel-cap').onchange = (e) => abrirCapitulo(e.target.value);

// Recordar dónde quedó cada uno (cursor y desplazamiento) en cada capítulo, para volver ahí al reabrir.
const claveLugar = (ruta) => `lugar:${ruta}`;
let tLugar = 0;
function anotarLugar() {
  clearTimeout(tLugar);
  tLugar = setTimeout(() => {
    if (!estado.cap || estado.viendoVersion) return;
    const t = $('src');
    almacen.set(claveLugar(estado.cap.ruta), { pos: t.selectionStart, top: t.scrollTop });
  }, 400);
}
['scroll', 'click', 'keyup'].forEach((ev) => $('src').addEventListener(ev, anotarLugar));
function volverAlLugar(ruta) {
  const l = almacen.get(claveLugar(ruta)); if (!l) return;
  const t = $('src'); const p = Math.min(l.pos || 0, t.value.length);
  t.setSelectionRange(p, p);
  requestAnimationFrame(() => { t.scrollTop = l.top || 0; t.dispatchEvent(new Event('scroll')); });
}

// ------------------------------------------------------------ Agregar un capítulo
// Los capítulos se ordenan por el nombre del archivo; para meter uno entre «02-…» y «03-…» se usa
// «02.5-…» (y entre «02-…» y «02.5-…», «02.25-…»): no hace falta renombrar los demás.
const prefijoNum = (nombre) => { const m = nombre.match(/^(\d+(?:\.\d+)?)-/); return m ? m[1] : null; };
function prefijoEntre(ant, sig) {
  const ancho = Math.max(2, ...estado.libro.capitulos.map((c) => (prefijoNum(c.nombre) || '').split('.')[0].length));
  const a = ant ? parseFloat(prefijoNum(ant) ?? '0') : 0;
  const b = sig ? parseFloat(prefijoNum(sig) ?? String(Math.floor(a) + 1)) : Math.floor(a) + 1;
  const n = !sig ? Math.floor(a) + 1 : (a + b) / 2;
  const [ent, dec] = String(+n.toFixed(6)).split('.');
  return ent.padStart(ancho, '0') + (dec ? '.' + dec : '');
}
const slug = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'capitulo';
$('b-nuevo-cap').onclick = () => {
  if (!estado.libro) return;
  const sel = $('nc-donde'); sel.innerHTML = '';
  sel.add(new Option('Al principio del libro', ''));
  estado.libro.capitulos.forEach((c, i) => sel.add(new Option(`Después de ${nombreCapitulo(c, i).replace(/\s+◆.*$|\s+·\s+\d+ coment\.$/, '')}`, c.ruta)));
  sel.value = estado.cap?.ruta || '';
  $('nc-titulo').value = '';
  $('dlg-nuevo-cap').showModal(); $('nc-titulo').focus();
};
$('nc-titulo').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('nc-crear').click(); } });
$('nc-crear').onclick = async () => {
  const titulo = $('nc-titulo').value.trim();
  if (!titulo) { aviso('Escribí el título.'); return; }
  const caps = estado.libro.capitulos;
  const i = caps.findIndex((c) => c.ruta === $('nc-donde').value);
  const ant = i >= 0 ? caps[i].nombre : null, sig = caps[i + 1]?.nombre || null;
  const nombre = `${prefijoEntre(ant, sig)}-${slug(titulo)}.md`;
  const ruta = `${estado.libro.base}/capitulos/${nombre}`;
  if (caps.some((c) => c.ruta === ruta)) { aviso('Ya hay un capítulo con ese nombre en ese lugar.'); return; }
  $('nc-crear').disabled = true;
  try {
    if (hayCambios()) await guardar(null, { auto: true });
    await api('/api/archivo', { metodo: 'PUT', cuerpo: { ruta, texto: `# ${titulo}\n\n`, mensaje: `Capítulo nuevo: ${titulo}` } });
    $('dlg-nuevo-cap').close();
    await abrirLibro(estado.libro.id, ruta);
    const t = $('src'); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
    aviso('Capítulo creado. Queda pendiente de aprobación, como cualquier cambio.', 4000);
  } catch (e) { aviso('No se pudo crear: ' + e.message, 5000); }
  finally { $('nc-crear').disabled = false; }
};

function actualizarEstado() {
  const el = $('estado');
  if (estado.viendoVersion) { el.textContent = 'Viendo una versión anterior'; el.className = 'estado cambios'; return; }
  if (SYNC.guardando) { el.textContent = 'Guardando…'; el.className = 'estado cambios'; return; }
  const info = estado.libro?.capitulos.find((c) => c.ruta === estado.cap?.ruta);
  const bRev = $('b-revisar-aqui'); if (bRev) bRev.hidden = !info?.pendiente || !$('rev-panel').hidden;
  if (hayCambios()) { el.textContent = SYNC.fallo ? 'Sin guardar · reintentando…' : 'Se guarda solo en un momento'; el.className = 'estado cambios'; }
  else if (info?.pendiente) { el.textContent = 'Guardado · falta aprobar'; el.className = 'estado pendiente'; el.title = 'Los cambios están guardados en el borrador; pasan a la versión publicada cuando quien publica los aprueba.'; }
  else { el.textContent = 'Guardado · publicado'; el.className = 'estado ok'; el.title = 'Este capítulo coincide con la versión publicada.'; }
}

// ------------------------------------------------------------ Cambios pendientes de aprobación
const nombreCapitulo = (c, i) => `${String(i + 1).padStart(2, '0')} · ${c.titulo}${c.pendiente ? '  ◆' : ''}${c.comentarios ? `  · ${c.comentarios} coment.` : ''}`;
function actualizarPendientes(lista) {
  if (!estado.libro) return;
  if (lista) {
    const rutas = new Set(lista.map((p) => p.ruta));
    estado.libro.capitulos.forEach((c) => { c.pendiente = rutas.has(c.ruta); });
  }
  const opts = [...$('sel-cap').options];
  estado.libro.capitulos.forEach((c, i) => { const o = opts.find((x) => x.value === c.ruta); if (o) o.textContent = nombreCapitulo(c, i); });
  const n = estado.libro.capitulos.filter((c) => c.pendiente).length;
  $('b-cambios').innerHTML = n ? `Cambios <span class="insignia">${n}</span>` : 'Cambios';
  $('b-cambios').title = n ? `${n} capítulo(s) con cambios sin aprobar` : 'No hay cambios pendientes';
  actualizarEstado();
}

let tBorrador, tRender;
function alEditar() {
  actualizarEstado();
  clearTimeout(tRender); tRender = setTimeout(renderizar, $('src').value.length > 60000 ? 220 : 60);
  clearTimeout(tBorrador);
  tBorrador = setTimeout(() => {
    if (!estado.cap || estado.viendoVersion) return;
    if (hayCambios()) almacen.set(claveBorrador(estado.cap.ruta), { texto: $('src').value, sha: estado.cap.sha, fecha: Date.now() });
    else almacen.del(claveBorrador(estado.cap.ruta));
  }, 500);
}
function programarAutoguardado() {
  clearTimeout(SYNC.tAuto);
  if (!estado.cap || estado.viendoVersion || $('src').readOnly || !hayCambios()) return;
  SYNC.tAuto = setTimeout(() => guardar(null, { auto: true }), SYNC.fallo ? 8000 : 2500);
}
$('src').addEventListener('input', () => { alEditar(); programarAutoguardado(); });
window.Deshacer?.iniciar({ textarea: $('src'), deshacer: $('b-deshacer'), rehacer: $('b-rehacer') });

window.addEventListener('beforeunload', (e) => { if (hayCambios()) { e.preventDefault(); e.returnValue = ''; } });

// ------------------------------------------------------------ Guardar y conflictos
async function guardar(forzarSha, { auto = false, intento = 0 } = {}) {
  if (!estado.cap || estado.viendoVersion) return;
  if (!hayCambios() && !forzarSha) { if (!auto) aviso('No hay cambios para guardar.'); return; }
  if (SYNC.guardando) { SYNC.reintentar = true; return; }
  clearTimeout(SYNC.tAuto);
  SYNC.guardando = true; actualizarEstado();
  const btn = $('b-guardar'); if (!auto) btn.textContent = 'Guardando…';
  const nota = $('nota').value.trim();
  const libroTitulo = estado.libros.find((l) => l.id === estado.libro.id)?.titulo || estado.libro.id;
  const mensaje = `${libroTitulo} · ${estado.cap.titulo}: ${nota || 'corrección'}`;
  const texto = $('src').value;
  const ruta = estado.cap.ruta;
  try {
    const r = await api('/api/archivo', { metodo: 'PUT', cuerpo: { ruta, texto, sha: forzarSha || estado.cap.sha, mensaje } });
    if (estado.cap?.ruta !== ruta) return;          // mientras tanto se abrió otro capítulo
    estado.cap.sha = r.sha; estado.cap.original = texto; estado.cap.commit = r.commit || null; SYNC.etag = ''; SYNC.fallo = false;
    const info = estado.libro.capitulos.find((c) => c.ruta === ruta);
    if (info) info.sha = r.sha;
    const nuevoTitulo = texto.match(/^#\s+(.+)$/m)?.[1]?.trim();
    if (nuevoTitulo && info && nuevoTitulo !== info.titulo) {
      info.titulo = nuevoTitulo; estado.cap.titulo = nuevoTitulo;
      const opt = [...$('sel-cap').options].find((o) => o.value === info.ruta);
      if (opt) opt.textContent = opt.textContent.replace(/·.*$/, `· ${nuevoTitulo}`);
    }
    if (!hayCambios()) almacen.del(claveBorrador(ruta)); else almacen.set(claveBorrador(ruta), { texto: $('src').value, sha: estado.cap.sha, fecha: Date.now() });
    if (nota) $('nota').value = '';
    if (info) info.pendiente = true;
    actualizarPendientes();
    if (!auto) aviso(estado.usuario?.publicador ? 'Guardado en el borrador (aprobalo en «Cambios»)' : 'Guardado: queda pendiente de aprobación');
  } catch (e) {
    if (e.status === 409 && e.datos?.actual && intento < 3) {
      // otra persona guardó mientras tanto: se fusionan los dos cambios y se vuelve a guardar
      aplicarRemoto(e.datos.actual.texto, e.datos.actual.sha, { nombre: e.datos.por });
      SYNC.guardando = false;
      if (!auto) btn.textContent = 'Guardar';
      await guardar(null, { auto, intento: intento + 1 });
      return;
    }
    if (e.status === 409) {
      estado.conflicto = e.datos;
      const cuando = e.datos.fecha ? new Date(e.datos.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '';
      $('conflicto-msg').textContent = `${e.datos.por || 'Otra persona'} guardó este capítulo${cuando ? ' el ' + cuando : ''} mientras lo editabas. Si guardás la tuya, reemplazás esos cambios (aunque siguen en el historial).`;
      almacen.set(claveBorrador(ruta), { texto, sha: estado.cap.sha, fecha: Date.now() });
      $('dlg-conflicto').showModal();
    } else {
      SYNC.fallo = true;
      if (!auto) aviso(e.message, 5000);
    }
  } finally {
    SYNC.guardando = false; if (!auto) btn.textContent = 'Guardar';
    actualizarEstado();
    if (hayCambios() && (SYNC.reintentar || SYNC.fallo || auto)) { SYNC.reintentar = false; programarAutoguardado(); }
  }
}

// Trae a la pantalla lo que otra persona guardó, sin perder lo que uno está escribiendo.
function aplicarRemoto(textoRemoto, shaRemoto, autor = {}) {
  const ta = $('src'); const base = estado.cap.original; const local = ta.value;
  const puntoVisible = () => {            // posición del texto que está en el borde superior de lo que se ve
    let lo = 0, hi = local.length;
    for (let k = 0; k < 18 && lo < hi; k++) { const mid = (lo + hi) >> 1; if (alturaTextoHasta(mid) < ta.scrollTop + 4) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const arriba = puntoVisible(); const dy = alturaTextoHasta(arriba) - ta.scrollTop;
  const m = window.Colaborar.fusionar(base, local, textoRemoto, [ta.selectionStart, ta.selectionEnd, arriba]);
  const hayTexto = m.texto !== local;
  estado.cap.original = textoRemoto; estado.cap.sha = shaRemoto; estado.cap.commit = null; SYNC.etag = '';
  const info = estado.libro.capitulos.find((c) => c.ruta === estado.cap.ruta); if (info) info.sha = shaRemoto;
  if (hayTexto) {
    window.Colaborar.textoPuesto(m.texto, m.remotos, autor.nombre || 'otra persona');
    window.Deshacer.remoto(() => {
      ta.value = m.texto;
      if (document.activeElement === ta) ta.setSelectionRange(m.puntos[0], m.puntos[1]);
    }, base, textoRemoto);
    ta.scrollTop = Math.max(0, alturaTextoHasta(m.puntos[2]) - dy);
    alEditar();
  }
  if (m.remotos.length) {
    const b = $('b-ircambio'); b.hidden = false; b.textContent = `${autor.nombre || 'Otra persona'} editó · ver`;
    clearTimeout(aplicarRemoto.t); aplicarRemoto.t = setTimeout(() => { b.hidden = true; }, 40000);
  }
  if (m.conflictos) aviso(`${autor.nombre || 'Otra persona'} y vos cambiaron lo mismo en ${m.conflictos} lugar${m.conflictos > 1 ? 'es' : ''}: quedó lo tuyo (lo de ${autor.nombre || 'la otra persona'} sigue en el Historial).`, 7000);
  else if (m.remotos.length) aviso(`${autor.nombre || 'Otra persona'} cambió ${m.remotos.length} lugar${m.remotos.length > 1 ? 'es' : ''} de este capítulo.`, 3500);
}
$('b-ircambio').onclick = () => {
  const r = window.Colaborar.ultimosRemotos()[0]; if (r) mostrarEnTexto(r.ini, r.fin, false);
};
$('resaltar').onchange = (e) => window.Colaborar?.activar(e.target.checked);

// Cada pocos segundos se pregunta si alguien más guardó este capítulo.
async function sondear() {
  clearTimeout(SYNC.tSondeo);
  const siguiente = () => { SYNC.tSondeo = setTimeout(sondear, document.hidden ? 20000 : document.hasFocus() ? 4000 : 12000); };
  if (!estado.cap || estado.viendoVersion || SYNC.guardando || document.hidden || !estado.usuario) return siguiente();
  const ruta = estado.cap.ruta;
  try {
    const v = await api(`/api/version?ruta=${encodeURIComponent(ruta)}&etag=${encodeURIComponent(SYNC.etag || '')}`);
    if (estado.cap?.ruta !== ruta || SYNC.guardando) return siguiente();
    if (v.cambio) {
      if (v.etag) SYNC.etag = v.etag;
      if (v.commit && v.commit !== estado.cap.commit) {
        const a = await api(`/api/archivo?ruta=${encodeURIComponent(ruta)}`);
        if (estado.cap?.ruta === ruta && !SYNC.guardando) {
          if (a.sha !== estado.cap.sha) aplicarRemoto(a.texto, a.sha, { nombre: v.autor });
          estado.cap.commit = v.commit;
        }
      }
    }
  } catch { /* sin conexión: se vuelve a intentar */ }
  siguiente();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) sondear(); });
window.addEventListener('focus', () => sondear());
sondear();
$('b-guardar').onclick = () => guardar();
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); guardar(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i' && document.activeElement === $('src')) { e.preventDefault(); aplicar({ tipo: 'cursiva' }); }
});
$('b-conf-ver').onclick = () => {
  const act = estado.conflicto?.actual; $('dlg-conflicto').close();
  if (!act) return;
  estado.cap.sha = act.sha; estado.cap.original = act.texto; $('src').value = act.texto;
  const b = almacen.get(claveBorrador(estado.cap.ruta));
  mostrarAviso('Cargaste la versión nueva. Tu versión quedó guardada en este navegador.', [
    ['Volver a la mía', () => { if (b) { $('src').value = b.texto; alEditar(); } ocultarAviso(); }],
    ['Olvidar la mía', () => { almacen.del(claveBorrador(estado.cap.ruta)); ocultarAviso(); }],
  ]);
  actualizarEstado(); renderizar();
};
$('b-conf-mia').onclick = () => { const sha = estado.conflicto?.actual?.sha; $('dlg-conflicto').close(); if (sha) guardar(sha); };

function mostrarAviso(texto, botones = []) {
  const a = $('aviso'); a.innerHTML = '';
  const s = document.createElement('span'); s.textContent = texto; a.appendChild(s);
  const g = document.createElement('div'); g.className = 'acciones';
  for (const [t, fn] of botones) { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; g.appendChild(b); }
  a.appendChild(g); a.hidden = false;
}
function ocultarAviso() { $('aviso').hidden = true; }

// ------------------------------------------------------------ Historial
let historialVersiones = [];
$('b-historial').onclick = async () => {
  if (!estado.cap) return;
  const ol = $('lista-historial'); ol.innerHTML = '<li class="cuando">Cargando…</li>';
  $('dlg-historial').showModal();
  pintarPieHistorial();
  try {
    const h = await api(`/api/historial?ruta=${encodeURIComponent(estado.cap.ruta)}`);
    historialVersiones = h;
    ol.innerHTML = '';
    let actualMarcada = false;
    h.forEach((c) => {
      const li = document.createElement('li');
      const fecha = new Date(c.fecha).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' });
      c.fechaTxt = fecha;
      const esActual = !actualMarcada && c.rama === 'borrador'; if (esActual) actualMarcada = true;
      li.innerHTML = `<label class="elegir" title="Elegir para comparar"><input type="checkbox" data-sha="${esc(c.sha)}"> comparar</label><span class="quien">${esc(c.autor)}</span><span class="cuando">${esc(fecha)}</span>${esActual ? '<span class="chip ok">actual</span>' : ''}${c.rama === 'publicada' ? '<span class="chip va">aprobación · publicada</span>' : ''}<span class="que">${esc(c.mensaje)}</span>`;
      if (!esActual) {
        const der = document.createElement('div'); der.className = 'der';
        const ver = document.createElement('button'); ver.textContent = 'Ver esta versión';
        ver.onclick = () => verVersion(c, fecha);
        der.appendChild(ver); li.appendChild(der);
      }
      ol.appendChild(li);
    });
    if (!h.length) ol.innerHTML = '<li class="cuando">Sin historial.</li>';
  } catch (e) { ol.innerHTML = `<li class="error">${esc(e.message)}</li>`; }
};
const elegidasHistorial = () => [...$('lista-historial').querySelectorAll('input[data-sha]:checked')].map((x) => historialVersiones.find((v) => v.sha === x.dataset.sha)).filter(Boolean);
function pintarPieHistorial() {
  const n = elegidasHistorial().length, b = $('b-hist-comparar');
  b.disabled = n === 0 || n > 2;
  b.textContent = n === 2 ? 'Comparar estas dos versiones' : 'Comparar con el texto actual';
  $('hist-ayuda').textContent = n === 0 ? 'Elegí una versión para compararla con el texto actual, o dos para compararlas entre sí.' : n > 2 ? 'Elegí como mucho dos.' : '';
}
$('lista-historial').addEventListener('change', pintarPieHistorial);
$('b-hist-comparar').onclick = async () => {
  const el = elegidasHistorial().sort((x, y) => (x.fecha < y.fecha ? -1 : 1));
  if (!el.length || el.length > 2) return;
  const b = $('b-hist-comparar'); b.disabled = true; b.textContent = 'Cargando…';
  try {
    const textos = await Promise.all(el.map((v) => api(`/api/archivo?ruta=${encodeURIComponent(estado.cap.ruta)}&ref=${v.sha}`)));
    const etiqueta = (v) => `la versión de ${v.autor} (${v.fechaTxt})`;
    $('dlg-historial').close();
    window.Revision.comparar({ texto: textos[0].texto, etiqueta: etiqueta(el[0]) }, el[1] ? { texto: textos[1].texto, etiqueta: etiqueta(el[1]) } : null);
  } catch (e) { aviso(e.message, 5000); }
  pintarPieHistorial();
};

async function verVersion(c, fecha) {
  if (hayCambios() && !confirm('Tenés cambios sin guardar. ¿Ver otra versión igual? (quedan guardados en este navegador)')) return;
  try {
    const a = await api(`/api/archivo?ruta=${encodeURIComponent(estado.cap.ruta)}&ref=${c.sha}`);
    $('dlg-historial').close();
    clearTimeout(tBorrador);
    const previo = $('src').value; // lo que había en pantalla (con o sin cambios)
    if (previo !== estado.cap.original) almacen.set(claveBorrador(estado.cap.ruta), { texto: previo, sha: estado.cap.sha, fecha: Date.now() });
    estado.viendoVersion = { texto: a.texto };
    $('src').value = a.texto; $('src').readOnly = true;
    mostrarAviso(`Versión de ${c.autor} del ${fecha} (solo lectura).`, [
      ['Volver a la actual', () => { estado.viendoVersion = null; $('src').readOnly = false; $('src').value = previo; ocultarAviso(); alEditar(); renderizar(); }],
      ['Usar esta versión', () => { estado.viendoVersion = null; $('src').readOnly = false; $('nota').value = `vuelvo a la versión del ${fecha}`; ocultarAviso(); alEditar(); aviso('Revisala y tocá Guardar para confirmarla.', 4000); }],
    ]);
    actualizarEstado(); renderizar();
  } catch (e) { aviso(e.message, 5000); }
}

// ------------------------------------------------------------ Exportar
let tExport;
$('b-exportar').onclick = () => { $('dlg-exportar').showModal(); cargarExportaciones(); };
$('b-generar').onclick = async () => {
  if (hayCambios()) { if (!confirm('Tenés cambios sin guardar: el PDF se va a generar sin ellos. ¿Seguir?')) return; }
  $('exportar-msg').textContent = 'Iniciando…';
  try {
    const version = document.querySelector('input[name="version-export"]:checked')?.value || 'publicada';
    await api('/api/exportar', { metodo: 'POST', cuerpo: { libro: estado.libro.id, version } });
    $('exportar-msg').textContent = 'Listo: la exportación empezó. Aparece abajo en unos segundos.';
    setTimeout(cargarExportaciones, 4000);
  } catch (e) { $('exportar-msg').textContent = e.message; }
};
async function cargarExportaciones() {
  clearTimeout(tExport);
  const ol = $('lista-export');
  try {
    const runs = await api('/api/exportaciones');
    ol.innerHTML = '';
    let enCurso = false;
    for (const r of runs) {
      const li = document.createElement('li');
      const fecha = new Date(r.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
      let chip;
      if (r.estado !== 'completed') { chip = '<span class="chip va">generando…</span>'; enCurso = true; }
      else if (r.resultado === 'success') chip = '<span class="chip ok">listo</span>';
      else chip = `<span class="chip mal">${r.resultado === 'cancelled' ? 'cancelada' : 'falló'}</span>`;
      li.innerHTML = `${chip}<span class="cuando">${esc(fecha)}</span><span class="que">${esc(r.titulo)}</span>`;
      if (r.estado === 'completed' && r.resultado === 'success') {
        const der = document.createElement('div'); der.className = 'der';
        const b = document.createElement('button'); b.textContent = 'Descargar';
        b.onclick = () => descargar(r.id, b);
        der.appendChild(b); li.appendChild(der);
      }
      ol.appendChild(li);
    }
    if (!runs.length) ol.innerHTML = '<li class="cuando">Todavía no hay exportaciones.</li>';
    if (enCurso && $('dlg-exportar').open) tExport = setTimeout(cargarExportaciones, 12000);
  } catch (e) { ol.innerHTML = `<li class="error">${esc(e.message)}</li>`; }
}
async function descargar(id, boton) {
  boton.textContent = 'Preparando…';
  try {
    const d = await api(`/api/descargar?id=${id}`);
    window.location.href = d.url; // descarga un .zip con el PDF y el EPUB
  } catch (e) { aviso(e.message, 5000); }
  finally { setTimeout(() => { boton.textContent = 'Descargar'; }, 1500); }
}

// ------------------------------------------------------------ Diálogos
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-cerrar]')) d.close(); });
});

// ------------------------------------------------------------ Ficha: botones y referencia
function tipoDeMarca(m) {
  const marca = (m || '').trim();
  let x;
  if ((x = marca.match(/^:::\s*([\p{L}\w-]+)/u))) return { tipo: 'bloque', clase: x[1] };
  if (/^##\s+Parte\b/i.test(marca)) return { tipo: 'parte' };
  if ((x = marca.match(/^(#{1,4})\s.*?(\s*\{[^}]*\})?$/))) return { tipo: 'titulo', nivel: x[1].length, atributos: (x[2] || '').trim() };
  if (/^>\s?/.test(marca)) return { tipo: 'cita' };
  if (/^(\*\s*){3,}$|^(-\s*){3,}$/.test(marca)) return { tipo: 'separador' };
  if (/^\d+\.\s/.test(marca)) return { tipo: 'lista' };
  if (/^!\[/.test(marca)) return { tipo: 'imagen', clase: marca.match(/\{\.([\w-]+)\}/)?.[1] || 'tabla' };
  if (/^\*[^*]/.test(marca)) return { tipo: 'cursiva' };
  if (/\[\^[\w-]+\]/.test(marca)) return { tipo: 'nota', fuente: /\[\^f/.test(marca) };
  return null;
}

function construirToolbar(etiquetas) {
  const tb = $('toolbar'); tb.innerHTML = '';
  const grupos = {};
  for (const e of etiquetas) {
    const t = tipoDeMarca(e.marca); if (!t) continue;
    const g = e.grupo || 'Etiquetas';
    if (!grupos[g]) {
      const div = document.createElement('div'); div.className = 'grp';
      div.innerHTML = `<span class="lbl">${esc(g)}</span>`; tb.appendChild(div); grupos[g] = div;
    }
    const b = document.createElement('button');
    b.textContent = e.nombre; b.title = [e.uso, e.estilo].filter(Boolean).join(' — ');
    if (t.tipo === 'bloque') b.className = 'bloque';
    if (t.tipo === 'cursiva') b.innerHTML = `<i>${esc(e.nombre)}</i>`;
    b.onclick = () => aplicar(t);
    grupos[g].appendChild(b);
  }
}

function construirFicha() {
  const f = estado.libro.ficha;
  $('ficha-origen').textContent = `Este libro usa la ficha «${f.nombre || estado.libro.fichaRuta}» (${estado.libro.fichaRuta}).`;
  const p = f.pagina || {}, t = f.tipografia || {}, ti = f.titulos || {};
  const filas = [
    ['Página', `${p.ancho} × ${p.alto}`],
    ['Márgenes', `interior ${p['margen-interior']} · exterior ${p['margen-exterior']} · superior ${p['margen-superior']} · inferior ${p['margen-inferior']}`],
    ['Tipografía', `${t.familia} · ${t.cuerpo} sobre ${t.interlineado} · sangría ${t.sangria}`],
    ['Títulos', Object.entries(ti).map(([k, v]) => `${k} ${v}`).join(' · ')],
    ['Capítulos', `empiezan en página ${f.paginacion?.['capitulo-empieza-en'] || 'impar'}`],
  ];
  $('ficha-specs').innerHTML = filas.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('ficha-tabla').innerHTML = (f.etiquetas || []).map((e) =>
    `<tr><td>${esc(e.nombre)}</td><td><code>${esc(e.marca)}</code></td><td>${esc(e.uso)}</td><td>${esc(e.estilo)}</td></tr>`).join('');
}
$('b-ficha').onclick = () => $('dlg-ficha').showModal();

// ------------------------------------------------------------ Aplicar etiquetas
function lineasSeleccionadas() {
  const ta = $('src'), v = ta.value;
  let a = ta.selectionStart, b = ta.selectionEnd;
  a = v.lastIndexOf('\n', a - 1) + 1;
  const nb = v.indexOf('\n', b);
  b = nb === -1 ? v.length : (b > a && v[b - 1] === '\n' ? b - 1 : nb);
  return { a, b, txt: v.slice(a, b) };
}
function reemplazar(a, b, txt, selA, selB) {
  const ta = $('src'); ta.focus(); ta.setSelectionRange(a, b);
  if (!document.execCommand || !document.execCommand('insertText', false, txt)) ta.setRangeText(txt, a, b, 'end');
  if (selA != null) ta.setSelectionRange(selA, selB);
  alEditar();
}
const sinMarcas = (t) => t.replace(/^#{1,4}\s+/, '').replace(/\s*\{[^}]*\}\s*$/, '').replace(/^\d{1,2}\.\s+/, '').replace(/^>\s?/, '');

function aplicar(t) {
  if ($('src').readOnly) { aviso('Estás viendo una versión anterior.'); return; }
  const v = $('src').value;
  if (t.tipo === 'titulo' || t.tipo === 'parte') {
    const { a, b, txt } = lineasSeleccionadas();
    let base = sinMarcas(txt).trim() || 'Título';
    const pre = t.tipo === 'parte' ? '## ' : '#'.repeat(t.nivel) + ' ';
    if (t.tipo === 'parte' && !/^Parte\s+[IVXLC]+/i.test(base)) base = 'Parte I: ' + base;
    const post = t.atributos ? ' ' + t.atributos : '';
    reemplazar(a, b, pre + base + post, a + pre.length, a + pre.length + base.length);
  } else if (t.tipo === 'cita') {
    const { a, b, txt } = lineasSeleccionadas();
    const yaEsCita = txt.split('\n').filter((x) => x.trim()).every((x) => /^>/.test(x));
    const nuevo = yaEsCita
      ? txt.split('\n').map((x) => x.replace(/^>\s?/, '')).join('\n')          // segundo clic: la saca
      : (txt.trim() ? txt : 'Texto').split('\n').map((x) => (x.trim() ? '> ' + x : '>')).join('\n');
    reemplazar(a, b, nuevo, a, a + nuevo.length);
  } else if (t.tipo === 'separador') {
    const { b } = lineasSeleccionadas();
    reemplazar(b, b, '\n\n***\n', b + 7, b + 7);
  } else if (t.tipo === 'bloque') {
    const { a, b, txt } = lineasSeleccionadas();
    const cuerpo = txt.trim() ? txt : 'Texto';
    const pre = `::: ${t.clase}\n`;
    const antes = a > 0 && v[a - 2] !== '\n' ? '\n' : '';
    reemplazar(a, b, antes + pre + cuerpo + '\n:::', a + antes.length + pre.length, a + antes.length + pre.length + cuerpo.length);
  } else if (t.tipo === 'lista') {
    const { a, b, txt } = lineasSeleccionadas();
    const items = txt.split('\n').filter((x) => x.trim()).map((x, k) => `${k + 1}. ${sinMarcas(x).trim()}`).join('\n') || '1. Texto';
    reemplazar(a, b, items, a, a + items.length);
  } else if (t.tipo === 'cursiva') {
    const ta = $('src'); const a = ta.selectionStart, b = ta.selectionEnd; const s = v.slice(a, b) || 'texto';
    reemplazar(a, b, `*${s}*`, a + 1, a + 1 + s.length);
  } else if (t.tipo === 'nota') {
    const pre = t.fuente ? 'f' : '';
    const usados = [...v.matchAll(t.fuente ? /\[\^f(\d+)\]/g : /\[\^(\d+)\]/g)].map((m) => +m[1]);
    const n = pre + ((usados.length ? Math.max(...usados) : 0) + 1);
    const ta = $('src'); const b = ta.selectionEnd;
    reemplazar(b, b, `[^${n}]`);
    const fin = $('src').value.length; const nota = `Texto de la nota ${n}`;
    const def = `${$('src').value.endsWith('\n') ? '' : '\n'}\n[^${n}]: ${nota}\n`;
    reemplazar(fin, fin, def, fin + def.length - nota.length - 1, fin + def.length - 1);
  } else if (t.tipo === 'imagen') {
    const { b } = lineasSeleccionadas(); const cap = 'Epígrafe';
    const ins = `\n\n![${cap}](img/nombre-del-archivo.jpg){.${t.clase}}\n`;
    reemplazar(b, b, ins, b + 4, b + 4 + cap.length);
  }
}

// ------------------------------------------------------------ Buscar en todo el libro
// Lleva el texto a una posición y deja el cursor ahí (con el texto elegido).
let espejoTexto = null;
function alturaTextoHasta(pos) {
  const ta = $('src');
  if (!espejoTexto) { espejoTexto = document.createElement('div'); espejoTexto.setAttribute('aria-hidden', 'true'); document.body.appendChild(espejoTexto); }
  const cs = getComputedStyle(ta);
  Object.assign(espejoTexto.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
    width: ta.clientWidth + 'px', font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, padding: cs.padding, boxSizing: 'border-box', tabSize: cs.tabSize });
  espejoTexto.textContent = ta.value.slice(0, pos) + '\u200b';
  return espejoTexto.scrollHeight - parseFloat(cs.paddingBottom || 0);
}
function mostrarEnTexto(ini, fin, enfocar = true) {
  const ta = $('src');
  if (enfocar) ta.focus({ preventScroll: true });
  ta.setSelectionRange(ini, fin ?? ini);
  ta.scrollTop = Math.max(0, alturaTextoHasta(ini) - ta.clientHeight / 3);
}
// ------------------------------------------------------------ Notas al pie
// En el texto cada nota es [^n] y su contenido va al final del capítulo como «[^n]: texto».
// Acá se crean, editan y quitan sin tocar esas marcas a mano.
const Notas = (() => {
  const dlg = $('dlg-nota'), campo = $('nota-texto');
  let actual = null;                    // { id, pos } ; id null = nota nueva
  const reRef = /\[\^([^\]\s]+)\](?!:)/g;
  const defDe = (v, id) => {
    const m = new RegExp(`^\\[\\^${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]:[ \\t]*(.*)$`, 'm').exec(v);
    return m ? { ini: m.index, fin: m.index + m[0].length, txt: m[1], txtIni: m.index + m[0].length - m[1].length } : null;
  };
  const refEnCursor = (v, pos) => { reRef.lastIndex = 0; let m; while ((m = reRef.exec(v))) if (pos >= m.index && pos <= m.index + m[0].length) return m[1]; return null; };
  const abrir = (id, pos) => {
    if ($('src').readOnly) { aviso('Estás viendo una versión anterior.'); return; }
    const v = $('src').value; const d = id ? defDe(v, id) : null;
    actual = { id, pos };
    const fuente = id ? /^f/.test(id) : $('nota-tipo').value === 'fuente';
    $('nota-tipo-fila').hidden = !!id;
    $('nota-titulo').textContent = id ? (fuente ? 'Editar nota de fuente' : 'Editar nota al pie') : 'Nueva nota';
    $('nota-ayuda').textContent = fuente
      ? 'Notas de fuente (Discursos, Lord Meher…): en el libro van todas juntas al final, en «Notas», agrupadas por capítulo.'
      : 'Nota del traductor o del editor: va al pie de la misma página en el PDF.';
    $('nota-quitar').hidden = !id;
    campo.value = d ? d.txt : '';
    dlg.showModal(); campo.focus();
  };
  const desdeCursor = () => {
    const ta = $('src'); const id = refEnCursor(ta.value, ta.selectionStart);
    abrir(id, ta.selectionEnd);
  };
  const guardar = () => {
    const txt = campo.value.replace(/\s*\n\s*/g, ' ').trim();
    if (!txt) { aviso('La nota está vacía: escribí el texto o usá «Quitar la nota».'); return; }
    const ta = $('src'); let v = ta.value;
    if (actual.id) {
      const d = defDe(v, actual.id);
      if (d) reemplazar(d.txtIni, d.fin, txt); else reemplazar(v.length, v.length, `${v.endsWith('\n') ? '' : '\n'}\n[^${actual.id}]: ${txt}`);
    } else {
      const fuente = $('nota-tipo').value === 'fuente';
      const usados = [...v.matchAll(fuente ? /\[\^f(\d+)\]/g : /\[\^(\d+)\]/g)].map((m) => +m[1]);
      const id = (fuente ? 'f' : '') + ((usados.length ? Math.max(...usados) : 0) + 1);
      // primero la definición (más abajo en el texto) y después la marca, así las posiciones no se corren
      const defs = [...v.matchAll(/^\[\^[^\]\s]+\]:.*$/gm)];
      if (defs.length) { const u = defs[defs.length - 1]; const f = u.index + u[0].length; reemplazar(f, f, `\n[^${id}]: ${txt}`); }
      else reemplazar(v.length, v.length, `${v.endsWith('\n') ? '' : '\n'}\n[^${id}]: ${txt}`);
      reemplazar(actual.pos, actual.pos, `[^${id}]`, actual.pos + id.length + 3, actual.pos + id.length + 3);
    }
    dlg.close();
  };
  const quitar = () => {
    const ta = $('src'); const id = actual.id; if (!id) return;
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let v = ta.value; const d = defDe(v, id);
    if (d) { const fin = v[d.fin] === '\n' ? d.fin + 1 : d.fin; reemplazar(d.ini, fin, ''); v = ta.value; }
    const r = new RegExp(`\\[\\^${esc}\\](?!:)`, 'g'); const lugares = [...v.matchAll(r)].reverse();
    lugares.forEach((m) => reemplazar(m.index, m.index + m[0].length, ''));
    dlg.close();
  };
  $('b-nota').onclick = desdeCursor;
  $('nota-tipo').onchange = () => { if (actual && !actual.id) abrir(null, actual.pos); };
  $('nota-guardar').onclick = guardar; $('nota-quitar').onclick = quitar;
  campo.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); guardar(); } });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); desdeCursor(); } });
  return {
    conectar(d) {
      if (!d || d.__notas) return; d.__notas = true;
      d.addEventListener('click', (e) => {
        const n = e.target.closest?.('[data-nota]'); if (!n) return;
        e.stopPropagation(); abrir(n.dataset.nota, 0);
      }, true);
    },
  };
})();

// ------------------------------------------------------------ Modo reunión (pantalla compartida)
const Compacto = (() => {
  const b = $('b-compacto'), eb = $('b-etiquetas'), tb = $('toolbar');
  const cerrarEtiquetas = () => { tb.classList.remove('abierta'); eb.setAttribute('aria-expanded', 'false'); };
  const poner = (v) => {
    document.body.classList.toggle('compacto', v); b.setAttribute('aria-pressed', String(v));
    almacen.set('compacto', v); cerrarEtiquetas();
    setTimeout(() => { try { ajustarHoja(); } catch { /* aún sin libro */ } }, 50);
  };
  b.onclick = () => poner(!document.body.classList.contains('compacto'));
  eb.onclick = (e) => { e.stopPropagation(); const a = !tb.classList.contains('abierta'); tb.classList.toggle('abierta', a); eb.setAttribute('aria-expanded', String(a)); };
  tb.addEventListener('click', (e) => { if (e.target.closest('button')) setTimeout(() => { cerrarEtiquetas(); $('src').focus({ preventScroll: true }); }, 0); });
  document.addEventListener('click', (e) => { if (!tb.contains(e.target) && e.target !== eb) cerrarEtiquetas(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrarEtiquetas();
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); b.click(); }
  });
  if (almacen.get('compacto')) poner(true);
})();

// ------------------------------------------------------------ Sincronizar texto y página
// Con «Seguir en la página» activo: el párrafo donde está el cursor se marca y se muestra en la página,
// la página acompaña el desplazamiento del texto, y tocar un párrafo de la página lleva el texto hasta él.
const Sincro = (() => {
  let activo = !!almacen.get('sincro');
  let silencio = 0;                       // evita que un movimiento provocado por nosotros provoque otro
  let marcado = null, pendiente = false;
  const ta = () => $('src');
  const doc = () => $('vista').contentDocument;
  const lineaDe = (pos) => { let n = 0; const v = ta().value; for (let i = v.indexOf('\n'); i !== -1 && i < pos; i = v.indexOf('\n', i + 1)) n++; return n; };
  const posDeLinea = (n) => { const v = ta().value; let p = 0; for (let k = 0; k < n; k++) { const i = v.indexOf('\n', p); if (i === -1) return v.length; p = i + 1; } return p; };
  const bloqueDe = (linea) => {
    const d = doc(); if (!d) return null;
    let mejor = null, ml = -1;
    d.querySelectorAll('#c [data-l]').forEach((el) => { const l = +el.dataset.l; if (l <= linea && l >= ml) { mejor = el; ml = l; } });
    return mejor;
  };
  const marcar = (el) => {
    if (marcado && marcado !== el) marcado.classList.remove('sincro-activo');
    marcado = el; if (el) el.classList.add('sincro-activo');
  };
  const llevarPagina = (el, arriba) => {
    const d = doc(); if (!d || !el) return;
    const w = d.defaultView, r = el.getBoundingClientRect(), alto = w.innerHeight;
    const quiero = arriba ? 24 : alto / 3;
    silencio = Date.now() + 250;
    w.scrollTo({ top: Math.max(0, w.scrollY + r.top - quiero), behavior: 'auto' });
  };
  const alCursor = () => {
    if (!activo) return;
    const el = bloqueDe(lineaDe(ta().selectionStart)); marcar(el);
    const d = doc(); if (!d || !el) return;
    const r = el.getBoundingClientRect(), alto = d.defaultView.innerHeight;
    if (r.top < 0 || r.bottom > alto) llevarPagina(el, false);   // solo si no se ve
  };
  const alDesplazar = () => {
    if (!activo || Date.now() < silencio || pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => {
      pendiente = false;
      const t = ta(); let lo = 0, hi = t.value.length;
      for (let k = 0; k < 18 && lo < hi; k++) { const mid = (lo + hi) >> 1; if (alturaTextoHasta(mid) < t.scrollTop + 4) lo = mid + 1; else hi = mid; }
      const el = bloqueDe(lineaDe(lo)); if (el) llevarPagina(el, true);
    });
  };
  const alTocarPagina = (e) => {
    if (!activo) return;
    const el = e.target.closest?.('[data-l]'); if (!el) return;
    const pos = posDeLinea(+el.dataset.l);
    silencio = Date.now() + 250;
    marcar(el);
    mostrarEnTexto(pos, pos, true);
  };
  const conectarPagina = () => {
    const d = doc(); if (!d || d.__sincro) return;
    d.__sincro = true; d.addEventListener('click', alTocarPagina);
  };
  const poner = (v) => {
    activo = v; almacen.set('sincro', v);
    const b = $('b-sincro'); if (b) b.setAttribute('aria-pressed', String(v));
    if (v) { conectarPagina(); alCursor(); } else marcar(null);
  };
  const iniciar = () => {
    const b = $('b-sincro'); if (!b) return;
    b.setAttribute('aria-pressed', String(activo));
    b.onclick = () => poner(!activo);
    const t = ta();
    ['click', 'keyup', 'focus'].forEach((ev) => t.addEventListener(ev, () => setTimeout(alCursor, 0)));
    t.addEventListener('scroll', alDesplazar);
  };
  return {
    iniciar,
    despuesDeRenderizar() {
      marcado = null; conectarPagina(); Notas.conectar(doc());
      if (activo) { const el = bloqueDe(lineaDe(ta().selectionStart)); marcar(el); }
    },
  };
})();
Sincro.iniciar();

window.Buscar?.iniciar({
  textarea: $('src'), api, libro: () => estado.libro, capActual: () => estado.cap?.ruta,
  abrirCapitulo: (ruta) => { $('sel-cap').value = ruta; return abrirCapitulo(ruta); },
  mostrar: mostrarEnTexto,
});

// ------------------------------------------------------------ Fotos
const versionFoto = {};   // ruta relativa -> marca para no ver la foto vieja guardada en el navegador
const urlFoto = (rel) => {
  const r = rel.replace(/^\.\//, '');
  return `/api/raw?ruta=${encodeURIComponent(estado.libro.base + '/' + r)}${versionFoto[r] ? '&v=' + versionFoto[r] : ''}`;
};
const RE_FOTO = /^!\[([^\]]*)\]\(([^)\s]+)\)(\{[^}]*\})?[ \t]*$/gm;
function fotosDelTexto() {
  return [...$('src').value.matchAll(RE_FOTO)].map((m) => ({ pos: m.index, linea: m[0], epigrafe: m[1], ruta: m[2], marca: m[3] || '' }));
}
function dibujarFotos() {
  const fotos = fotosDelTexto();
  const ol = $('lista-fotos');
  if (!fotos.length) { ol.innerHTML = '<li class="ayuda">Este capítulo no tiene fotos. Para agregar una, usá el botón de foto de la barra de etiquetas y después volvé acá.</li>'; return; }
  ol.innerHTML = fotos.map((f, i) => {
    const pendiente = /(^|\/)pendiente-/.test(f.ruta);
    return `<li class="foto-fila${pendiente ? ' pendiente' : ''}" data-i="${i}">
      <img src="${/^https?:/.test(f.ruta) ? esc(f.ruta) : esc(urlFoto(f.ruta))}" alt="" loading="lazy">
      <div class="foto-datos"><div class="foto-epi">${esc(f.epigrafe || '(sin epígrafe)')}</div>
        <div class="ayuda">${pendiente ? 'Falta la foto · ' : ''}${esc(f.ruta.replace(/^img\//, ''))}</div>
        <label class="boton-archivo"><span>${pendiente ? 'Subir foto' : 'Cambiar foto'}</span><input type="file" accept="image/*" hidden></label>
        <span class="foto-estado" role="status"></span></div></li>`;
  }).join('');
}
// Achica la foto (lado mayor 1800 px, JPG) para que suba rápido y pese poco en el libro.
async function achicarFoto(archivo) {
  const bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
$('b-fotos').onclick = () => { dibujarFotos(); $('dlg-fotos').showModal(); };
$('lista-fotos').addEventListener('change', async (e) => {
  const inp = e.target.closest('input[type=file]'); if (!inp || !inp.files[0]) return;
  const fila = inp.closest('.foto-fila'); const est = fila.querySelector('.foto-estado');
  if ($('src').readOnly) { est.textContent = 'Estás viendo una versión anterior.'; return; }
  const f = fotosDelTexto()[+fila.dataset.i]; if (!f) return;
  est.textContent = 'Subiendo…';
  try {
    const datos = await achicarFoto(inp.files[0]);
    const base = f.ruta.replace(/^.*\//, '').replace(/\.[^.]+$/, '').replace(/^pendiente-/, 'foto-');
    const r = await api('/api/foto', { metodo: 'POST', cuerpo: { libro: estado.libro.id, nombre: base, datos } });
    versionFoto[r.ruta] = Date.now();
    // se cambia solo la ruta de esa línea, para que Deshacer la devuelva
    const actual = fotosDelTexto()[+fila.dataset.i];
    const nueva = actual.linea.replace(`](${actual.ruta})`, `](${r.ruta})`);
    reemplazar(actual.pos, actual.pos + actual.linea.length, nueva);
    aviso('Foto subida.'); dibujarFotos(); renderizar();
  } catch (err) { est.textContent = err.message || 'No se pudo subir la foto.'; }
  inp.value = '';
});

// ------------------------------------------------------------ Vista previa
// «letra» agranda o achica solo la tipografía (todo lo que está en pt); la página (en mm) no cambia,
// así se ve cuántos caracteres entran por línea con una letra más chica o más grande.
function variablesFicha(f, letra = 1) {
  const v = [];
  for (const [s, valores] of Object.entries(f)) {
    if (!valores || typeof valores !== 'object' || Array.isArray(valores) || s === 'paginacion') continue;
    for (const [k, val] of Object.entries(valores)) {
      let x = val;
      if (k === 'familia') x = `"${val}"`;
      else if (letra !== 1 && /^\s*[\d.]+\s*pt\s*$/.test(String(val))) x = `${+(parseFloat(val) * letra).toFixed(2)}pt`;
      v.push(`--${s}-${k}: ${x};`);
    }
  }
  return `:root{${v.join('')}}`;
}

const CSS_VISTA = `
html{background:#e9e7e2;overflow-x:hidden}
body{margin:0;padding:16px 12px 60px}
.hoja{background:#fff;color:#000;width:var(--pagina-ancho);margin:0 auto;box-sizing:border-box;
  padding:var(--pagina-margen-superior) var(--pagina-margen-exterior) var(--pagina-margen-inferior) var(--pagina-margen-interior);
  box-shadow:0 1px 3px rgba(0,0,0,.18)}
.encabezado{font-size:var(--tipografia-pie,8pt);text-align:right;color:#555;margin-bottom:10mm}
.sincro-activo{background:rgba(255,214,0,.28);outline:2px solid rgba(230,170,0,.55);outline-offset:2px;border-radius:2px;transition:background .15s}
.nota-interna{display:block!important;font-family:system-ui,sans-serif;font-size:12px;line-height:1.45;background:#fff6e5;border:1px dashed #b7791f;padding:6px 8px;margin:8px 0}
.nota-interna p{text-indent:0;text-align:left}
.nota-interna::before{content:"Nota interna · no se imprime";display:block;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#8a5a12;margin-bottom:3px}
.desconocida{outline:1px dashed #c0392b;outline-offset:2px}
.desconocida::before{content:"Etiqueta desconocida: " attr(data-clase);display:block;font:11px system-ui,sans-serif;color:#c0392b}
.falta-img{border:1px dashed #999;padding:2em;font:12px system-ui,sans-serif;color:#666}
.marca-anio{display:block!important;font:11px system-ui,sans-serif;color:#0a5c8a;border-top:1px dashed #7fb3d5;padding-top:2px;margin:6px 0;text-align:left}
.marca-anio::before{content:"Desde acá, el pie de página dice: "}
.pie-vista{font:11px system-ui,sans-serif;color:#777;text-align:center;margin-top:16px}
.ref-nota{font-size:.7em;line-height:0}
.ref-nota,.notas-pie p{cursor:pointer}
.notas-pie p.fuente{color:#3b5b7a}.notas-pie p.fuente span::after{content:" fuente";font:9px system-ui,sans-serif;color:#7a8ea3;margin-left:2px}sup.ref-nota.fuente{color:#3b5b7a}
.notas-pie{margin:.8em 0 1.2em;padding-top:.4em;border-top:.4pt solid #000;width:40%;font-size:8pt;line-height:10.2pt}
.notas-pie p{text-indent:0;margin:0 0 .3em}`;

function prepararVista() {
  const L = estado.libro;
  const estilos = (L.estilos || '').replace(/url\(["']?(?!https?:|data:|\/)([^"')]+)["']?\)/g,
    (m, rel) => `url("/api/raw?ruta=${encodeURIComponent(L.fichaDir + '/' + rel)}")`);
  const doc = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style id="vars">${variablesFicha(L.ficha, letraVista())}</style>
<style>${estilos}</style><style>${CSS_VISTA}</style></head><body><div class="hoja"><div class="encabezado" id="enc"></div><div id="c"></div></div>
<p class="pie-vista">Vista continua. La paginación final la hace la exportación a PDF.</p></body></html>`;
  const f = $('vista');
  f.onload = () => {
    ajustarHoja(); renderizar();
    f.contentWindow.addEventListener('resize', ajustarHoja);
  };
  f.srcdoc = doc;
}

// La hoja se escala para entrar justo en el ancho del panel: se ve la página entera,
// con los mismos cortes de línea que el libro, y nunca hace falta moverse a los costados.
function ajustarHoja() {
  const d = $('vista').contentDocument; const h = d?.querySelector('.hoja'); if (!h) return;
  h.style.zoom = 1;
  const disponible = d.documentElement.clientWidth - 24;      // padding del body
  const ancho = h.getBoundingClientRect().width;
  if (ancho > 0) h.style.zoom = Math.min(1.6, disponible / ancho).toFixed(4);
}
const letraVista = () => +$('zoom').value || 1;
$('zoom').onchange = () => {
  almacen.set('letra', $('zoom').value);
  $('original').style.setProperty('--or-letra', letraVista());
  const d = $('vista').contentDocument; const v = d?.getElementById('vars');
  if (v && estado.libro) { v.textContent = variablesFicha(estado.libro.ficha, letraVista()); ajustarHoja(); }
};
{ const z = almacen.get('letra'); if (z && [...$('zoom').options].some((o) => o.value === z)) $('zoom').value = z; }
$('original').style.setProperty('--or-letra', letraVista());

// ------------------------------------------------------------ Divisor entre texto y página
// Se arrastra para dar más lugar a uno u otro panel (también con las flechas del teclado;
// doble clic vuelve a la mitad). La página se reacomoda sola al nuevo ancho.
(() => {
  const main = $('main'); const div = $('divisor'); if (!div) return;
  const aplicar = (p) => {
    p = Math.min(0.8, Math.max(0.2, p));
    main.style.setProperty('--izq', `${p}fr`); main.style.setProperty('--der', `${1 - p}fr`);
    div.setAttribute('aria-valuenow', Math.round(p * 100));
    return p;
  };
  let actual = aplicar(almacen.get('divisor') ?? 0.49);
  const guardar = () => almacen.set('divisor', actual);
  div.addEventListener('pointerdown', (e) => {
    e.preventDefault(); div.setPointerCapture(e.pointerId); main.classList.add('arrastrando');
    const r = main.getBoundingClientRect();
    const mover = (ev) => { actual = aplicar((ev.clientX - r.left) / r.width); };
    const soltar = () => {
      main.classList.remove('arrastrando'); guardar();
      div.removeEventListener('pointermove', mover); div.removeEventListener('pointerup', soltar); div.removeEventListener('pointercancel', soltar);
    };
    div.addEventListener('pointermove', mover); div.addEventListener('pointerup', soltar); div.addEventListener('pointercancel', soltar);
  });
  div.addEventListener('keydown', (e) => {
    const paso = { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key];
    if (paso) { e.preventDefault(); actual = aplicar(actual + paso); guardar(); }
  });
  div.addEventListener('dblclick', () => { actual = aplicar(0.49); guardar(); });
})();

// Convierte el texto marcado en HTML con las mismas clases que produce la exportación (herramientas/marcas.lua).
function inline(s) {
  // los caracteres escapados (\* \_ \[ …) se muestran tal cual y no abren cursiva
  const esc2 = []; s = s.replace(/\\([\\*_\[\]<`#>])/g, (m, c) => { esc2.push(c); return `\u0000${esc2.length - 1}\u0000`; });
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/&quot;(.+?)&quot;/g, '“$1”')
    .replace(/(^|[\s(])--(?=\s|$)/g, '$1–')
    .replace(/\u0000(\d+)\u0000/g, (m, k) => esc(esc2[+k]));
}
function figura(linea) {
  const m = linea.match(/^!\[([^\]]*)\]\(([^)\s]+)\)(\{\.([\w-]+)\})?\s*$/); if (!m) return null;
  const ruta = /^https?:/.test(m[2]) ? m[2] : urlFoto(m[2]);
  return `<figure class="${esc(m[4] || '')}"><img src="${esc(ruta)}" alt="${esc(m[1])}" onerror="this.outerHTML='<div class=falta-img>No encuentro la imagen ${esc(m[2])}</div>'">${m[1] ? `<figcaption>${inline(m[1])}</figcaption>` : ''}</figure>`;
}
function entradaGlosario(t) {
  const cortes = [/\s\(/, /:/, /\.\s/, /\.$/].map((r) => t.search(r)).filter((x) => x > 0);
  if (!cortes.length) return inline(t);
  const c = Math.min(...cortes);
  return `<span class="termino">${inline(t.slice(0, c))}</span>${inline(t.slice(c))}`;
}
const CLASES_CONOCIDAS = () => new Set((estado.libro.ficha.etiquetas || []).map((e) => tipoDeMarca(e.marca)).filter((t) => t?.tipo === 'bloque').map((t) => t.clase));
// Bloques que respetan los renglones («lineas: si» en la ficha)
const CLASES_CON_RENGLONES = () => new Set((estado.libro.ficha.etiquetas || []).filter((e) => /^(si|sí|true)$/i.test(String(e.lineas ?? '')))
  .map((e) => tipoDeMarca(e.marca)).filter((t) => t?.tipo === 'bloque').map((t) => t.clase));

// Pone en la primera etiqueta el número de línea del Markdown de donde sale (data-l): con eso la vista
// previa y el texto saben cuál es el párrafo del otro.
const marcarLinea = (html, n) => (n == null ? html : html.replace(/^<(\w+)/, `<$1 data-l="${n}"`));

function aHtml(texto) {
  const notas = {}; const ordenF = [], ordenN = []; const SIMB = ['*', '†', '‡', '§', '**', '††', '‡‡', '§§']; const hayF = /\[\^f[\w-]*\]/.test(texto);
  texto = texto.replace(/^\[\^([\w-]+)\]:\s*(.*)$/gm, (m, id, t) => { notas[id] = t; return ''; });
  const L = texto.replace(/\r/g, '').split('\n');
  const conocidas = CLASES_CONOCIDAS();
  const renglones = CLASES_CON_RENGLONES();
  let h = ''; let buf = []; let lista = []; let cita = []; let bufIni = 0, citaIni = 0;
  // «ini» es la línea del texto donde empieza lineas[0]
  const parrafos = (lineas, clase, ini = 0) => {
    const grupos = []; let g = null;
    lineas.forEach((x, k) => { if (!x.trim()) { g = null; return; } if (!g) { g = { ini: ini + k, ls: [] }; grupos.push(g); } g.ls.push(x); });
    return grupos.map(({ ini: n, ls }) => {
      const p = ls.join('\n').trim();
      if (clase === 'contacto') return marcarLinea(p.split('\n').map((x) => `<p>${inline(x)}</p>`).join(''), n);
      if (renglones.has(clase)) return marcarLinea(`<p>${p.split('\n').map((x) => inline(x.trim())).join('<br>')}</p>`, n);
      const f = figura(p); if (f) return marcarLinea(f, n);
      const plano = p.replace(/\n/g, ' ');
      return marcarLinea(`<p>${clase === 'entrada' ? entradaGlosario(plano) : inline(plano)}</p>`, n);
    }).join('');
  };
  const vaciarP = () => { if (buf.length) { h += parrafos(buf, undefined, bufIni); buf = []; } };
  const vaciarL = () => { if (lista.length) { h += marcarLinea(`<ol start="${lista[0].n}">${lista.map((x) => marcarLinea(`<li>${inline(x.t)}</li>`, x.l)).join('')}</ol>`, lista[0].l); lista = []; } };
  const vaciarC = () => { if (cita.length) { h += marcarLinea(`<blockquote>${parrafos(cita, undefined, citaIni)}</blockquote>`, citaIni); cita = []; } };
  const vaciar = () => { vaciarP(); vaciarL(); vaciarC(); };
  // Las notas van justo debajo del bloque donde se citan (como al pie de la página), numeradas en orden.
  let marca = 0;
  const volcar = () => {
    let nuevo = h.slice(marca); const aqui = [];
    // notas de fuente ([^f1]: van al final del libro) numeradas 1, 2…; las del traductor, con *, †, ‡…
    const num = (id) => (/^f/.test(id) ? String(ordenF.indexOf(id) + 1) : !hayF ? String(ordenN.indexOf(id) + 1) : SIMB[ordenN.indexOf(id)] || `*${ordenN.indexOf(id) + 1}`);
    nuevo = nuevo.replace(/\[\^([\w-]+)\]/g, (m, id) => {
      const lista = /^f/.test(id) ? ordenF : ordenN;
      if (!lista.includes(id)) lista.push(id); if (!aqui.includes(id)) aqui.push(id);
      return `<sup class="ref-nota${/^f/.test(id) ? ' fuente' : ''}" data-nota="${esc(id)}">${num(id)}</sup>`;
    });
    if (aqui.length) nuevo += `<div class="notas-pie">${aqui.map((id) => `<p data-nota="${esc(id)}"${/^f/.test(id) ? ' class="fuente" title="Nota de fuente: en el libro va al final, en «Notas»"' : ''}><span>${num(id)}.</span> ${inline(notas[id] || '(falta el texto de esta nota)')}</p>`).join('')}</div>`;
    h = h.slice(0, marca) + nuevo; marca = h.length;
  };
  for (let i = 0; i < L.length; i++) {
    volcar();
    const l = L[i];
    const div = l.match(/^:::\s*([\p{L}\w-]+)\s*$/u);
    if (div) {
      vaciar(); const clase = div[1]; const dentro = []; const lineaDiv = i; i++; const iniDentro = i;
      while (i < L.length && !/^:::\s*$/.test(L[i])) { dentro.push(L[i]); i++; }
      if (clase === 'año' || clase === 'anio') {
        h += marcarLinea(`<div class="marca-anio">año ${esc(dentro.join(' ').trim())}</div>`, lineaDiv); continue;
      }
      const ok = conocidas.has(clase) || clase === 'nota-interna';
      h += marcarLinea(`<div class="${esc(clase)}${ok ? '' : ' desconocida'}" data-clase="${esc(clase)}">${parrafos(dentro, clase, iniDentro)}</div>`, lineaDiv);
      continue;
    }
    const q = l.match(/^>\s?(.*)$/);
    if (q) { vaciarP(); vaciarL(); if (!cita.length) citaIni = i; cita.push(q[1]); continue; }
    if (cita.length && l.trim()) { cita.push(l); continue; }   // continuación perezosa de la cita
    if (/^\s*(\*\s*){3,}$|^\s*(-\s*){3,}$/.test(l)) { vaciar(); h += marcarLinea('<hr>', i); continue; }
    const t = l.match(/^(#{1,4})\s+(.*?)\s*(?:\{([^}]*)\})?\s*$/);
    if (t) {
      vaciar(); const n = t[1].length, tx = t[2];
      const clases = (t[3] || '').split(/\s+/).filter((c) => c.startsWith('.')).map((c) => c.slice(1)).join(' ');
      if (n === 2) {
        const p = tx.match(/^(Parte\s+[IVXLC]+)\s*:?\s*(.*)$/i);
        h += marcarLinea(p ? `<h2 class="parte"><span>${esc(p[1])}</span>${p[2] ? `<span>${inline(p[2])}</span>` : ''}</h2>` : `<h2 class="seccion">${inline(tx)}</h2>`, i);
      } else h += marcarLinea(`<h${n}${clases ? ` class="${esc(clases)}"` : ''}>${inline(tx)}</h${n}>`, i);
      continue;
    }
    const li = l.match(/^(\d{1,3})\.\s+(.*)$/);
    if (li) { vaciarP(); vaciarC(); lista.push({ n: +li[1], t: li[2], l: i }); continue; }
    if (!l.trim()) { vaciar(); continue; }
    vaciarL(); vaciarC(); if (!buf.length) bufIni = i; buf.push(l);
  }
  vaciar();
  volcar();
  return h;
}

function renderizar() {
  window.Ortografia?.textoCambio();
  window.Comentarios?.textoCambio();
  window.Original?.textoCambio();
  const d = $('vista').contentDocument;
  const c = d?.getElementById('c'); if (!c || !estado.cap) return;
  const texto = $('src').value;
  c.innerHTML = aHtml(texto);
  d.getElementById('enc').textContent = (texto.match(/^#\s+(.+)$/m)?.[1] || '').replace(/\s*\{[^}]*\}\s*$/, '');
  Sincro.despuesDeRenderizar();
}

// ------------------------------------------------------------ Vista en pantallas chicas
function vista(v) {
  $('main').dataset.vista = v;
  $('tab-texto').setAttribute('aria-pressed', v === 'texto');
  $('tab-pagina').setAttribute('aria-pressed', v === 'pagina');
}
$('tab-texto').onclick = () => vista('texto');

// ------------------------------------------------------------ Panel derecho: página u original
window.Original?.iniciar({ textarea: $('src'), contenedor: $('original'), api, aviso, reemplazar: (x, y, t) => { window.Deshacer?.punto(); reemplazar(x, y, t); } });
function modoPanel(m) {
  const original = m === 'original';
  $('pv-pagina').setAttribute('aria-pressed', !original);
  $('pv-original').setAttribute('aria-pressed', original);
  $('vista').hidden = original; $('original').hidden = !original;
  $('main').classList.toggle('con-original', original);
  almacen.set('panel', m);
  window.Original?.mostrar(original);
  if (!original) ajustarHoja();
}
$('pv-pagina').onclick = () => modoPanel('pagina');
$('pv-original').onclick = () => modoPanel('original');
modoPanel(almacen.get('panel') === 'original' ? 'original' : 'pagina');
$('tab-pagina').onclick = () => vista('pagina');

// ------------------------------------------------------------ Ortografía
window.Ortografia?.iniciar({
  textarea: $('src'),
  interruptor: $('orto-activa'),
  contador: $('orto-contador'),
  aviso,
  alAgregarPalabra: (palabra) => api('/api/diccionario', { metodo: 'POST', cuerpo: { ruta: estado.libro?.diccionarioRuta, palabra } }),
});
window.Colaborar?.iniciarResaltado($('src'));
$('resaltar').checked = window.Colaborar?.resaltadoActivo?.() ?? true;
$('b-orto').onclick = () => window.Ortografia?.abrirPanel($('dlg-orto'), $('orto-lista'));
$('b-escucha').onclick = () => { location.href = `escucha.html?libro=${encodeURIComponent(estado.libro?.id || '')}&cap=${encodeURIComponent(estado.cap?.ruta || '')}`; };
$('b-orto-opc').onclick = () => {
  window.Ortografia?.abrirOpciones($('dlg-orto-opc'), $('orto-opc'), estado.libro?.palabrasDiccionario || 0);
  const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Ver y editar el diccionario'; b.className = 'dic-abrir';
  b.onclick = () => { $('dlg-orto-opc').close(); abrirDiccionario(); };
  // debajo de la línea que dice cuántas palabras tiene el diccionario
  const fijas = $('orto-opc').querySelectorAll('.opc-fija');
  if (fijas.length) fijas[fijas.length - 1].after(b); else $('orto-opc').prepend(b);
};

// ------------------------------------------------------------ Diccionario de la colección (ver y quitar palabras)
let palabrasDic = [];
async function abrirDiccionario() {
  if (!estado.libro?.diccionarioRuta) return;
  $('dic-filtro').value = ''; $('dic-lista').innerHTML = '<li class="cuando">Cargando…</li>';
  $('dlg-diccionario').showModal();
  try {
    const a = await api(`/api/archivo?ruta=${encodeURIComponent(estado.libro.diccionarioRuta)}`);
    palabrasDic = a.texto.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    dibujarDiccionario();
  } catch (e) { $('dic-lista').innerHTML = `<li class="error">${esc(e.message)}</li>`; }
}
function dibujarDiccionario() {
  const q = $('dic-filtro').value.trim().toLocaleLowerCase('es');
  const norm = (t) => t.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const lista = palabrasDic.filter((w) => !q || norm(w).includes(norm(q)));
  $('dic-cuenta').textContent = `${palabrasDic.length} palabras${q ? ` · ${lista.length} coinciden` : ''}`;
  $('dic-lista').innerHTML = lista.slice(0, 300).map((w) => `<li><span class="que">${esc(w)}</span><div class="der"><button type="button" data-quitar="${esc(w)}">Quitar</button></div></li>`).join('')
    + (lista.length > 300 ? '<li class="cuando">Hay más: escribí en el buscador para acotar.</li>' : '');
}
$('dic-filtro').addEventListener('input', dibujarDiccionario);
$('dic-lista').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-quitar]'); if (!b) return;
  const w = b.dataset.quitar; b.disabled = true; b.textContent = 'Quitando…';
  try {
    await api('/api/diccionario-quitar', { metodo: 'POST', cuerpo: { ruta: estado.libro.diccionarioRuta, palabra: w } });
    palabrasDic = palabrasDic.filter((x) => x !== w);
    estado.libro.palabrasDiccionario = palabrasDic.length;
    window.Ortografia?.diccionario(palabrasDic);
    dibujarDiccionario(); aviso(`«${w}» ya no está en el diccionario`);
  } catch (err) { b.disabled = false; b.textContent = 'Quitar'; aviso(err.message, 5000); }
});

// ------------------------------------------------------------ Comentarios
// El texto y el panel de comentarios van uno al lado del otro
(() => {
  const env = $('src').parentNode; const fila = document.createElement('div'); fila.className = 'fila-ed';
  env.parentNode.insertBefore(fila, env); fila.appendChild(env); fila.appendChild($('panel-com'));
})();
window.Comentarios?.iniciar({
  textarea: $('src'), panel: $('panel-com'), botonPanel: $('b-comentarios'), botonComentar: $('b-comentar'),
  api, aviso, usuario: () => estado.usuario || {}, soloLectura: () => !!estado.viendoVersion,
  alCambiarCantidad: (ruta, n) => {
    const c = estado.libro?.capitulos.find((x) => x.ruta === ruta);
    if (c && c.comentarios !== n) { c.comentarios = n; actualizarPendientes(); }
  },
});

// ------------------------------------------------------------ Revisión y aprobación
window.Revision?.iniciar({
  dialogo: $('dlg-revision'), cuerpo: $('revision-cuerpo'), api, aviso,
  usuario: () => estado.usuario || {}, libro: () => estado.libro,
  alActualizarPendientes: (lista) => actualizarPendientes(lista),
  // para revisar junto al texto
  texto: () => $('src').value,
  capActual: () => estado.cap?.ruta,
  tituloCap: () => estado.cap?.titulo || '',
  abrirCapitulo: (ruta) => abrirCapitulo(ruta),
  reemplazar: (a, b, t) => { window.Deshacer?.punto(); reemplazar(a, b, t); },
  mostrarEnTexto: (a, b, f) => mostrarEnTexto(a, b, f),
  ponerNota: (t) => { if (!$('nota').value.trim()) $('nota').value = t; },
  recargarLibro: () => abrirLibro(estado.libro.id),
  guardarYa: async () => {
    for (let k = 0; k < 100 && SYNC.guardando; k++) await new Promise((ok) => setTimeout(ok, 100));
    if (hayCambios()) await guardar(null, { auto: true });
    for (let k = 0; k < 100 && SYNC.guardando; k++) await new Promise((ok) => setTimeout(ok, 100));
    if (hayCambios()) throw new Error('No se pudo guardar el texto antes de aprobar. Probá de nuevo.');
  },
  alAprobar: async () => { try { actualizarPendientes(await api(`/api/pendientes?libro=${encodeURIComponent(estado.libro.id)}`)); } catch { /* sin conexión */ } },
  alCambiarCapitulo: (ruta) => {
    if (estado.cap?.ruta !== ruta) return;
    if (hayCambios()) aviso('Se rechazaron cambios de este capítulo: guardá o descartá lo tuyo y volvé a abrirlo.', 6000);
    else abrirCapitulo(ruta, true);
  },
});
$('b-cambios').onclick = () => window.Revision?.abrir();
$('b-revisar-aqui').onclick = () => window.Revision?.revisarEnTexto(estado.cap.ruta, estado.cap.titulo);
