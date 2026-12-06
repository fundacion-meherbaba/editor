// Revisión y aprobación de cambios.
// Compara la versión publicada (aprobada) con el borrador (lo que guardan los
// colaboradores), párrafo por párrafo; muestra quién hizo cada cambio y permite
// a quien publica aprobarlos o rechazarlos todos juntos o de a uno.
'use strict';

(function () {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fecha = (f) => (f ? new Date(f).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '');

  // ---------------------------------------------------------- comparación
  const bloques = (t) => String(t || '').replace(/\r/g, '').split(/\n[ \t]*\n+/).map((b) => b.replace(/^\n+|\s+$/g, '')).filter((b) => b.trim());
  const unir = (bs) => (bs.length ? bs.join('\n\n') + '\n' : '');

  // Diferencias entre dos listas (subsecuencia común más larga)
  function lcs(a, b) {
    let ini = 0;
    while (ini < a.length && ini < b.length && a[ini] === b[ini]) ini++;
    let fa = a.length, fb = b.length;
    while (fa > ini && fb > ini && a[fa - 1] === b[fb - 1]) { fa--; fb--; }
    const A = a.slice(ini, fa), B = b.slice(ini, fb), n = A.length, m = B.length;
    const ops = [];
    for (let i = 0; i < ini; i++) ops.push(['=', i, i]);
    if (n * m > 4e6) {                       // demasiado grande: un solo bloque de cambio
      for (let i = 0; i < n; i++) ops.push(['-', ini + i, null]);
      for (let j = 0; j < m; j++) ops.push(['+', null, ini + j]);
    } else {
      const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      let i = 0, j = 0;
      while (i < n || j < m) {
        if (i < n && j < m && A[i] === B[j]) { ops.push(['=', ini + i, ini + j]); i++; j++; }
        else if (i < n && (j === m || L[i + 1][j] >= L[i][j + 1])) { ops.push(['-', ini + i, null]); i++; }
        else { ops.push(['+', null, ini + j]); j++; }
      }
    }
    for (let k = 0; k < a.length - fa; k++) ops.push(['=', fa + k, fb + k]);
    return ops;
  }

  // Agrupa en «cambios»: tramos seguidos de párrafos quitados/agregados/modificados
  function cambios(pub, bor) {
    const A = bloques(pub), B = bloques(bor);
    const ops = lcs(A, B);
    const out = [];
    let ai = 0, bi = 0, actual = null;
    for (const [t] of ops) {
      if (t === '=') { if (actual) { out.push(actual); actual = null; } ai++; bi++; continue; }
      if (!actual) actual = { a0: ai, a1: ai, b0: bi, b1: bi };
      if (t === '-') { ai++; actual.a1 = ai; } else { bi++; actual.b1 = bi; }
    }
    if (actual) out.push(actual);
    return { A, B, cambios: out.map((c) => ({ ...c, quitados: A.slice(c.a0, c.a1), agregados: B.slice(c.b0, c.b1) })) };
  }

  // Diferencia palabra por palabra dentro de un cambio (para mostrar)
  function difPalabras(viejo, nuevo) {
    const tok = (t) => t.match(/\s+|[^\s]+/g) || [];
    const a = tok(viejo), b = tok(nuevo);
    if (a.length * b.length > 2.5e6) return `<del>${esc(viejo)}</del><ins>${esc(nuevo)}</ins>`;
    const ops = lcs(a, b);
    let h = '', modo = null, buf = '';
    const volcar = () => { if (buf) h += modo === '=' ? esc(buf) : modo === '-' ? `<del>${esc(buf)}</del>` : `<ins>${esc(buf)}</ins>`; buf = ''; };
    for (const [t, i, j] of ops) {
      if (t !== modo) { volcar(); modo = t; }
      buf += t === '+' ? b[j] : a[i];
    }
    volcar();
    return h;
  }

  // Quién hizo cada cambio, mirando las versiones guardadas en el borrador
  function autoria(c, versiones) {
    if (!versiones.length) return [];
    const conjuntos = versiones.map((v) => new Set(bloques(v.texto)));
    const quienes = new Map();
    const anotar = (v) => { if (v) quienes.set(v.autor + '|' + v.sha, v); };
    for (const b of c.agregados) {
      let j = -1;
      while (j + 1 < conjuntos.length && conjuntos[j + 1].has(b)) j++;
      anotar(versiones[Math.max(0, j)]);
    }
    for (const d of c.quitados) {
      const j = conjuntos.findIndex((s) => s.has(d));
      anotar(versiones[j > 0 ? j - 1 : (j === 0 ? 0 : versiones.length - 1)]);
    }
    // una persona puede figurar en varios guardados: se muestra una vez, con la fecha más reciente
    const porAutor = new Map();
    for (const v of quienes.values()) { const x = porAutor.get(v.autor); if (!x || x.fecha < v.fecha) porAutor.set(v.autor, v); }
    return [...porAutor.values()].sort((x, y) => (x.fecha < y.fecha ? 1 : -1));
  }

  // ---------------------------------------------------------- interfaz
  let O; // opciones del editor: api, aviso, usuario, libro(), alCambiarCapitulo
  let dlg, cuerpo;

  function iniciar(o) {
    O = o; dlg = o.dialogo; cuerpo = o.cuerpo; iniciarPanel();
  }

  async function abrir() {
    if (!dlg.open) dlg.showModal();
    await lista();
  }

  async function lista() {
    const libro = O.libro();
    cuerpo.innerHTML = '<p class="ayuda">Buscando cambios…</p>';
    let pend;
    try { pend = await O.api(`/api/pendientes?libro=${encodeURIComponent(libro.id)}`); }
    catch (e) { cuerpo.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    O.alActualizarPendientes && O.alActualizarPendientes(pend);
    const pub = O.usuario().publicador;
    cuerpo.innerHTML = '';
    const intro = document.createElement('p'); intro.className = 'ayuda';
    intro.textContent = pend.length
      ? (pub ? 'Estos capítulos tienen cambios guardados que todavía no están en la versión publicada. Revisá cada uno y aprobá o rechazá sus cambios.'
             : 'Estos capítulos tienen cambios guardados que esperan la aprobación de quien publica.')
      : 'No hay cambios pendientes: la versión publicada está al día con todo lo guardado.';
    cuerpo.appendChild(intro);
    if (!pend.length) return;
    if (pub) {
      const b = document.createElement('button'); b.className = 'primario'; b.textContent = `Aprobar todo (${pend.length} capítulo${pend.length > 1 ? 's' : ''})`;
      b.onclick = () => aprobarTodo(pend, b);
      cuerpo.appendChild(b);
    }
    const ol = document.createElement('ol'); ol.className = 'lista';
    for (const p of pend) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="quien">${esc(p.titulo)}</span>${p.nuevo ? '<span class="chip va">capítulo nuevo</span>' : ''}
        <span class="cuando">${esc(fecha(p.fecha))}</span>
        <span class="que">${p.autores.map((a) => `<span class="chip autor">${esc(a)}</span>`).join(' ')} <span class="cuando">${p.guardados} guardado${p.guardados === 1 ? '' : 's'}</span></span>`;
      const der = document.createElement('div'); der.className = 'der';
      const b = document.createElement('button'); b.textContent = pub ? 'Revisar junto al texto' : 'Ver cambios'; b.onclick = () => { dlg.close(); revisarEnTexto(p.ruta, p.titulo); };
      der.appendChild(b); li.appendChild(der); ol.appendChild(li);
    }
    cuerpo.appendChild(ol);
  }

  async function aprobarTodo(pend, boton) {
    if (!confirm(`¿Aprobar todos los cambios de ${pend.length} capítulo(s)? Pasan a la versión publicada.`)) return;
    boton.disabled = true;
    let hechos = 0;
    for (const p of pend) {
      boton.textContent = `Aprobando ${++hechos} de ${pend.length}…`;
      try {
        const r = await O.api(`/api/revision?ruta=${encodeURIComponent(p.ruta)}`);
        await O.api('/api/aprobar', { metodo: 'POST', cuerpo: { ruta: p.ruta, texto: r.borrador.texto, sha: r.publicado.sha, mensaje: `${p.titulo} (todos los cambios)` } });
      } catch (e) { O.aviso(`${p.titulo}: ${e.message}`, 6000); }
    }
    O.aviso('Cambios aprobados');
    lista();
  }

  async function capitulo(ruta, titulo) {
    cuerpo.innerHTML = '<p class="ayuda">Cargando cambios…</p>';
    let r;
    try { r = await O.api(`/api/revision?ruta=${encodeURIComponent(ruta)}`); }
    catch (e) { cuerpo.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    const pub = O.usuario().publicador;
    const { A, B, cambios: cs } = cambios(r.publicado.texto, r.borrador.texto);
    cuerpo.innerHTML = '';
    const volver = document.createElement('button'); volver.className = 'link'; volver.textContent = '← Todos los capítulos'; volver.onclick = lista;
    cuerpo.appendChild(volver);
    const h = document.createElement('h3'); h.className = 'rev-titulo'; h.textContent = titulo; cuerpo.appendChild(h);
    if (!cs.length) {
      const p = document.createElement('p'); p.className = 'orto-ok'; p.textContent = 'Este capítulo no tiene cambios pendientes.'; cuerpo.appendChild(p); return;
    }
    const resumen = document.createElement('div'); resumen.className = 'rev-resumen';
    resumen.innerHTML = `<span>${cs.length} cambio${cs.length > 1 ? 's' : ''} sin aprobar</span>`;
    if (pub) {
      const ap = document.createElement('button'); ap.className = 'primario'; ap.textContent = 'Aprobar todos';
      ap.onclick = () => accion('aprobar', ruta, titulo, r, r.borrador.texto, 'todos los cambios');
      const re = document.createElement('button'); re.className = 'peligro'; re.textContent = 'Rechazar todos';
      re.onclick = () => { if (confirm('¿Rechazar todos los cambios de este capítulo? El borrador vuelve a la versión publicada (los cambios quedan en el historial).')) accion('rechazar', ruta, titulo, r, r.publicado.texto, 'todos los cambios'); };
      resumen.append(ap, re);
    }
    cuerpo.appendChild(resumen);
    const leyenda = document.createElement('p'); leyenda.className = 'ayuda';
    leyenda.innerHTML = '<del>tachado</del> = se quita · <ins>subrayado</ins> = se agrega';
    cuerpo.appendChild(leyenda);

    cs.forEach((c, k) => {
      const card = document.createElement('article'); card.className = 'rev-cambio';
      const quienes = autoria(c, r.versiones);
      const tipo = !c.quitados.length ? 'Agregado' : !c.agregados.length ? 'Quitado' : 'Modificado';
      card.innerHTML = `<header><span class="chip">${tipo}</span>${quienes.map((v) => `<span class="chip autor">${esc(v.autor)}</span><span class="cuando">${esc(fecha(v.fecha))}</span>`).join(' ')}
        ${quienes[0]?.mensaje && !/^Corrección en /.test(quienes[0].mensaje) ? `<span class="rev-nota">«${esc(quienes[0].mensaje.replace(/^[^:]*·[^:]*:\s*/, ''))}»</span>` : ''}</header>`;
      const dif = document.createElement('div'); dif.className = 'rev-dif';
      if (c.quitados.length && c.agregados.length) dif.innerHTML = difPalabras(c.quitados.join('\n\n'), c.agregados.join('\n\n'));
      else if (c.quitados.length) dif.innerHTML = `<del>${esc(c.quitados.join('\n\n'))}</del>`;
      else dif.innerHTML = `<ins>${esc(c.agregados.join('\n\n'))}</ins>`;
      card.appendChild(dif);
      if (pub) {
        const pie = document.createElement('footer');
        const ap = document.createElement('button'); ap.className = 'primario'; ap.textContent = 'Aprobar';
        ap.onclick = () => {
          // lo publicado + solo este cambio
          const nuevo = [...A.slice(0, c.a0), ...c.agregados, ...A.slice(c.a1)];
          accion('aprobar', ruta, titulo, r, unir(nuevo), `cambio ${k + 1} de ${cs.length}`);
        };
        const re = document.createElement('button'); re.textContent = 'Rechazar';
        re.onclick = () => {
          // el borrador sin este cambio
          const nuevo = [...B.slice(0, c.b0), ...c.quitados, ...B.slice(c.b1)];
          accion('rechazar', ruta, titulo, r, unir(nuevo), `cambio ${k + 1} de ${cs.length}`);
        };
        pie.append(ap, re); card.appendChild(pie);
      }
      cuerpo.appendChild(card);
    });
    if (!pub) {
      const n = document.createElement('p'); n.className = 'ayuda'; n.textContent = 'Solo quien publica puede aprobar o rechazar cambios.'; cuerpo.appendChild(n);
    }
  }


  // ---------------------------------------------------------- revisión junto al texto
  // La revisión se hace en el mismo panel del texto: arriba, la lista de cambios con lo tachado y lo
  // nuevo; abajo, el texto editable; a la derecha, el original en inglés o la página. Tocar un cambio
  // lleva el texto hasta ese lugar. Se puede retocar el texto antes de aprobar: lo que se aprueba es
  // cómo está el texto en ese momento. «Rechazar» vuelve ese lugar a lo publicado (se puede deshacer).
  // El mismo panel sirve para comparar dos versiones del historial.
  const P = { modo: null, r: null, ruta: null, titulo: '', viejo: '', nuevo: null, etiquetas: null, ultimo: null, t: 0 };

  // posiciones en el texto de cada bloque, en el mismo orden que bloques()
  function posiciones(t) {
    const out = []; const re = /\n[ \t]*\n+/g; let desde = 0, m;
    const agregar = (s, e) => {
      let a = s, z = e;
      while (a < z && t[a] === '\n') a++;
      while (z > a && /\s/.test(t[z - 1])) z--;
      if (t.slice(a, z).trim()) out.push({ ini: a, fin: z });
    };
    while ((m = re.exec(t))) { agregar(desde, m.index); desde = m.index + m[0].length; }
    agregar(desde, t.length);
    return out;
  }
  const $p = (id) => document.getElementById(id);
  const textoNuevo = () => (P.nuevo == null ? O.texto() : P.nuevo);

  function cerrarPanel() { P.modo = null; clearInterval(P.t); $p('rev-panel').hidden = true; }

  async function revisarEnTexto(ruta, titulo) {
    if (O.capActual() !== ruta) await O.abrirCapitulo(ruta);
    if (O.capActual() !== ruta) return;
    Object.assign(P, { modo: 'revisar', ruta, titulo: titulo || O.tituloCap(), r: null, viejo: '', nuevo: null, etiquetas: ['lo publicado', 'el texto'] });
    mostrarPanel('<p class="ayuda">Cargando cambios…</p>');
    try { P.r = await O.api(`/api/revision?ruta=${encodeURIComponent(ruta)}`); }
    catch (e) { $p('rev-lista').innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    P.viejo = P.r.publicado.texto;
    dibujar(true);
  }

  // viejo/nuevo: { texto, etiqueta }; nuevo null = el texto que está en el editor (editable)
  function comparar(viejo, nuevo) {
    Object.assign(P, { modo: 'comparar', ruta: O.capActual(), titulo: O.tituloCap(), r: null, viejo: viejo.texto,
      nuevo: nuevo ? nuevo.texto : null, etiquetas: [viejo.etiqueta, nuevo ? nuevo.etiqueta : 'el texto actual'] });
    mostrarPanel(''); dibujar(true);
  }

  function mostrarPanel(html) {
    const p = $p('rev-panel'); p.hidden = false;
    $p('rev-lista').innerHTML = html;
    clearInterval(P.t);
    // se recalcula cuando cambia el texto (lo que escribe uno o lo que llega de otros)
    P.t = setInterval(() => { if (P.modo && P.nuevo == null && O.texto() !== P.ultimo) dibujar(false); if (P.modo && O.capActual() !== P.ruta) cerrarPanel(); }, 700);
  }

  function dibujar(primeraVez) {
    const pub = O.usuario().publicador;
    const B_txt = textoNuevo(); P.ultimo = B_txt;
    const { A, B, cambios: cs } = cambios(P.viejo, B_txt);
    const pos = P.nuevo == null ? posiciones(B_txt) : null;
    const rev = P.modo === 'revisar';
    $p('rev-titulo').textContent = rev ? `Cambios por aprobar · ${P.titulo}` : `Comparación · ${P.titulo}`;
    $p('rev-sub').innerHTML = rev
      ? `${cs.length ? `${cs.length} cambio${cs.length > 1 ? 's' : ''} sin aprobar` : 'No quedan cambios por aprobar'} · <del>tachado</del> = lo publicado que se quita · <ins>subrayado</ins> = lo nuevo`
      : `${cs.length} diferencia${cs.length === 1 ? '' : 's'} · <del>tachado</del> = solo en ${esc(P.etiquetas[0])} · <ins>subrayado</ins> = solo en ${esc(P.etiquetas[1])}`;
    const acc = $p('rev-acciones'); acc.innerHTML = '';
    if (rev && pub && cs.length) {
      const ap = document.createElement('button'); ap.className = 'primario'; ap.textContent = 'Aprobar todos';
      ap.onclick = () => aprobar(null, ap);
      const re = document.createElement('button'); re.className = 'peligro'; re.textContent = 'Rechazar todos';
      re.onclick = () => rechazarTodos();
      acc.append(ap, re);
    }
    // conservar el desplazamiento de la lista al recalcular
    const lista = $p('rev-lista'); const top = lista.scrollTop;
    lista.innerHTML = '';
    if (!cs.length) {
      lista.innerHTML = `<p class="orto-ok">${rev ? 'Todo lo de este capítulo ya está aprobado.' : 'Las dos versiones son iguales.'}</p>`;
      if (rev) O.alAprobar && O.alAprobar();
      return;
    }
    cs.forEach((c, k) => {
      const card = document.createElement('article'); card.className = 'rev-cambio';
      const tipo = !c.quitados.length ? 'Agregado' : !c.agregados.length ? 'Quitado' : 'Modificado';
      const quienes = rev && P.r ? autoria(c, P.r.versiones) : [];
      card.innerHTML = `<header><span class="chip">${tipo}</span>${quienes.map((v) => `<span class="chip autor">${esc(v.autor)}</span><span class="cuando">${esc(fecha(v.fecha))}</span>`).join(' ')}</header>`;
      const dif = document.createElement('div'); dif.className = 'rev-dif';
      if (c.quitados.length && c.agregados.length) dif.innerHTML = difPalabras(c.quitados.join('\n\n'), c.agregados.join('\n\n'));
      else if (c.quitados.length) dif.innerHTML = `<del>${esc(c.quitados.join('\n\n'))}</del>`;
      else dif.innerHTML = `<ins>${esc(c.agregados.join('\n\n'))}</ins>`;
      card.appendChild(dif);
      if (pos) {
        const lugar = () => {
          if (c.b1 > c.b0) return [pos[c.b0].ini, pos[c.b1 - 1].fin];
          const p = pos[c.b0] ? pos[c.b0].ini : (pos.length ? pos[pos.length - 1].fin : 0); return [p, p];
        };
        card.classList.add('tocable'); card.title = 'Ir a este lugar del texto';
        card.onclick = (e) => {
          if (e.target.closest('button')) return;
          lista.querySelectorAll('.rev-cambio.activo').forEach((x) => x.classList.remove('activo'));
          card.classList.add('activo');
          const [a, z] = lugar(); O.mostrarEnTexto(a, z, true);
        };
        const pie = document.createElement('footer');
        if (rev && pub) {
          const ap = document.createElement('button'); ap.className = 'primario'; ap.textContent = 'Aprobar';
          ap.title = 'Pasa a lo publicado tal como está ahora en el texto (con lo que hayas retocado)';
          ap.onclick = () => aprobar({ c, A }, ap);
          pie.appendChild(ap);
        }
        if (rev ? pub : true) {
          const re = document.createElement('button'); re.textContent = rev ? 'Rechazar' : 'Volver a lo anterior';
          re.title = rev ? 'Vuelve este lugar del texto a como está publicado (se puede deshacer)' : 'Pone en el texto lo que había en la versión anterior (se puede deshacer)';
          re.onclick = () => volverAtras(c, pos);
          pie.appendChild(re);
        }
        const ir = document.createElement('button'); ir.className = 'link'; ir.textContent = 'Ir al texto'; ir.onclick = () => card.click();
        pie.prepend(ir);
        card.appendChild(pie);
      }
      lista.appendChild(card);
    });
    if (!primeraVez) lista.scrollTop = top;
  }

  // Vuelve un cambio a lo anterior, editando el texto (queda en Deshacer y se guarda solo).
  function volverAtras(c, pos) {
    const t = O.texto(); const viejo = c.quitados.join('\n\n');
    let a, z, txt;
    if (c.b1 > c.b0) {
      a = pos[c.b0].ini; z = pos[c.b1 - 1].fin; txt = viejo;
      if (!viejo) { if (pos[c.b1]) z = pos[c.b1].ini; else if (c.b0 > 0) a = pos[c.b0 - 1].fin; }
    } else if (pos[c.b0]) { a = z = pos[c.b0].ini; txt = viejo + '\n\n'; }
    else { a = z = pos.length ? pos[pos.length - 1].fin : t.length; txt = (pos.length ? '\n\n' : '') + viejo; }
    O.reemplazar(a, z, txt);
    O.ponerNota(P.modo === 'revisar' ? 'rechazo un cambio' : 'vuelvo a una versión anterior en una parte');
    dibujar(false);
  }

  async function rechazarTodos() {
    if (!confirm('¿Rechazar todos los cambios de este capítulo? El texto vuelve a como está publicado (podés deshacerlo, y todo queda en el historial).')) return;
    if (!P.r.publicado.sha) {          // capítulo nuevo: se borra
      try { await O.api('/api/rechazar', { metodo: 'POST', cuerpo: { ruta: P.ruta, texto: '', sha: P.r.borrador.sha, mensaje: `${P.titulo} (capítulo nuevo)` } }); }
      catch (e) { O.aviso(e.message, 5000); return; }
      cerrarPanel(); O.aviso('Capítulo nuevo rechazado: se quitó del borrador.'); O.recargarLibro(); return;
    }
    O.reemplazar(0, O.texto().length, P.r.publicado.texto);
    O.ponerNota('rechazo todos los cambios');
    dibujar(false);
  }

  // Aprueba un cambio (o todos, si no se indica cuál) tal como está ahora en el texto.
  async function aprobar(cual, boton) {
    if (boton) { boton.disabled = true; boton.textContent = 'Aprobando…'; }
    try {
      await O.guardarYa();                       // que lo retocado quede también en el borrador
      for (let intento = 0; intento < 2; intento++) {
        const nuevo = cual
          ? unir([...cual.A.slice(0, cual.c.a0), ...cual.c.agregados, ...cual.A.slice(cual.c.a1)])
          : O.texto();
        try {
          const res = await O.api('/api/aprobar', { metodo: 'POST', cuerpo: { ruta: P.ruta, texto: nuevo, sha: P.r.publicado.sha, mensaje: `${P.titulo} (${cual ? 'un cambio' : 'todos los cambios'})` } });
          P.r.publicado = { texto: nuevo, sha: res.sha }; P.viejo = nuevo;
          O.aviso(cual ? 'Aprobado: ya está en lo publicado' : 'Todo aprobado: ya está en lo publicado');
          break;
        } catch (e) {
          if (e.status !== 409 || intento) throw e;
          const r = await O.api(`/api/revision?ruta=${encodeURIComponent(P.ruta)}`);   // otro aprobó algo: se recalcula
          P.r.publicado = r.publicado; P.viejo = r.publicado.texto;
          if (cual) { O.aviso('Alguien aprobó cambios recién: se actualizó la lista. Probá de nuevo.', 5000); break; }
        }
      }
    } catch (e) { O.aviso(e.message, 5000); }
    dibujar(false);
  }

  function iniciarPanel() {
    $p('rev-cerrar').onclick = cerrarPanel;
  }

  async function accion(tipo, ruta, titulo, r, texto, que) {
    const sha = tipo === 'aprobar' ? r.publicado.sha : r.borrador.sha;
    try {
      await O.api(`/api/${tipo}`, { metodo: 'POST', cuerpo: { ruta, texto, sha, mensaje: `${titulo} (${que})` } });
      O.aviso(tipo === 'aprobar' ? 'Aprobado: ya está en la versión publicada' : 'Rechazado: el borrador volvió a como estaba');
      if (tipo === 'rechazar' && O.alCambiarCapitulo) O.alCambiarCapitulo(ruta);
    } catch (e) {
      O.aviso(e.status === 409 ? 'Alguien cambió este capítulo recién: se recargó la comparación.' : e.message, 5000);
    }
    capitulo(ruta, titulo);
  }

  window.Revision = { iniciar, abrir, cambios, bloques, unir, autoria, difPalabras, revisarEnTexto, comparar, cerrarPanel, posiciones };
})();
