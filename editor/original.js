// Vista «Original en inglés» del editor: en el panel derecho, en lugar de la página del libro,
// muestra el original párrafo por párrafo, emparejado con el castellano (emparejar.js). El
// párrafo donde está el cursor se resalta y queda a la vista; tocar un párrafo del original
// lleva el cursor a su traducción.
'use strict';
(() => {
  let nuevo = false, ta, caja, api, reemplazar, aviso, ruta = null, datos = null, unidades = [], activo = -1, visible = false, numero = 1, tRe;

  function iniciar(op) {
    ({ textarea: ta, contenedor: caja, api, reemplazar, aviso } = op);
    const mover = () => { if (visible) marcarCursor(); };
    ['keyup', 'click', 'select'].forEach((ev) => ta.addEventListener(ev, mover));
    caja.addEventListener('click', (e) => {
      const b = e.target.closest('[data-acc]');
      if (b) { e.stopPropagation(); accion(b.dataset.acc, +b.closest('.or-par').dataset.i); return; }
      const el = e.target.closest('.or-par'); if (!el) return;
      irA(+el.dataset.i);
    });
  }

  async function abrir(r, n) {
    ruta = r; numero = n; datos = null; unidades = []; activo = -1; nuevo = true;
    if (visible) await cargar();
  }

  async function cargar() {
    if (!ruta) return;
    if (!datos) {
      caja.innerHTML = '<p class="or-aviso">Cargando el original…</p>';
      const r = ruta;
      try { datos = await api(`/api/original?ruta=${encodeURIComponent(r)}`); }
      catch (e) { if (r === ruta) caja.innerHTML = `<p class="or-aviso">No se pudo cargar el original: ${esc(e.message)}</p>`; return; }
      if (r !== ruta) return;
    }
    rearmar();
  }

  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const recorte = (t, n = 90) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t);

  function rearmar() {
    if (!datos) return;
    if (!datos.pares?.length) {
      caja.innerHTML = '<p class="or-aviso">Este capítulo todavía no tiene el original en inglés emparejado.<br>' +
        'Se arma a partir del PDF en inglés con <code>herramientas/alinear_original.py</code> (repositorio de libros).</p>';
      unidades = []; return;
    }
    unidades = window.Emparejar.armarUnidades(ta.value, datos.pares, datos.titulo, numero, datos.sinOriginal || []);
    const faltan = unidades.filter((u) => !u.titulo && ((!u.en && !u.sinOriginal) || !u.es.length)).length;
    caja.innerHTML = (faltan ? `<p class="or-resumen">${faltan} párrafo${faltan > 1 ? 's' : ''} sin emparejar: usá los botones de cada uno para emparejarlo, o para insertar en el texto lo que falta traducir.</p>` : '') + unidades.map((u, i) => {
      const es = u.es.map((b) => b.t).join(' ');
      if (!u.en && u.sinOriginal) return `<div class="or-par sin" data-i="${i}"><p class="or-es">${esc(recorte(es))}</p><p class="or-falta">(agregado en la traducción: no tiene original) <button class="link" data-acc="emparejar">cambiar</button></p></div>`;
      if (!u.en) return `<div class="or-par sin falta" data-i="${i}"><p class="or-es">${esc(recorte(es))}</p><p class="or-falta">(sin original emparejado)</p><div class="or-acc"><button data-acc="emparejar">Emparejar…</button></div></div>`;
      if (!u.es.length) return `<div class="or-par falta" data-i="${i}"><p class="or-es or-falta">(sin traducción)</p><p class="or-en" lang="en">${esc(u.en).replace(/\n/g, '<br>')}</p>` +
        `<div class="or-acc"><button data-acc="insertar">Insertar en el texto para traducir</button><button class="link" data-acc="separar">separar en dos</button></div></div>`;
      return `<div class="or-par${u.titulo ? ' tit' : ''}" data-i="${i}">` +
        `<p class="or-es">${esc(recorte(es))}</p>` +
        `<p class="or-en" lang="en">${esc(u.titulo ? u.en.replace(/^Chapter \d+\.\s*/, '') : u.en).replace(/\n/g, '<br>')}</p>` +
        (u.titulo ? '' : '<div class="or-acc chico"><button class="link" data-acc="emparejar">cambiar emparejamiento</button><button class="link" data-acc="separar">separar el inglés en dos</button></div>') + '</div>';
    }).join('');
    // al abrir un capítulo el cursor queda al final del texto: se empieza por el principio
    if (nuevo && document.activeElement !== ta) ta.setSelectionRange(0, 0);
    nuevo = false;
    activo = -1; marcarCursor(true);
  }

  // Unidad que contiene la posición del cursor (o la más cercana antes).
  function unidadEn(pos) {
    let mejor = -1;
    unidades.forEach((u, i) => { if (u.es.length && u.es[0].ini <= pos) mejor = i; });
    if (mejor < 0) mejor = unidades.findIndex((u) => u.es.length);
    // si el cursor quedó entre dos bloques y la unidad siguiente no tiene castellano, igual es esta
    return mejor;
  }

  function marcarCursor(forzar) {
    if (!unidades.length) return;
    const i = unidadEn(ta.selectionStart);
    if (i === activo && !forzar) return;
    caja.querySelector('.or-par.activo')?.classList.remove('activo');
    activo = i;
    const el = caja.querySelector(`.or-par[data-i="${i}"]`);
    if (!el) return;
    el.classList.add('activo');
    const r = el.getBoundingClientRect(), c = caja.getBoundingClientRect();
    if (r.top < c.top + 8 || r.bottom > c.bottom - 8) caja.scrollTo({ top: el.offsetTop - caja.clientHeight / 4, behavior: forzar ? 'auto' : 'smooth' });
  }

  // Lleva el cursor (y el texto) al castellano de una unidad.
  function irA(i) {
    let u = unidades[i];
    if (!u?.es.length) { u = unidades.slice(i).find((x) => x.es.length) || unidades.slice(0, i).reverse().find((x) => x.es.length); }
    if (!u) return;
    const b = u.es[0];
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(b.ini, b.ini);
    ta.scrollTop = Math.max(0, alturaHasta(b.ini) - ta.clientHeight / 4);
    marcarCursor();
  }

  // Altura del texto hasta una posición (con un espejo del textarea), para desplazarlo ahí.
  let espejo = null;
  function alturaHasta(pos) {
    if (!espejo) { espejo = document.createElement('div'); espejo.setAttribute('aria-hidden', 'true'); document.body.appendChild(espejo); }
    const cs = getComputedStyle(ta);
    Object.assign(espejo.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
      width: ta.clientWidth + 'px', font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, padding: cs.padding, boxSizing: 'border-box', tabSize: cs.tabSize });
    espejo.textContent = ta.value.slice(0, pos) + '​';
    return espejo.scrollHeight - parseFloat(cs.paddingBottom || 0);
  }

  function textoCambio() {
    if (!visible || !datos) return;
    clearTimeout(tRe); tRe = setTimeout(rearmar, 700);
  }

  async function mostrar(si) {
    visible = si;
    if (si) { await cargar(); marcarCursor(true); }
  }


  // ---------------------------------------------------------- emparejar a mano
  // Lo que se corrige acá se guarda en original/<capítulo>.json: el castellano de cada par pasa a ser
  // el párrafo elegido, así la próxima vez se empareja solo.
  const piezas = (es) => (es || '').split(/\n[ \t]*\n/).filter((x) => x.trim());
  const P = window.Emparejar;

  function quitarDePar(pares, k, bloques) {
    if (k == null || !pares[k]) return;
    let ps = piezas(pares[k].es);
    for (const b of bloques) {
      let mejor = -1, m = 0.35;
      ps.forEach((x, z) => { const s = P.parecido(P.plano(x), b.t); if (s >= m) { m = s; mejor = z; } });
      if (mejor >= 0) ps.splice(mejor, 1);
    }
    pares[k] = { ...pares[k], es: ps.join('\n\n') };
  }

  async function guardarPares(pares, sinOriginal, resumen) {
    const r = await api('/api/original', { metodo: 'POST', cuerpo: { ruta, sha: datos.sha, titulo: datos.titulo, pares, sinOriginal, resumen } });
    datos = { ...datos, pares, sinOriginal, sha: r.sha };
    rearmar();
  }

  async function accion(que, i) {
    const u = unidades[i]; if (!u) return;
    try {
      if (que === 'insertar') await insertar(u, i);
      else if (que === 'separar') await separar(u);
      else await elegir(u, i);
    } catch (e) {
      if (e.status === 409) { datos = null; await cargar(); aviso('Otra persona cambió el emparejamiento recién: se recargó. Probá de nuevo.', 5000); }
      else aviso(e.message, 5000);
    }
  }

  // Pone en el texto, en su lugar, el párrafo del original que falta traducir.
  async function insertar(u, i) {
    const ant = unidades.slice(0, i).reverse().find((x) => x.es.length);
    const marca = '[FALTA TRADUCIR] ' + u.en.replace(/\s*\n\s*/g, ' ');
    let pos, txt;
    if (ant) { pos = ant.es[ant.es.length - 1].fin; txt = '\n\n' + marca; }
    else { const sig = unidades.slice(i).find((x) => x.es.length); pos = sig ? sig.es[0].ini : ta.value.length; txt = marca + '\n\n'; }
    reemplazar(pos, pos, txt);
    const ini = pos + (ant ? 2 : 0);
    ta.setSelectionRange(ini, ini + 17);
    const pares = datos.pares.map((p) => ({ ...p }));
    pares[u.k] = { ...pares[u.k], es: marca };
    await guardarPares(pares, datos.sinOriginal || [], 'párrafo que faltaba traducir');
    aviso('Listo: el párrafo en inglés quedó en el texto, marcado con [FALTA TRADUCIR]. Reemplazalo por la traducción.', 6000);
  }

  // Elegir con qué párrafo del original va un párrafo en castellano.
  function elegir(u, i) {
    return new Promise((listo, mal) => {
      const kAnt = Math.max(-1, ...unidades.slice(0, i).map((x) => x.k ?? -1));
      const kSig = unidades.slice(i + 1).find((x) => x.k != null)?.k ?? datos.pares.length;
      const desde = Math.max(0, Math.min(kAnt, u.k ?? kAnt) - 2), hasta = Math.min(datos.pares.length - 1, Math.max(kSig, u.k ?? kSig) + 2);
      const ocupado = new Map(); unidades.forEach((x) => { if (x.k != null && x.es.length && x !== u) ocupado.set(x.k, x); });
      const dlg = document.createElement('dialog'); dlg.className = 'dlg ancho or-dlg';
      let lista = '';
      for (let k = desde; k <= hasta; k++) {
        const o = ocupado.get(k);
        lista += `<label class="or-opc${k === u.k ? ' actual' : ''}"><input type="radio" name="or-k" value="${k}"${k === u.k ? ' checked' : ''}>
          <span><span class="or-en" lang="en">${esc(recorte(datos.pares[k].en, 260))}</span>
          <small>${k === u.k ? 'emparejado ahora' : o ? `ya va con: «${esc(recorte(o.es.map((b) => b.t).join(' '), 70))}» (se suma)` : 'sin traducción'}</small></span></label>`;
      }
      dlg.innerHTML = `<div class="dlg-cab"><h2>¿Con qué párrafo del original va?</h2><button class="cerrar" data-cerrar aria-label="Cerrar">✕</button></div>
        ${u.es.length > 1 ? `<p class="ayuda">Este lugar tiene ${u.es.length} párrafos en castellano. Marcá a cuáles se aplica:</p>` + u.es.map((b, z) => `<label class="or-bloque"><input type="checkbox" data-b="${z}" checked> «${esc(recorte(b.t, 140))}»</label>`).join('') : `<p class="or-cita">«${esc(recorte(u.es.map((b) => b.t).join(' '), 300))}»</p>`}
        <div class="or-opciones">${lista}
          <label class="or-opc"><input type="radio" name="or-k" value="manual"><span><b>Pegar el inglés a mano</b> (no está en la lista: faltaba en el original cargado)
            <textarea rows="4" lang="en" placeholder="Pegá acá el párrafo en inglés…"></textarea></span></label>
          <label class="or-opc"><input type="radio" name="or-k" value="sin"${u.sinOriginal ? ' checked' : ''}><span><b>No tiene original</b> (lo agregó la traducción: no avisar más)</span></label>
        </div>
        <div class="dlg-pie"><span class="crece"></span><button data-cerrar>Cancelar</button><button class="primario" data-ok>Guardar</button></div>`;
      document.body.appendChild(dlg);
      const area = dlg.querySelector('textarea');
      area.addEventListener('focus', () => { dlg.querySelector('input[value="manual"]').checked = true; });
      const cerrar = () => { dlg.close(); dlg.remove(); };
      dlg.querySelectorAll('[data-cerrar]').forEach((b) => { b.onclick = () => { cerrar(); listo(); }; });
      dlg.addEventListener('cancel', () => { dlg.remove(); listo(); });
      dlg.querySelector('[data-ok]').onclick = async (e) => {
        const v = dlg.querySelector('input[name="or-k"]:checked')?.value;
        if (v == null) { aviso('Elegí una opción.'); return; }
        if (v === 'manual' && !area.value.trim()) { aviso('Pegá el párrafo en inglés.'); return; }
        e.target.disabled = true; e.target.textContent = 'Guardando…';
        try {
          const pares = datos.pares.map((p) => ({ ...p }));
          const marcados = u.es.length > 1 ? [...dlg.querySelectorAll('input[data-b]:checked')].map((x) => u.es[+x.dataset.b]) : u.es;
          if (!marcados.length) { aviso('Marcá al menos un párrafo.'); e.target.disabled = false; e.target.textContent = 'Guardar'; return; }
          const textos = new Set(marcados.map((b) => b.t));
          let sinOriginal = (datos.sinOriginal || []).filter((t) => !textos.has(t));
          quitarDePar(pares, u.k, marcados);
          const md = marcados.map((b) => b.md).join('\n\n');
          if (v === 'sin') sinOriginal = [...sinOriginal, ...textos];
          else if (v === 'manual') pares.splice(kAnt + 1, 0, { es: md, en: area.value.trim() });
          else {
            const k = +v; const o = ocupado.get(k);
            const ps = piezas(pares[k].es);
            pares[k] = { ...pares[k], es: (o && o.es[0].ini > u.es[0].ini ? [md, ...ps] : [...ps, md]).join('\n\n') };
          }
          await guardarPares(pares, sinOriginal, v === 'sin' ? 'párrafo sin original' : v === 'manual' ? 'inglés agregado a mano' : 'párrafo emparejado');
          cerrar(); aviso('Emparejamiento guardado.'); listo();
        } catch (err) { cerrar(); mal(err); }
      };
      dlg.showModal();
    });
  }


  // Separar un párrafo del original en dos (por ejemplo, un título que quedó pegado al párrafo
  // anterior). La segunda parte queda como párrafo propio, sin traducción: después se empareja.
  function separar(u) {
    return new Promise((listo, mal) => {
      const en = datos.pares[u.k]?.en || '';
      let trozos = en.split(/\n[ \t]*\n/).filter((x) => x.trim());
      if (trozos.length < 2) trozos = en.match(/[^.!?…]+[.!?…]+["”’)]*\s*|[^.!?…]+$/g)?.map((x) => x.trim()).filter(Boolean) || [en];
      if (trozos.length < 2) { aviso('Este párrafo del original no se puede separar más.'); listo(); return; }
      const dlg = document.createElement('dialog'); dlg.className = 'dlg ancho or-dlg';
      dlg.innerHTML = `<div class="dlg-cab"><h2>¿Dónde se separa?</h2><button class="cerrar" data-cerrar aria-label="Cerrar">✕</button></div>
        <p class="ayuda">Elegí dónde empieza la parte nueva. Queda como un párrafo aparte del original, y después lo emparejás con su traducción.</p>
        <div class="or-opciones">${trozos.map((t, z) => (z === 0 ? `<p class="or-en" lang="en">${esc(t)}</p>`
          : `<label class="or-opc"><input type="radio" name="or-corte" value="${z}"${z === trozos.length - 1 ? ' checked' : ''}><span><small>separar acá ↓</small><span class="or-en" lang="en">${esc(t)}</span></span></label>`)).join('')}</div>
        <div class="dlg-pie"><span class="crece"></span><button data-cerrar>Cancelar</button><button class="primario" data-ok>Separar</button></div>`;
      document.body.appendChild(dlg);
      const cerrar = () => { dlg.close(); dlg.remove(); };
      dlg.querySelectorAll('[data-cerrar]').forEach((b) => { b.onclick = () => { cerrar(); listo(); }; });
      dlg.addEventListener('cancel', () => { dlg.remove(); listo(); });
      dlg.querySelector('[data-ok]').onclick = async (e) => {
        const z = +dlg.querySelector('input[name="or-corte"]:checked').value;
        const sep = en.includes('\n\n') && trozos.length === en.split(/\n[ \t]*\n/).filter((x) => x.trim()).length ? '\n\n' : ' ';
        e.target.disabled = true; e.target.textContent = 'Guardando…';
        try {
          const pares = datos.pares.map((p) => ({ ...p }));
          pares[u.k] = { ...pares[u.k], en: trozos.slice(0, z).join(sep) };
          pares.splice(u.k + 1, 0, { es: '', en: trozos.slice(z).join(sep) });
          await guardarPares(pares, datos.sinOriginal || [], 'párrafo del original separado');
          cerrar(); aviso('Listo: ahora emparejá la parte nueva con su traducción («Emparejar…»).', 5000); listo();
        } catch (err) { cerrar(); mal(err); }
      };
      dlg.showModal();
    });
  }

  window.Original = { iniciar, abrir, mostrar, textoCambio };
})();
