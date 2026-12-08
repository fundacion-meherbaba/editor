// API del editor de libros (función de Netlify).
// Hace de intermediario entre el editor y el repositorio de GitHub:
// el token de GitHub nunca llega al navegador.
//
// Variables de entorno (Netlify → Site configuration → Environment variables):
//   GITHUB_TOKEN      token de GitHub con permiso de lectura/escritura en el repositorio
//   GITHUB_REPO       dueño/repositorio (por defecto fundacion-meherbaba/libros)
//   GITHUB_RAMA       rama publicada: lo aprobado (por defecto main)
//   GITHUB_BORRADOR   rama de trabajo: donde guardan los colaboradores (por defecto borrador)
//   PUBLICADORES      correos que pueden aprobar cambios (además deben estar en EDITORES)
//   GOOGLE_CLIENT_ID  ID de cliente OAuth de Google (para "Entrar con Google")
//   EDITORES          correos autorizados, separados por coma (o @dominio.org para todo un dominio)
//   SESSION_SECRET    texto largo al azar para firmar las sesiones

import crypto from 'node:crypto';

const GH = 'https://api.github.com';
const DURACION_SESION = 12 * 60 * 60 * 1000; // 12 horas

const env = (k, d = '') => process.env[k] || d;
const REPO = () => env('GITHUB_REPO', 'fundacion-meherbaba/libros');
const RAMA = () => env('GITHUB_RAMA', 'main');            // versión publicada
const BORRADOR = () => env('GITHUB_BORRADOR', 'borrador'); // versión de trabajo

// Los capítulos se corrigen en el borrador; todo lo demás (fichas, diccionario) va directo a lo publicado.
const esCapitulo = (p) => /^libros\/[^/]+\/capitulos\/[^/]+\.md$/.test(p || '');

// ------------------------------------------------------------ respuestas
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
const error = (status, mensaje, extra = {}) => json({ error: mensaje, ...extra }, status);

// ------------------------------------------------------------ sesiones
function hmac(texto) {
  return crypto.createHmac('sha256', env('SESSION_SECRET')).update(texto).digest('base64url');
}

function firmar(obj) {
  const p = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${p}.${hmac(p)}`;
}

function enLista(variable, email) {
  if (!email) return false;
  const e = email.toLowerCase();
  return env(variable)
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter(Boolean)
    .some((x) => x === e || (x.startsWith('@') && e.endsWith(x)));
}
export const autorizado = (email) => enLista('EDITORES', email);
export const publicador = (email) => enLista('PUBLICADORES', email);

function leerSesion(req) {
  if (!env('SESSION_SECRET')) return null;
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)sesion=([^;]+)/);
  if (!m) return null;
  const [p, s] = m[1].split('.');
  if (!p || !s) return null;
  const esperado = hmac(p);
  if (s.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(esperado))) return null;
  let datos;
  try { datos = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')); } catch { return null; }
  if (!datos.exp || datos.exp < Date.now()) return null;
  if (!autorizado(datos.email)) return null; // si se lo quita de la lista, pierde acceso enseguida
  return datos;
}

const cookie = (valor, maxAge) =>
  `sesion=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function verificarGoogle(credential) {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!r.ok) return null;
  const t = await r.json();
  const verificado = t.email_verified === true || t.email_verified === 'true';
  const emisor = ['accounts.google.com', 'https://accounts.google.com'].includes(t.iss);
  if (t.aud !== env('GOOGLE_CLIENT_ID') || !verificado || !emisor) return null;
  return { email: t.email, nombre: t.name || t.given_name || t.email.split('@')[0] };
}

// ------------------------------------------------------------ GitHub
async function gh(ruta, opciones = {}) {
  return fetch(GH + ruta, {
    ...opciones,
    headers: {
      authorization: `Bearer ${env('GITHUB_TOKEN')}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'editor-libros',
      ...(opciones.headers || {}),
    },
  });
}

async function ghJson(ruta, opciones) {
  const r = await gh(ruta, opciones);
  const texto = await r.text();
  let datos = null;
  try { datos = texto ? JSON.parse(texto) : null; } catch { datos = texto; }
  return { ok: r.ok, status: r.status, datos };
}

async function graphql(query, variables) {
  const r = await ghJson('/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  if (!r.ok || r.datos?.errors) throw new Error('GraphQL: ' + JSON.stringify(r.datos?.errors || r.status));
  return r.datos.data;
}

const codificar = (ruta) => ruta.split('/').map(encodeURIComponent).join('/');

// Solo se puede leer dentro de libros/ y colecciones/; escribir, solo texto.
const rutaValida = (p) =>
  typeof p === 'string' && /^(libros|colecciones)\/[A-Za-z0-9_\-./]+$/.test(p) && !p.includes('..') && !p.includes('//');
const rutaEscribible = (p) => rutaValida(p) && /\.(md|ya?ml|css|txt)$/.test(p);

const TIPOS = {
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', gif: 'image/gif', webp: 'image/webp',
  css: 'text/css; charset=utf-8', md: 'text/markdown; charset=utf-8', yaml: 'text/yaml; charset=utf-8', pdf: 'application/pdf',
};

// ------------------------------------------------------------ rutas
const QUERY_ARBOL = `query($owner:String!,$name:String!,$expr:String!){
  repository(owner:$owner,name:$name){ object(expression:$expr){ ... on Tree {
    entries { name path oid type object { ... on Blob { text } } } } } } }`;

async function arbol(ruta, rama = RAMA()) {
  const [owner, name] = REPO().split('/');
  const d = await graphql(QUERY_ARBOL, { owner, name, expr: `${rama}:${ruta}` });
  return d.repository?.object?.entries || [];
}

// Crea la rama borrador (copia de lo publicado) si todavía no existe.
let borradorListo = false;
async function asegurarBorrador() {
  if (borradorListo) return;
  const r = await ghJson(`/repos/${REPO()}/git/ref/heads/${BORRADOR()}`);
  if (!r.ok) {
    const m = await ghJson(`/repos/${REPO()}/git/ref/heads/${RAMA()}`);
    if (!m.ok) throw new Error('No encontré la rama publicada.');
    const c = await ghJson(`/repos/${REPO()}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${BORRADOR()}`, sha: m.datos.object.sha }) });
    if (!c.ok && c.status !== 422) throw new Error('No pude crear la rama borrador.');
  }
  borradorListo = true;
}

// Versiones de un capítulo en el borrador, de la más nueva a la más vieja,
// hasta llegar a la que coincide con lo publicado (esa queda afuera).
const QUERY_HISTORIA = `query($owner:String!,$name:String!,$qn:String!,$path:String!,$n:Int!){
  repository(owner:$owner,name:$name){ ref(qualifiedName:$qn){ target{ ... on Commit {
    history(path:$path, first:$n){ nodes{ oid message author{ name email date }
      file(path:$path){ object{ ... on Blob{ text } } } } } } } } } }`;

async function historiaBorrador(ruta, publicado, n = 25) {
  const [owner, name] = REPO().split('/');
  const d = await graphql(QUERY_HISTORIA, { owner, name, qn: `refs/heads/${BORRADOR()}`, path: ruta, n });
  const nodos = d.repository?.ref?.target?.history?.nodes || [];
  const out = [];
  for (const c of nodos) {
    const texto = c.file?.object?.text ?? '';
    if (normalizar(texto) === normalizar(publicado)) break;
    out.push({ sha: c.oid, autor: c.author?.name, email: c.author?.email, fecha: c.author?.date, mensaje: (c.message || '').split('\n')[0], texto });
  }
  return out;
}
// «libros/x» + «../../colecciones/y/ficha.yaml» -> «colecciones/y/ficha.yaml»
function resolver(dir, rel) {
  const pila = [];
  for (const p of [...dir.split('/'), ...rel.split('/')]) { if (p === '..') pila.pop(); else if (p && p !== '.') pila.push(p); }
  return pila.join('/');
}
const normalizar = (t) => String(t || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();

async function archivo(ruta, ref) {
  const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}?ref=${encodeURIComponent(ref || RAMA())}`);
  if (!r.ok) return null;
  return { texto: Buffer.from(r.datos.content || '', 'base64').toString('utf8'), sha: r.datos.sha };
}

// libros/x/capitulos/05-algo.md -> libros/x/comentarios/05-algo.json
const rutaComentarios = (cap) => cap.replace(/\/capitulos\/([^/]+)\.md$/, '/comentarios/$1.json');
function leerComentarios(a) {
  if (!a) return [];
  try { const d = JSON.parse(a.texto); return Array.isArray(d.comentarios) ? d.comentarios : []; } catch { return []; }
}

const tituloDe = (texto, nombre) => (texto?.match(/^#\s+(.+)$/m)?.[1] || nombre.replace(/\.md$/, '')).trim();

// Guarda un archivo en una rama, detectando si otra persona lo cambió mientras tanto.
async function escribir(ruta, texto, sha, mensaje, u, rama, verbo = 'Editado por') {
  let enRama = await archivo(ruta, rama);
  let shaEnvio = sha;
  if (!enRama && rama === BORRADOR()) {
    // primera corrección de este capítulo: el borrador todavía no tiene copia propia
    const pub = await archivo(ruta, RAMA());
    if (pub && sha && pub.sha !== sha) return conflicto(ruta, rama, pub);
    shaEnvio = undefined;
  } else if (enRama && sha && enRama.sha !== sha) {
    return conflicto(ruta, rama, enRama);
  } else if (enRama && !sha) {
    shaEnvio = enRama.sha;
  }
  const cuerpo = {
    message: String(mensaje).slice(0, 200) + `\n\n${verbo} ${u.nombre} <${u.email}> desde el editor.`,
    content: Buffer.from(texto, 'utf8').toString('base64'),
    branch: rama,
    author: { name: u.nombre, email: u.email },
    ...(shaEnvio ? { sha: shaEnvio } : {}),
  };
  const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}`, { method: 'PUT', body: JSON.stringify(cuerpo) });
  if (r.ok) return json({ sha: r.datos.content.sha, commit: r.datos.commit.sha });
  if (r.status === 409 || (r.status === 422 && /sha/i.test(JSON.stringify(r.datos)))) {
    return conflicto(ruta, rama, (await archivo(ruta, rama)) || (await archivo(ruta, RAMA())));
  }
  return error(502, 'GitHub no aceptó el cambio.', { detalle: r.datos?.message });
}

async function conflicto(ruta, rama, actual) {
  const ultimo = await ghJson(`/repos/${REPO()}/commits?path=${encodeURIComponent(ruta)}&sha=${rama}&per_page=1`);
  const c = ultimo.datos?.[0]?.commit;
  return error(409, 'Otra persona guardó cambios en este capítulo mientras lo editabas.', {
    actual, por: c?.author?.name, fecha: c?.author?.date,
  });
}

const rutas = {
  // ---- públicas
  'GET /api/config': async () => json({ googleClientId: env('GOOGLE_CLIENT_ID'), repo: REPO() }),

  'POST /api/sesion': async (req) => {
    if (!env('SESSION_SECRET') || !env('GOOGLE_CLIENT_ID')) return error(500, 'Falta configurar el inicio de sesión en Netlify.');
    const { credential } = await req.json().catch(() => ({}));
    if (!credential) return error(400, 'Falta la credencial de Google.');
    const u = await verificarGoogle(credential);
    if (!u) return error(401, 'No se pudo verificar la cuenta de Google.');
    if (!autorizado(u.email)) return error(403, `La cuenta ${u.email} no está habilitada. Pedile acceso a quien administra el editor.`);
    const sesion = { ...u, exp: Date.now() + DURACION_SESION };
    return json({ email: u.email, nombre: u.nombre, publicador: publicador(u.email) }, 200, { 'set-cookie': cookie(firmar(sesion), DURACION_SESION / 1000) });
  },

  'POST /api/salir': async () => json({ ok: true }, 200, { 'set-cookie': cookie('', 0) }),

  // ---- con sesión
  'GET /api/sesion': async (req, u) => json({ email: u.email, nombre: u.nombre, publicador: publicador(u.email) }),

  'GET /api/libros': async () => {
    const entradas = await arbol('libros');
    const libros = [];
    for (const e of entradas.filter((x) => x.type === 'tree')) {
      const datos = await arbol(e.path);
      const yml = datos.find((x) => x.name === 'libro.yaml')?.object?.text || '';
      const campo = (k) => yml.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]?.replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '').trim();
      libros.push({ id: e.name, titulo: [campo('titulo') || e.name, campo('volumen')].filter(Boolean).join(' · ') });
    }
    return json(libros);
  },

  'GET /api/libro': async (req) => {
    const id = new URL(req.url).searchParams.get('id') || '';
    if (!/^[a-z0-9\-_]+$/i.test(id)) return error(400, 'Libro inválido.');
    const base = `libros/${id}`;
    const libro = await archivo(`${base}/libro.yaml`);
    if (!libro) return error(404, 'No encontré ese libro.');
    const fichaRel = libro.texto.match(/^ficha:\s*(\S+)/m)?.[1];
    if (!fichaRel) return error(500, 'El libro no indica qué ficha usa.');
    const fichaRuta = resolver(base, fichaRel);
    const ficha = await archivo(fichaRuta);
    if (!ficha) return error(500, `No encontré la ficha ${fichaRuta}.`);
    const fichaDir = fichaRuta.split('/').slice(0, -1).join('/');
    const estilosNombre = ficha.texto.match(/^estilos:\s*(\S+)/m)?.[1] || 'estilos.css';
    const estilos = await archivo(`${fichaDir}/${estilosNombre}`);
    const dicNombre = ficha.texto.match(/^diccionario:\s*(\S+)/m)?.[1] || 'diccionario.txt';
    const dicRuta = resolver(fichaDir, dicNombre);   // puede ser compartido: ../meher-baba/diccionario.txt
    const diccionario = await archivo(dicRuta);
    await asegurarBorrador();
    const [pub, bor, com] = await Promise.all([arbol(`${base}/capitulos`), arbol(`${base}/capitulos`, BORRADOR()), arbol(`${base}/comentarios`).catch(() => [])]);
    const abiertos = new Map();
    for (const e of com.filter((x) => x.type === 'blob' && x.name.endsWith('.json'))) {
      try { abiertos.set(e.name.replace(/\.json$/, '.md'), (JSON.parse(e.object?.text || '{}').comentarios || []).filter((c) => !c.resuelto).length); } catch { /* archivo dañado */ }
    }
    const mapa = new Map();
    for (const e of pub.filter((x) => x.type === 'blob' && x.name.endsWith('.md'))) mapa.set(e.path, { pub: e });
    for (const e of bor.filter((x) => x.type === 'blob' && x.name.endsWith('.md'))) mapa.set(e.path, { ...(mapa.get(e.path) || {}), bor: e });
    const caps = [...mapa.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ruta, { pub: p, bor: b }]) => {
        const e = b || p;
        const pendiente = !!b && (!p || normalizar(b.object?.text) !== normalizar(p.object?.text));
        return { ruta, nombre: e.name, titulo: tituloDe(e.object?.text, e.name), sha: e.oid, pendiente, nuevo: !p, comentarios: abiertos.get(e.name) || 0 };
      });
    return json({
      id, base,
      libro: { ruta: `${base}/libro.yaml`, texto: libro.texto, sha: libro.sha },
      ficha: { ruta: fichaRuta, dir: fichaDir, texto: ficha.texto, sha: ficha.sha },
      estilos: { ruta: `${fichaDir}/${estilosNombre}`, texto: estilos?.texto || '', sha: estilos?.sha },
      diccionario: { ruta: dicRuta, texto: diccionario?.texto || '' },
      capitulos: caps,
    });
  },

  // El texto de todos los capítulos de un libro (la versión de trabajo), para buscar en todo el libro.
  'GET /api/texto-libro': async (req) => {
    const id = new URL(req.url).searchParams.get('id') || '';
    if (!/^[a-z0-9\-_]+$/i.test(id)) return error(400, 'Libro inválido.');
    await asegurarBorrador();
    const base = `libros/${id}/capitulos`;
    const [pub, bor] = await Promise.all([arbol(base), arbol(base, BORRADOR())]);
    const m = new Map();
    for (const e of [...pub, ...bor]) if (e.type === 'blob' && e.name.endsWith('.md')) m.set(e.path, { ruta: e.path, sha: e.oid, texto: e.object?.text || '' });
    return json([...m.values()].sort((a, b) => a.ruta.localeCompare(b.ruta)));
  },

  // ¿Cambió el capítulo desde la última vez que se miró? Pregunta barata (usa ETag: si no cambió, GitHub
  // contesta 304 y no cuenta contra el límite de consultas). La usa el editor cada pocos segundos.
  'GET /api/version': async (req) => {
    const q = new URL(req.url).searchParams;
    const ruta = q.get('ruta'); const etag = q.get('etag') || '';
    if (!esCapitulo(ruta)) return error(400, 'Capítulo inválido.');
    for (const rama of [BORRADOR(), RAMA()]) {
      const r = await gh(`/repos/${REPO()}/commits?path=${encodeURIComponent(ruta)}&sha=${encodeURIComponent(rama)}&per_page=1`,
        { headers: etag && rama === BORRADOR() ? { 'if-none-match': etag } : {} });
      if (r.status === 304) return json({ cambio: false });
      if (!r.ok) return error(502, 'No pude consultar GitHub.');
      const lista = await r.json();
      if (lista[0]) {
        const c = lista[0];
        return json({ cambio: true, commit: c.sha, autor: c.commit?.author?.name, email: c.commit?.author?.email, fecha: c.commit?.author?.date, etag: rama === BORRADOR() ? r.headers.get('etag') : null, rama });
      }
    }
    return json({ cambio: true, commit: null });
  },

  'GET /api/archivo': async (req) => {
    const q = new URL(req.url).searchParams;
    const ruta = q.get('ruta');
    if (!rutaValida(ruta)) return error(400, 'Ruta inválida.');
    let a;
    if (q.get('ref')) a = await archivo(ruta, q.get('ref'));
    else if (esCapitulo(ruta)) a = (await archivo(ruta, BORRADOR())) || (await archivo(ruta, RAMA()));
    else a = await archivo(ruta, RAMA());
    return a ? json(a) : error(404, 'No encontré el archivo.');
  },

  'PUT /api/archivo': async (req, u) => {
    const { ruta, texto, sha, mensaje } = await req.json().catch(() => ({}));
    if (!rutaEscribible(ruta) || typeof texto !== 'string') return error(400, 'Datos inválidos.');
    return escribir(ruta, texto, sha, (mensaje || `Corrección en ${ruta.split('/').pop()}`), u, esCapitulo(ruta) ? BORRADOR() : RAMA());
  },

  // Sube una foto a libros/<libro>/img/. Va directo a lo publicado (una foto no necesita aprobación:
  // recién se usa cuando el capítulo que la nombra se aprueba) y reemplaza a la anterior del mismo nombre.
  'POST /api/foto': async (req, u) => {
    const { libro, nombre, datos } = await req.json().catch(() => ({}));
    if (!/^[a-z0-9\-_]+$/i.test(libro || '') || !/^[a-z0-9\-_]{1,60}$/i.test(nombre || '') || typeof datos !== 'string') return error(400, 'Datos inválidos.');
    if (datos.length > 5.5 * 1024 * 1024) return error(413, 'La foto es demasiado pesada.');
    const bytes = Buffer.from(datos, 'base64');
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return error(400, 'La foto tiene que ser un JPG.');
    const ruta = `libros/${libro}/img/${nombre}.jpg`;
    const previo = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}?ref=${RAMA()}`);
    const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}`, { method: 'PUT', body: JSON.stringify({
      message: `Foto ${nombre}.jpg de ${libro}\n\nSubida por ${u.nombre} <${u.email}> desde el editor.`,
      content: bytes.toString('base64'), branch: RAMA(), author: { name: u.nombre, email: u.email },
      ...(previo.ok ? { sha: previo.datos.sha } : {}) }) });
    if (!r.ok) return error(502, 'GitHub no aceptó la foto.', { detalle: r.datos?.message });
    return json({ ruta: `img/${nombre}.jpg` });
  },

  // ---- revisión y aprobación
  'GET /api/pendientes': async (req) => {
    const id = new URL(req.url).searchParams.get('libro') || '';
    if (!/^[a-z0-9\-_]+$/i.test(id)) return error(400, 'Libro inválido.');
    await asegurarBorrador();
    const base = `libros/${id}/capitulos`;
    const [pub, bor] = await Promise.all([arbol(base), arbol(base, BORRADOR())]);
    const pm = new Map(pub.map((e) => [e.path, e]));
    const out = [];
    for (const b of bor.filter((x) => x.type === 'blob' && x.name.endsWith('.md'))) {
      const p = pm.get(b.path);
      if (p && normalizar(p.object?.text) === normalizar(b.object?.text)) continue;
      const vers = await historiaBorrador(b.path, p?.object?.text || '', 15);
      const autores = [...new Set(vers.map((v) => v.autor).filter(Boolean))];
      out.push({ ruta: b.path, titulo: tituloDe(b.object?.text, b.name), nuevo: !p, autores, fecha: vers[0]?.fecha || null, guardados: vers.length });
    }
    return json(out.sort((a, b) => a.ruta.localeCompare(b.ruta)));
  },

  'GET /api/revision': async (req) => {
    const ruta = new URL(req.url).searchParams.get('ruta');
    if (!esCapitulo(ruta)) return error(400, 'Ruta inválida.');
    await asegurarBorrador();
    const [p, b] = await Promise.all([archivo(ruta, RAMA()), archivo(ruta, BORRADOR())]);
    const publicado = p || { texto: '', sha: null };
    const borrador = b || publicado;
    const versiones = b ? await historiaBorrador(ruta, publicado.texto) : [];
    return json({ ruta, publicado, borrador, versiones });
  },

  'POST /api/aprobar': async (req, u) => {
    if (!publicador(u.email)) return error(403, 'Solo quien publica puede aprobar cambios.');
    const { ruta, texto, sha, mensaje } = await req.json().catch(() => ({}));
    if (!esCapitulo(ruta) || typeof texto !== 'string') return error(400, 'Datos inválidos.');
    return escribir(ruta, texto, sha, `Aprobado: ${mensaje || ruta.split('/').pop()}`, u, RAMA(), 'Aprobado por');
  },

  'POST /api/rechazar': async (req, u) => {
    if (!publicador(u.email)) return error(403, 'Solo quien publica puede rechazar cambios.');
    const { ruta, texto, sha, mensaje } = await req.json().catch(() => ({}));
    if (!esCapitulo(ruta) || typeof texto !== 'string') return error(400, 'Datos inválidos.');
    // Un capítulo nuevo rechazado entero se borra del borrador (no queda un archivo vacío).
    if (!texto.trim() && !(await archivo(ruta, RAMA()))) {
      const bor = await archivo(ruta, BORRADOR());
      if (!bor) return json({ ok: true, borrado: true });
      const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}`, { method: 'DELETE', body: JSON.stringify({
        message: `Rechazado (capítulo nuevo): ${ruta.split('/').pop()}\n\nRechazado por ${u.nombre} <${u.email}> desde el editor.`,
        sha: bor.sha, branch: BORRADOR(), author: { name: u.nombre, email: u.email } }) });
      return r.ok ? json({ ok: true, borrado: true }) : error(502, 'GitHub no aceptó el cambio.', { detalle: r.datos?.message });
    }
    return escribir(ruta, texto, sha, `Rechazado: ${mensaje || ruta.split('/').pop()}`, u, BORRADOR(), 'Rechazado por');
  },

  // Agrega una palabra al diccionario compartido de la colección (sin pisar a otros).
  'POST /api/diccionario': async (req, u) => {
    const { ruta, palabra } = await req.json().catch(() => ({}));
    const w = String(palabra || '').trim();
    if (!rutaEscribible(ruta) || !ruta.endsWith('.txt')) return error(400, 'Diccionario inválido.');
    if (!/^[\p{L}][\p{L}'’\-]{0,60}$/u.test(w)) return error(400, 'Solo se pueden agregar palabras (letras, guion o apóstrofo).');
    for (let intento = 0; intento < 4; intento++) {
      const a = await archivo(ruta);
      const lineas = (a?.texto || '# Diccionario de la colección: una palabra por línea.\n').split('\n');
      const cabecera = lineas.filter((l) => l.startsWith('#'));
      const palabras = new Set(lineas.filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim()));
      if (palabras.has(w)) return json({ ok: true, yaEstaba: true });
      palabras.add(w);
      const orden = [...palabras].sort((x, y) => x.localeCompare(y, 'es', { sensitivity: 'base' }) || x.localeCompare(y));
      const texto = [...cabecera, ...orden].join('\n') + '\n';
      const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}`, { method: 'PUT', body: JSON.stringify({
        message: `Diccionario: agrega «${w}»\n\nAgregada por ${u.nombre} <${u.email}> desde el editor.`,
        content: Buffer.from(texto, 'utf8').toString('base64'), branch: RAMA(),
        author: { name: u.nombre, email: u.email }, ...(a?.sha ? { sha: a.sha } : {}),
      }) });
      if (r.ok) return json({ ok: true });
      if (r.status !== 409 && r.status !== 422) return error(502, 'GitHub no aceptó el cambio.', { detalle: r.datos?.message });
    }
    return error(409, 'Varias personas están editando el diccionario a la vez. Probá de nuevo.');
  },

  // Quita una palabra del diccionario compartido (por ejemplo, una que se agregó mal escrita).
  'POST /api/diccionario-quitar': async (req, u) => {
    const { ruta, palabra } = await req.json().catch(() => ({}));
    const w = String(palabra || '').trim();
    if (!rutaEscribible(ruta) || !ruta.endsWith('.txt') || !w) return error(400, 'Datos inválidos.');
    for (let intento = 0; intento < 4; intento++) {
      const a = await archivo(ruta);
      if (!a) return error(404, 'No encontré el diccionario.');
      const lineas = a.texto.split('\n');
      if (!lineas.some((l) => l.trim() === w)) return json({ ok: true, yaNoEstaba: true });
      const texto = lineas.filter((l) => l.trim() !== w).join('\n').replace(/\n*$/, '\n');
      const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ruta)}`, { method: 'PUT', body: JSON.stringify({
        message: `Diccionario: quita «${w}»\n\nQuitada por ${u.nombre} <${u.email}> desde el editor.`,
        content: Buffer.from(texto, 'utf8').toString('base64'), branch: RAMA(),
        author: { name: u.nombre, email: u.email }, sha: a.sha,
      }) });
      if (r.ok) return json({ ok: true });
      if (r.status !== 409 && r.status !== 422) return error(502, 'GitHub no aceptó el cambio.', { detalle: r.datos?.message });
    }
    return error(409, 'Varias personas están editando el diccionario a la vez. Probá de nuevo.');
  },

  // ---- Gramática y estilo: se consulta a LanguageTool (servicio externo) párrafo por párrafo.
  // LANGUAGETOOL_URL permite usar otro servidor (propio o de pago); LANGUAGETOOL_USUARIO y
  // LANGUAGETOOL_CLAVE, una cuenta Premium (más consultas por minuto y textos más largos).
  'POST /api/gramatica': async (req) => {
    const { texto, apagadas = [], estilo = false, confusas = true } = await req.json().catch(() => ({}));
    if (typeof texto !== 'string' || !texto.trim()) return json({ errores: [] });
    if (texto.length > 20000) return error(413, 'Demasiado texto de una vez.');
    const reglas = ['MORFOLOGIK_RULE_ES', 'HUNSPELL_RULE', 'WHITESPACE_RULE', 'UPPERCASE_SENTENCE_START',
      ...(Array.isArray(apagadas) ? apagadas : []).filter((x) => /^[A-Z0-9_]{2,80}$/.test(x)).slice(0, 100)];
    const categorias = ['TYPOS', ...(estilo ? [] : ['STYLE', 'REDUNDANCY', 'REPETITIONS_STYLE']), ...(confusas ? [] : ['CONFUSED_WORDS'])];
    const form = new URLSearchParams({ text: texto, language: env('LANGUAGETOOL_IDIOMA', 'es'),
      disabledRules: reglas.join(','), disabledCategories: categorias.join(','), level: estilo ? 'picky' : 'default' });
    if (env('LANGUAGETOOL_USUARIO') && env('LANGUAGETOOL_CLAVE')) { form.set('username', env('LANGUAGETOOL_USUARIO')); form.set('apiKey', env('LANGUAGETOOL_CLAVE')); }
    let r;
    try {
      r = await fetch(env('LANGUAGETOOL_URL', 'https://api.languagetool.org/v2/check'), {
        method: 'POST', body: form, signal: AbortSignal.timeout(20000),
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'user-agent': 'editor-libros' } });
    } catch { return error(504, 'El servicio de gramática no respondió a tiempo.'); }
    if (r.status === 429) return error(429, 'El servicio de gramática pidió esperar un momento.', { esperar: 30 });
    if (!r.ok) return error(502, 'El servicio de gramática no está disponible.', { detalle: (await r.text()).slice(0, 200) });
    const d = await r.json();
    return json({ errores: (d.matches || []).map((m) => ({
      ini: m.offset, largo: m.length, mensaje: m.message, corto: m.shortMessage || '',
      sugerencias: (m.replacements || []).slice(0, 5).map((x) => x.value),
      regla: m.rule?.id, descripcion: m.rule?.description, categoria: m.rule?.category?.id, clase: m.rule?.issueType,
    })) });
  },

  // ---- Voces naturales para el modo escucha (Google Cloud Text-to-Speech). Necesita la
  // variable GOOGLE_TTS_CLAVE (una clave de API limitada a «Cloud Text-to-Speech API»).
  // Sin ella responde 503 y la página usa las voces del navegador.
  'GET /api/voces': async () => {
    const clave = env('GOOGLE_TTS_CLAVE');
    if (!clave) return error(503, 'Las voces de Google no están configuradas.');
    const r = await fetch(`https://texttospeech.googleapis.com/v1/voices?key=${encodeURIComponent(clave)}`);
    if (!r.ok) return error(502, 'Google no devolvió la lista de voces (' + r.status + ').');
    const d = await r.json();
    const util = (d.voices || []).filter((v) => /^(es|en)-/.test(v.languageCodes?.[0] || '') && /Chirp3-HD|Chirp-HD|Neural2|Studio|Wavenet/.test(v.name));
    return json({ voces: util.map((v) => ({ nombre: v.name, idioma: v.languageCodes[0], genero: v.ssmlGender })) });
  },
  'POST /api/voz': async (req) => {
    const clave = env('GOOGLE_TTS_CLAVE');
    if (!clave) return error(503, 'Las voces de Google no están configuradas.');
    const { texto, voz } = await req.json().catch(() => ({}));
    if (typeof texto !== 'string' || !texto.trim()) return error(400, 'Falta el texto.');
    if (new TextEncoder().encode(texto).length > 4800) return error(413, 'Texto demasiado largo.');
    if (typeof voz !== 'string' || !/^[a-z]{2}-[A-Z]{2}-[\w-]+$/.test(voz)) return error(400, 'Voz inválida.');
    const r = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(clave)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { text: texto }, voice: { languageCode: voz.slice(0, 5), name: voz }, audioConfig: { audioEncoding: 'MP3' } }),
    });
    if (!r.ok) {
      const det = await r.json().catch(() => ({}));
      return error(502, 'Google no pudo generar la voz: ' + (det.error?.message || r.status));
    }
    const { audioContent } = await r.json();
    return new Response(Buffer.from(audioContent, 'base64'), {
      headers: { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=31536000, immutable' },
    });
  },

  // ---- Comentarios: un archivo por capítulo (libros/<libro>/comentarios/<capítulo>.json), en la
  // versión publicada, para que no pasen por la aprobación. Se guardan siempre releyendo el archivo,
  // así dos personas pueden comentar a la vez sin pisarse.
  // ---- Original (inglés) emparejado párrafo por párrafo: libros/<libro>/original/<capítulo>.json
  'GET /api/original': async (req) => {
    const ruta = new URL(req.url).searchParams.get('ruta');
    if (!esCapitulo(ruta)) return error(400, 'Capítulo inválido.');
    const a = await archivo(ruta.replace(/\/capitulos\/([^/]+)\.md$/, '/original/$1.json'));
    if (!a) return json({ titulo: '', pares: [], sinOriginal: [], sha: null });
    try { const d = JSON.parse(a.texto); return json({ titulo: d.titulo || '', pares: Array.isArray(d.pares) ? d.pares : [], sinOriginal: Array.isArray(d.sinOriginal) ? d.sinOriginal : [], sha: a.sha }); }
    catch { return json({ titulo: '', pares: [], sinOriginal: [], sha: a.sha }); }
  },

  // Guarda el emparejamiento corregido a mano (qué párrafo en castellano va con cuál del inglés).
  // Va directo a lo publicado, como los comentarios: no es texto del libro.
  'POST /api/original': async (req, u) => {
    const { ruta, sha, titulo, pares, sinOriginal, resumen } = await req.json().catch(() => ({}));
    if (!esCapitulo(ruta) || !Array.isArray(pares) || pares.some((p) => typeof p?.en !== 'string' || typeof p?.es !== 'string')) return error(400, 'Datos inválidos.');
    const ro = ruta.replace(/\/capitulos\/([^/]+)\.md$/, '/original/$1.json');
    const a = await archivo(ro);
    if ((a?.sha || null) !== (sha || null)) return error(409, 'Otra persona cambió el emparejamiento recién.');
    let previo = {}; try { previo = a ? JSON.parse(a.texto) : {}; } catch { /* se rehace */ }
    const datos = { ...previo, titulo: String(titulo ?? previo.titulo ?? ''), pares: pares.map((p) => ({ es: p.es, en: p.en })),
      sinOriginal: (Array.isArray(sinOriginal) ? sinOriginal : []).map(String).slice(0, 500) };
    if (!datos.sinOriginal.length) delete datos.sinOriginal;
    const r = await ghJson(`/repos/${REPO()}/contents/${codificar(ro)}`, { method: 'PUT', body: JSON.stringify({
      message: `Emparejamiento con el original: ${ruta.split('/').pop()}${resumen ? ` (${String(resumen).slice(0, 80)})` : ''}\n\nDesde el editor (${u.nombre} <${u.email}>).`,
      content: Buffer.from(JSON.stringify(datos, null, 1) + '\n', 'utf8').toString('base64'), branch: RAMA(),
      author: { name: u.nombre, email: u.email }, ...(a?.sha ? { sha: a.sha } : {}),
    }) });
    if (r.ok) return json({ sha: r.datos.content.sha });
    if (r.status === 409 || r.status === 422) return error(409, 'Otra persona cambió el emparejamiento recién.');
    return error(502, 'GitHub no aceptó el cambio.', { detalle: r.datos?.message });
  },

  'GET /api/comentarios': async (req) => {
    const ruta = new URL(req.url).searchParams.get('ruta');
    if (!esCapitulo(ruta)) return error(400, 'Capítulo inválido.');
    const a = await archivo(rutaComentarios(ruta));
    return json({ comentarios: leerComentarios(a) });
  },

  'POST /api/comentarios': async (req, u) => {
    const { ruta, accion, id, texto, cita, antes, despues, pos } = await req.json().catch(() => ({}));
    if (!esCapitulo(ruta)) return error(400, 'Capítulo inválido.');
    const limpio = (x, n) => String(x ?? '').replace(/\r/g, '').slice(0, n);
    const t = limpio(texto, 4000).trim();
    if (['nuevo', 'responder', 'editar'].includes(accion) && !t) return error(400, 'El comentario está vacío.');
    const rc = rutaComentarios(ruta);
    const ahora = new Date().toISOString();
    const nuevoId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    for (let intento = 0; intento < 4; intento++) {
      const a = await archivo(rc);
      const lista = leerComentarios(a);
      const c = id ? lista.find((x) => x.id === id) : null;
      const propio = (x) => x && (x.email || '').toLowerCase() === u.email.toLowerCase();
      let resumen;
      if (accion === 'nuevo') {
        lista.push({ id: nuevoId(), autor: u.nombre, email: u.email, fecha: ahora, texto: t,
          cita: limpio(cita, 1000), antes: limpio(antes, 80), despues: limpio(despues, 80), pos: Number.isInteger(pos) ? pos : null,
          resuelto: false, respuestas: [] });
        resumen = `nuevo comentario de ${u.nombre}`;
      } else if (!c) {
        return error(404, 'Ese comentario ya no existe (quizás lo borró otra persona).', { comentarios: lista });
      } else if (accion === 'responder') {
        c.respuestas = [...(c.respuestas || []), { id: nuevoId(), autor: u.nombre, email: u.email, fecha: ahora, texto: t }];
        resumen = `respuesta de ${u.nombre}`;
      } else if (accion === 'resolver' || accion === 'reabrir') {
        c.resuelto = accion === 'resolver';
        c.resueltoPor = c.resuelto ? u.nombre : undefined; c.resueltoFecha = c.resuelto ? ahora : undefined;
        resumen = `${c.resuelto ? 'resuelto' : 'reabierto'} por ${u.nombre}`;
      } else if (accion === 'editar') {
        if (!propio(c)) return error(403, 'Solo quien escribió el comentario puede editarlo.');
        c.texto = t; c.editado = ahora; resumen = `editado por ${u.nombre}`;
      } else if (accion === 'borrar') {
        if (!propio(c) && !publicador(u.email)) return error(403, 'Solo quien escribió el comentario (o quien publica) puede borrarlo.');
        lista.splice(lista.indexOf(c), 1); resumen = `borrado por ${u.nombre}`;
      } else if (accion === 'reubicar') {
        // el texto comentado se movió: se guarda la nueva posición aproximada (no cambia nada más)
        c.pos = Number.isInteger(pos) ? pos : c.pos; c.antes = limpio(antes, 80) || c.antes; c.despues = limpio(despues, 80) || c.despues;
        resumen = 'reubicado';
      } else return error(400, 'Acción desconocida.');
      const contenido = JSON.stringify({ comentarios: lista }, null, 1) + '\n';
      const r = await ghJson(`/repos/${REPO()}/contents/${codificar(rc)}`, { method: 'PUT', body: JSON.stringify({
        message: `Comentarios de ${ruta.split('/').pop()}: ${resumen}\n\nDesde el editor (${u.nombre} <${u.email}>).`,
        content: Buffer.from(contenido, 'utf8').toString('base64'), branch: RAMA(),
        author: { name: u.nombre, email: u.email }, ...(a?.sha ? { sha: a.sha } : {}),
      }) });
      if (r.ok) return json({ comentarios: lista });
      if (r.status !== 409 && r.status !== 422) return error(502, 'GitHub no aceptó el comentario.', { detalle: r.datos?.message });
    }
    return error(409, 'Muchas personas comentando a la vez. Probá de nuevo en un momento.');
  },

  'GET /api/historial': async (req) => {
    const ruta = new URL(req.url).searchParams.get('ruta');
    if (!rutaValida(ruta)) return error(400, 'Ruta inválida.');
    // Para un capítulo se juntan los guardados del borrador y las aprobaciones (lo publicado).
    const ramas = esCapitulo(ruta) ? [[BORRADOR(), 'borrador'], [RAMA(), 'publicada']] : [[RAMA(), 'publicada']];
    const rs = await Promise.all(ramas.map(([rama]) => ghJson(`/repos/${REPO()}/commits?path=${encodeURIComponent(ruta)}&sha=${rama}&per_page=40`)));
    if (!rs[0].ok) return error(502, 'No pude leer el historial.');
    const vistos = new Map();
    rs.forEach((r, k) => (r.ok ? r.datos : []).forEach((c) => {
      const x = vistos.get(c.sha);
      if (x) { if (ramas[k][1] === 'borrador') x.rama = 'borrador'; return; }
      vistos.set(c.sha, { sha: c.sha, autor: c.commit.author.name, fecha: c.commit.author.date, mensaje: c.commit.message.split('\n')[0], rama: ramas[k][1] });
    }));
    // en lo publicado solo interesan las aprobaciones (lo demás ya está en el borrador)
    const lista = [...vistos.values()].filter((c) => c.rama === 'borrador' || /^Aprobado:/.test(c.mensaje));
    lista.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    return json(lista.slice(0, 60));
  },

  'GET /api/raw': async (req) => {
    const ruta = new URL(req.url).searchParams.get('ruta');
    if (!rutaValida(ruta)) return error(400, 'Ruta inválida.');
    const r = await gh(`/repos/${REPO()}/contents/${codificar(ruta)}?ref=${RAMA()}`, { headers: { accept: 'application/vnd.github.raw' } });
    if (!r.ok) return error(404, 'No encontré el archivo.');
    const ext = ruta.split('.').pop().toLowerCase();
    return new Response(await r.arrayBuffer(), {
      headers: { 'content-type': TIPOS[ext] || 'application/octet-stream', 'cache-control': 'private, max-age=3600' },
    });
  },

  'POST /api/exportar': async (req) => {
    const { libro, version } = await req.json().catch(() => ({}));
    if (libro && !/^[a-z0-9\-_]+$/i.test(libro)) return error(400, 'Libro inválido.');
    const rama = version === 'borrador' ? BORRADOR() : RAMA();
    const r = await ghJson(`/repos/${REPO()}/actions/workflows/exportar.yml/dispatches`, {
      method: 'POST', body: JSON.stringify({ ref: RAMA(), inputs: { libro: libro || '', rama } }),
    });
    return r.ok ? json({ ok: true }) : error(502, 'No pude iniciar la exportación.', { detalle: r.datos?.message });
  },

  'GET /api/exportaciones': async () => {
    const r = await ghJson(`/repos/${REPO()}/actions/workflows/exportar.yml/runs?per_page=8`);
    if (!r.ok) return error(502, 'No pude leer las exportaciones.');
    return json(r.datos.workflow_runs.map((x) => ({
      id: x.id, titulo: (x.display_title || '').split('\n')[0], estado: x.status, resultado: x.conclusion, fecha: x.created_at, enlace: x.html_url,
    })));
  },

  'GET /api/descargar': async (req) => {
    const id = new URL(req.url).searchParams.get('id');
    if (!/^\d+$/.test(id || '')) return error(400, 'Exportación inválida.');
    const a = await ghJson(`/repos/${REPO()}/actions/runs/${id}/artifacts`);
    const art = a.datos?.artifacts?.find((x) => !x.expired);
    if (!art) return error(404, 'Esta exportación ya no tiene archivos para descargar.');
    const r = await gh(`/repos/${REPO()}/actions/artifacts/${art.id}/zip`, { redirect: 'manual' });
    const url = r.headers.get('location');
    return url ? json({ url, nombre: `${art.name}.zip` }) : error(502, 'No pude obtener el enlace de descarga.');
  },
};

export default async (req) => {
  const ruta = new URL(req.url).pathname.replace(/\/$/, '');
  const clave = `${req.method} ${ruta}`;
  const fn = rutas[clave];
  if (!fn) return error(404, 'Ruta desconocida.');
  const publica = ['GET /api/config', 'POST /api/sesion', 'POST /api/salir'].includes(clave);
  // Las escrituras exigen un encabezado propio: un sitio ajeno no puede enviarlo.
  if (req.method !== 'GET' && req.headers.get('x-editor') !== '1') return error(403, 'Solicitud no permitida.');
  let usuario = null;
  if (!publica) {
    usuario = leerSesion(req);
    if (!usuario) return error(401, 'Tu sesión venció. Volvé a entrar.');
    if (!env('GITHUB_TOKEN')) return error(500, 'Falta configurar GITHUB_TOKEN en Netlify.');
  }
  try {
    return await fn(req, usuario);
  } catch (e) {
    console.error(e);
    return error(500, 'Error inesperado del servidor.', { detalle: String(e.message || e).slice(0, 300) });
  }
};

export const config = { path: '/api/*' };
