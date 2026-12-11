// Textos del modo escucha en inglés. La pantalla se puede ver en inglés para que otra persona
// lea las opciones en voz alta; la voz que lee, las órdenes habladas y el dictado siguen en castellano.
// Las órdenes («pausa», «seguir»…) se dejan en castellano a propósito: son las palabras que hay que decir.
'use strict';
(() => {
  const D = {
    // pantalla
    'Modo escucha · Editor de libros': 'Listening mode · Book editor',
    'Ir a los controles': 'Skip to the controls',
    'Modo escucha': 'Listening mode',
    'Escuchá el original en inglés y la traducción, párrafo por párrafo, y dictá tus correcciones con la voz.': 'Listen to the English original and the Spanish translation, paragraph by paragraph, and dictate your corrections by voice.',
    Libro: 'Book', 'Capítulo': 'Chapter', 'Abrir en el editor': 'Open in the editor', Salir: 'Sign out',
    'Leer de a': 'Read in pieces of', 'Párrafos completos': 'Whole paragraphs', 'Dos oraciones': 'Two sentences', 'Una oración': 'One sentence',
    'Párrafo actual': 'Current paragraph', 'Original en inglés': 'English original', 'Traducción': 'Spanish translation',
    '✏️ Corregir este texto': '✏️ Edit this text',
    'Tu comentario': 'Your comment',
    'Escribí acá tu comentario, o dictalo con la voz y al terminar decí «listo»': 'Type your comment here, or dictate it by voice and say «listo» when done',
    'Escribí o dictá tu comentario…': 'Type or dictate your comment…',
    'Guardar comentario': 'Save comment', 'Borrar y empezar de nuevo': 'Clear and start again', Cancelar: 'Cancel',
    'Corregir la traducción': 'Edit the translation',
    'Cambiá el texto en castellano con el teclado. Los asteriscos marcan la cursiva (*así*) y [^12] es una nota al pie: dejalos como están.': 'Change the Spanish text with the keyboard. Asterisks mark italics (*like this*) and [^12] is a footnote: leave them as they are.',
    'Texto en castellano para corregir': 'Spanish text to edit',
    'Guardar corrección': 'Save correction', '🔊 Escuchar cómo queda': '🔊 Listen to how it sounds',
    'Controles de lectura': 'Reading controls',
    '◀ Anterior': '◀ Previous', '▶ Empezar': '▶ Start', '▶ Seguir': '▶ Continue', '⏸ Pausa': '⏸ Pause', 'Siguiente ▶': 'Next ▶', '↻ Repetir': '↻ Repeat',
    'Inglés': 'English', Castellano: 'Spanish', '💬 Comentar': '💬 Comment', '✏️ Corregir el texto': '✏️ Edit the text',
    '🎙 Micrófono apagado': '🎙 Microphone off', '🎙 Micrófono encendido': '🎙 Microphone on', '🎙 Escuchando…': '🎙 Listening…',
    'Qué puedo decir': 'What can I say (say the words in Spanish)',
    'detiene la lectura': 'stops reading', 'continúa desde donde quedó': 'continues from where it stopped',
    'pasa al siguiente o vuelve al anterior': 'goes to the next piece or back to the previous one',
    'vuelve a leer lo último (inglés y castellano)': 'reads the last piece again (English and Spanish)',
    'lee solo el original o solo la traducción': 'reads only the original or only the translation',
    'abre el texto en castellano para cambiarlo con el teclado': 'opens the Spanish text to change it with the keyboard',
    'cambia cuánto se lee cada vez': 'changes how much is read each time (one sentence / two sentences / whole paragraphs)',
    'salta de párrafo aunque se lea de a oraciones': 'jumps to the next or previous paragraph, even when reading by sentences',
    'dictás tu corrección o sugerencia; al terminar, decí «listo». Después: «guardar», «de nuevo» o «cancelar»': 'dictate your correction or suggestion; when done, say «listo». Then: «guardar» (save), «de nuevo» (again) or «cancelar» (cancel)',
    'dice el capítulo y el párrafo': 'says the chapter and paragraph',
    Notas: 'Notes', Nota: 'Note', '«notas»': '«notas» (notes)', 'lee las notas del párrafo (también se ven debajo de la traducción)': 'reads the notes of the paragraph (they are also shown under the translation)',
    'Leer las notas después de la traducción': 'Read the notes after the translation', ' (fuente: va al final del libro)': ' (source: goes at the end of the book)',
    ' (al pie de la página)': ' (at the foot of the page)', ' (fuente)': ' (source)', '(falta el texto de esta nota)': '(this note has no text)',
    'Este párrafo no tiene notas.': 'This paragraph has no notes.',
    '«buscar» y una palabra o frase (por ejemplo, «buscar Nasik»)': '«buscar» plus a word or phrase (for example, «buscar Nasik»)',
    'va al párrafo donde aparece, en castellano o en inglés; si no está en el capítulo, dice en cuál está y con «ir» va ahí': 'goes to the paragraph where it appears, in Spanish or English; if it is not in this chapter, it says which chapter it is in, and «ir» goes there',
    '«otro resultado»': '«otro resultado» (next result)', 'pasa al siguiente lugar donde aparece lo buscado': 'goes to the next place where it appears',
    '«párrafo» y un número (por ejemplo, «párrafo doce»)': '«párrafo» plus a number (for example, «párrafo doce»)', 'va a ese párrafo del capítulo': 'goes to that paragraph of the chapter',
    'cambia la velocidad de la voz': 'slower / faster voice',
    'cambia de capítulo': 'changes chapter (next / previous / chapter five)',
    'repite esta lista en voz alta': 'reads this list aloud',
    'Al dictar podés decir «coma», «punto», «punto y coma», «dos puntos», «abrir comillas» y «cerrar comillas».': 'While dictating you can say «coma» (comma), «punto» (period), «punto y coma» (semicolon), «dos puntos» (colon), «abrir comillas» and «cerrar comillas» (open and close quotes).',
    'Teclado:': 'Keyboard:', Espacio: 'Space', 'leer o pausar ·': 'read or pause ·', 'anterior o siguiente ·': 'previous or next ·',
    'repetir ·': 'repeat ·', 'inglés ·': 'English ·', 'castellano ·': 'Spanish ·', 'comentar ·': 'comment ·', 'corregir el texto ·': 'edit the text ·',
    'guardar ·': 'save ·', 'cancelar.': 'cancel.',
    'Conviene usar auriculares: así el micrófono no oye la voz que lee.': 'Headphones help: that way the microphone does not hear the reading voice.',
    'Qué significan los sonidos': 'What the sounds mean',
    'una nota suave': 'one soft note', 'terminó el párrafo: hay una pausa para pensar antes del siguiente (si hablás, espera un poco más)': 'the piece ended: there is a pause to think before the next one (if you speak, it waits a little longer)',
    'dos notas que suben': 'two rising notes', 'te escucho: dictá tu comentario y decí «listo»': 'listening: dictate your comment and say «listo»',
    'dos notas iguales': 'two equal notes', '¿lo guardo? Decí «guardar», «de nuevo» o «cancelar»': 'save it? Say «guardar», «de nuevo» or «cancelar»',
    campanita: 'little bell', 'comentario guardado': 'comment saved', 'dos notas que bajan': 'two falling notes', 'comentario descartado': 'comment discarded',
    'nota grave doble': 'double low note', 'no entendí la orden': 'command not understood',
    Ajustes: 'Settings', 'Orden de lectura': 'Reading order',
    'Inglés y después castellano': 'English, then Spanish', 'Castellano y después inglés': 'Spanish, then English', 'Solo castellano': 'Spanish only', 'Solo inglés': 'English only',
    'Al terminar cada párrafo': 'After each piece', 'Seguir solo con el próximo': 'Go on to the next one automatically', 'Esperar a que diga «seguir»': 'Wait until I say «seguir»',
    'Pausa entre el inglés y el castellano': 'Pause between English and Spanish',
    'Pausa para pensar antes del párrafo siguiente': 'Thinking pause before the next piece',
    'Instrucciones habladas al comentar': 'Spoken instructions when commenting',
    'Solo las primeras veces (después, sonidos)': 'Only the first times (then, sounds)', Siempre: 'Always', 'Nunca (solo sonidos)': 'Never (sounds only)',
    'Velocidad en castellano': 'Spanish speed', 'Velocidad en inglés': 'English speed', Voces: 'Voices',
    'Voces naturales (Google)': 'Natural voices (Google)', 'Voces naturales (Google) — no configuradas': 'Natural voices (Google) — not set up', 'Voces del navegador': 'Browser voices',
    'Voz en castellano': 'Spanish voice', 'Voz en inglés': 'English voice', '▶ Probar las voces': '▶ Try the voices',
    'Tamaño de letra': 'Text size', Colores: 'Colors',
    'Como la computadora (claro u oscuro)': 'Like the computer (light or dark)', 'Letra blanca sobre fondo oscuro': 'White text on dark background',
    'Letra amarilla sobre negro': 'Yellow text on black', 'Letra negra sobre fondo claro': 'Black text on light background',
    'Mostrar el texto en inglés en pantalla': 'Show the English text on screen',
    '(no hay voces en este idioma)': '(no voices for this language)',
    '(no hay original emparejado para este párrafo)': '(no matching original for this paragraph)',
    '(este párrafo del original no tiene traducción)': '(this paragraph of the original has no translation)',
    // mensajes
    'Cargando el capítulo…': 'Loading the chapter…', 'Guardando…': 'Saving…', 'No hubo cambios.': 'No changes.',
    'Acá no hay texto en castellano para corregir.': 'There is no Spanish text to edit here.',
    'Alguien cambió este mismo texto mientras lo corregías.': 'Someone changed this same text while you were editing it.',
    'Copiá tu versión, tocá «Cancelar» y volvé a abrirlo.': 'Copy your version, press «Cancel» and open it again.',
    'Corrección guardada.': 'Correction saved.', 'Decí «castellano» para escucharla, o «seguir».': 'Say «castellano» to hear it, or «seguir» to continue.',
    'Corrección cancelada.': 'Correction cancelled.', 'Decí «seguir» para continuar.': 'Say «seguir» to continue.',
    'Corregí el texto y tocá «Guardar corrección» (o Ctrl + Enter).': 'Edit the text and press «Save correction» (or Ctrl + Enter).', 'Esc para cancelar.': 'Esc to cancel.',
    'Descartado.': 'Discarded.', 'Guardado.': 'Saved.', 'Decí «seguir» para continuar, o «repetir».': 'Say «seguir» to continue, or «repetir» to repeat.',
    'Dictá de nuevo.': 'Dictate again.', 'Dictá tu comentario.': 'Dictate your comment.', 'Seguí dictando.': 'Keep dictating.', 'Para terminar, decí: listo.': 'To finish, say: listo.',
    'El comentario está vacío.': 'The comment is empty.',
    'El texto quedó vacío.': 'The text is empty.', 'Escribí algo o tocá «Cancelar».': 'Type something or press «Cancel».',
    'Es el primer párrafo del capítulo.': 'This is the first paragraph of the chapter.',
    'Es el último párrafo del capítulo.': 'This is the last paragraph of the chapter.', 'Decí «capítulo siguiente».': 'Say «capítulo siguiente» (next chapter).',
    'Este párrafo no tiene traducción para comentar.': 'This paragraph has no translation to comment on.',
    'Fin del capítulo.': 'End of the chapter.', 'Decí «capítulo siguiente» para seguir, o «comentar».': 'Say «capítulo siguiente» to go on, or «comentar» to comment.',
    'Decí «capítulo siguiente» para seguir.': 'Say «capítulo siguiente» to go on.',
    'En pausa.': 'Paused.', 'Decí «seguir» para el próximo párrafo, o «comentar».': 'Say «seguir» for the next piece, or «comentar» to comment.',
    'Decí «seguir», «repetir», «inglés», «castellano» o «comentar».': 'Say «seguir» (continue), «repetir» (repeat), «inglés» (English), «castellano» (Spanish) or «comentar» (comment).',
    'Escribí tu comentario y tocá Guardar (este navegador no reconoce la voz).': 'Type your comment and press Save (this browser does not recognize speech).',
    'Este navegador no puede leer en voz alta.': 'This browser cannot read aloud.', 'Probá con Chrome, Edge o Safari.': 'Try Chrome, Edge or Safari.',
    'Este navegador no reconoce la voz: usá Chrome, Edge o Safari.': 'This browser does not recognize speech: use Chrome, Edge or Safari.', 'Mientras tanto, botones y teclado.': 'Meanwhile, use the buttons and keyboard.',
    'Pausa para pensar… Decí «comentar», «repetir» o «seguir».': 'Thinking pause… Say «comentar», «repetir» or «seguir».',
    'Te escucho… (para terminar, decí «listo»)': 'Listening… (to finish, say «listo»)', 'Te escucho…': 'Listening…',
    'Tocá «Seguir» (o la barra espaciadora) para que empiece el audio.': 'Press «Continue» (or the space bar) to start the audio.',
    '¿Lo guardo? Decí «guardar», «de nuevo» o «cancelar».': 'Save it? Say «guardar» (save), «de nuevo» (again) or «cancelar» (cancel).',
    'Listo para escuchar.': 'Ready to listen.', 'Tocá «Empezar», apretá la barra espaciadora o decí «empezar».': 'Press «Start», the space bar, or say «empezar».',
    'Este capítulo no tiene el original emparejado: se lee solo la traducción.': 'This chapter has no matched original: only the translation is read.',
    'Leyendo el original…': 'Reading the original…', 'Leyendo la traducción…': 'Reading the translation…',
    'De a una oración.': 'One sentence at a time.', 'De a dos oraciones.': 'Two sentences at a time.', 'Párrafos completos.': 'Whole paragraphs.',
    'Más lento.': 'Slower.', 'Más rápido.': 'Faster.', 'Probá de nuevo.': 'Try again.',
    'Podés decir: pausa. Seguir. Siguiente. Anterior. Repetir. Inglés. Castellano. Comentar, y al terminar, listo. Dónde estoy. Más lento o más rápido. Capítulo siguiente, o capítulo y un número. Buscar y una palabra, y después, otro resultado. Párrafo y un número.': 'You can say (in Spanish): pausa, seguir, siguiente, anterior, repetir, inglés, castellano, comentar (and «listo» at the end), dónde estoy, más lento, más rápido, capítulo siguiente, capítulo and a number, buscar and a word (then otro resultado), or párrafo and a number.',
    'El navegador no tiene permiso para usar el micrófono.': 'The browser has no permission to use the microphone.',
    'Tocá el candado junto a la dirección de la página y permitilo.': 'Click the padlock next to the page address and allow it.',
    'En la Mac, revisá también Ajustes del Sistema, Privacidad y seguridad, Micrófono.': 'On a Mac, also check System Settings, Privacy & Security, Microphone.',
    'No encuentro el micrófono, o lo está usando otra aplicación (Zoom, Meet, WhatsApp…).': 'Cannot find the microphone, or another app is using it (Zoom, Meet, WhatsApp…).',
    'Sigo con la voz del navegador.': 'Using the browser voice instead.',
  };
  const PATRONES = [
    [/^Anoté: ([\s\S]*)$/, (m) => `Noted: ${m[1]}`],
    [/^No entendí «(.*)»\.$/, (m) => `I did not understand «${m[1]}».`],
    [/^Decí «ayuda» para escuchar las órdenes\.$/, () => 'Say «ayuda» to hear the commands.'],
    [/^Oí: «(.*)»$/, (m) => `Heard: «${m[1]}»`],
    [/^No se pudo guardar: (.*)$/, (m) => `Could not save: ${m[1]}`],
    [/^Capítulo (\d+)\.$/, (m) => `Chapter ${m[1]}.`],
    [/^Párrafo (\d+) de (\d+)\.$/, (m) => `Paragraph ${m[1]} of ${m[2]}.`],
    [/^Resultado (\d+) de (\d+)(.*)$/, (m) => `Result ${m[1]} of ${m[2]}.`],
    [/^No encontré «(.*)» en este libro\.$/, (m) => `Could not find «${m[1]}» in this book.`],
    [/^Buscando «(.*)» en el libro…$/, (m) => `Searching for «${m[1]}» in the book…`],
    [/^Parte (\d+) de (\d+)\.$/, (m) => `Part ${m[1]} of ${m[2]}.`],
    [/^Voces de Google no disponibles \((.*)\)\.$/, (m) => `Google voices not available (${m[1]}).`],
    [/^Para guardarlo, decí «guardar»\.$/, () => 'To save it, say «guardar».'],
    [/^Para dictarlo de nuevo, «de nuevo»\.$/, () => 'To dictate it again, «de nuevo».'],
    [/^Para descartarlo, «cancelar»\.$/, () => 'To discard it, «cancelar».'],
  ];
  const una = (s) => { if (D[s] != null) return D[s]; for (const [re, f] of PATRONES) { const m = s.match(re); if (m) return f(m); } return null; };
  // Primero el texto entero; si no está, oración por oración (los mensajes se arman juntando frases).
  function t(s, idioma) {
    if (idioma !== 'en' || !s) return s;
    const k = s.replace(/\s+/g, ' ').trim();
    const x = una(k); if (x != null) return x;
    if (/^Anoté: /.test(k)) return `Noted: ${k.slice(7)}`;
    const partes = k.split(/(?<=[.!?…)»])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«(])/);
    if (partes.length < 2) return s;
    return partes.map((p) => una(p) ?? p).join(' ');
  }
  // Traduce (o vuelve al castellano) todos los textos fijos de la página.
  const originales = new WeakMap(); const attrs = ['aria-label', 'placeholder', 'title'];
  function aplicar(raiz, idioma) {
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    const nodos = []; while (w.nextNode()) nodos.push(w.currentNode);
    for (const n of nodos) {
      if (n.parentElement?.closest('script,style,#txt-en,#txt-es,#dictado-teclado,#edicion-texto,#estado,#posicion,#oido,#txt-dictado,#sel-libro,#sel-cap,#aj-voz-es,#aj-voz-en,#aj-motor,output,#b-idioma,#b-leer,#b-microfono')) continue;
      if (!n.nodeValue.trim()) continue;
      if (!originales.has(n)) originales.set(n, n.nodeValue);
      const orig = originales.get(n);
      const k = orig.replace(/\s+/g, ' ').trim();
      const tr = idioma === 'en' ? una(k) : null;
      n.nodeValue = tr == null ? orig : orig.replace(k, tr);
    }
    raiz.querySelectorAll('[aria-label],[placeholder],[title]').forEach((el) => {
      if (el.id === 'b-idioma') return;
      for (const a of attrs) {
        if (!el.hasAttribute(a)) continue;
        const clave = `data-es-${a}`;
        if (!el.hasAttribute(clave)) el.setAttribute(clave, el.getAttribute(a));
        const orig = el.getAttribute(clave);
        el.setAttribute(a, idioma === 'en' ? (una(orig) ?? orig) : orig);
      }
    });
  }
  window.I18nEscucha = { t, aplicar };
})();
