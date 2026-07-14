console.log("ViaLibre Content Script v2.0 Cargado.");

chrome.storage.local.get("perfilViaLibre", (data) => {
    if (data.perfilViaLibre && data.perfilViaLibre.estado === "completado" && data.perfilViaLibre.activo) {
        crearInterfazFlotante();
    }
});

chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.perfilViaLibre) {
        const perfil = changes.perfilViaLibre.newValue;
        const panelExiste = document.getElementById('vialibre-panel-flotante');
        if (perfil && perfil.activo) {
            if (!panelExiste) crearInterfazFlotante();
        } else {
            if (panelExiste) {
                document.getElementById('vialibre-panel-flotante').remove();
                document.getElementById('vialibre-cursor').remove();
                const iframe = document.getElementById('vialibre-tracker-iframe');
                if (iframe) iframe.remove();
            }
        }
    }
});

let ultimoElementoEnfocado = null;
let mayusculasActivadas = false;

let gestosActivos = true;


let reconocimientoVoz = null;
let escuchandoVoz = false;

if ('webkitSpeechRecognition' in window) {
    reconocimientoVoz = new webkitSpeechRecognition();

    reconocimientoVoz.continuous = false;
    reconocimientoVoz.interimResults = false;
    reconocimientoVoz.lang = 'es-ES';
} else {
    console.warn("Este navegador no soporta Web Speech API.");
}


let configViaLibre = {
    cursorColor: '#00b4d8',
    cursorSize: 24,
    panelScale: 1,
    sensibilidadMovimiento: 0.08,
    tecladoOpacity: 0.92,
    vozSeleccionada: '',
    velocidadVoz: 1.0
};

function cargarConfiguracion() {
    const aplicar = (data) => {
        if (data) Object.assign(configViaLibre, data);
        const cursor = document.getElementById('vialibre-cursor');
        if (cursor) aplicarConfigCursor(cursor);
        document.body.style.setProperty('--panel-scale', configViaLibre.panelScale);
        const teclado = document.getElementById('vialibre-teclado-virtual');
        if (teclado) teclado.style.setProperty('--kb-opacity', configViaLibre.tecladoOpacity);
    };
    if (typeof chrome !== 'undefined' && chrome.storage) {
        chrome.storage.local.get('vialibreConfig', (d) => aplicar(d.vialibreConfig));
    } else {
        const g = localStorage.getItem('vialibreConfig');
        if (g) aplicar(JSON.parse(g));
    }
}

function guardarConfiguracion() {
    const data = { vialibreConfig: configViaLibre };
    if (typeof chrome !== 'undefined' && chrome.storage) {
        chrome.storage.local.set(data);
    } else {
        localStorage.setItem('vialibreConfig', JSON.stringify(configViaLibre));
    }
}

function aplicarConfigCursor(cursor) {
    const c = configViaLibre.cursorColor;
    cursor.style.width = configViaLibre.cursorSize + 'px';
    cursor.style.height = configViaLibre.cursorSize + 'px';
    cursor.style.setProperty('--cursor-color', c);
    cursor.style.setProperty('--cursor-color-alpha', c + '66');
    cursor.style.setProperty('--cursor-glow', c + '4d');
    cursor.style.setProperty('--cursor-glow-alpha', c + '26');
}

document.addEventListener('focusin', (e) => {
    if (esEntradaTexto(e.target)) {
        ultimoElementoEnfocado = e.target;
    }
}, true);

function esEntradaTexto(elemento) {
    return elemento && (
        (elemento.tagName === 'INPUT' && elemento.type !== 'hidden') ||
        elemento.tagName === 'TEXTAREA' ||
        elemento.isContentEditable
    );
}

function dispatchInputEvents(elemento) {
    if (!elemento) return;
    elemento.dispatchEvent(new Event('input', { bubbles: true }));
    elemento.dispatchEvent(new Event('change', { bubbles: true }));
}

function insertarTextoEnElemento(elemento, texto) {
    if (!elemento) return;
    if (elemento.isContentEditable) {
        elemento.focus();
        const seleccion = window.getSelection();
        if (!seleccion) return;
        let rango = seleccion.rangeCount ? seleccion.getRangeAt(0) : document.createRange();
        rango.deleteContents();
        rango.insertNode(document.createTextNode(texto));
        rango.collapse(false);
        seleccion.removeAllRanges();
        seleccion.addRange(rango);
    } else if (typeof elemento.selectionStart === 'number') {
        const inicio = elemento.selectionStart;
        const fin = elemento.selectionEnd;
        const valor = elemento.value;
        elemento.value = valor.slice(0, inicio) + texto + valor.slice(fin);
        const nuevaPos = inicio + texto.length;
        elemento.setSelectionRange(nuevaPos, nuevaPos);
        elemento.focus();
    } else if ('value' in elemento) {
        elemento.value += texto;
        elemento.focus();
    }
    dispatchInputEvents(elemento);
}

function dispatchKeyboardEvent(elemento, key) {
    if (!elemento) return;
    const opciones = {
        key,
        code: key,
        keyCode: key === 'Enter' ? 13 : 0,
        which: key === 'Enter' ? 13 : 0,
        bubbles: true,
        cancelable: true,
        composed: true
    };
    elemento.focus();
    elemento.dispatchEvent(new KeyboardEvent('keydown', opciones));
    elemento.dispatchEvent(new KeyboardEvent('keypress', opciones));
    elemento.dispatchEvent(new KeyboardEvent('keyup', opciones));
}

function enviarEnter(elemento) {
    if (!elemento) return;
    elemento.focus();
    dispatchKeyboardEvent(elemento, 'Enter');
    const formulario = elemento.closest && elemento.closest('form');
    if (formulario && typeof formulario.requestSubmit === 'function') {
        formulario.requestSubmit();
    } else if (formulario && typeof formulario.submit === 'function') {
        formulario.submit();
    }
}

function borrarTextoEnElemento(elemento) {
    if (!elemento) return;
    if (elemento.isContentEditable) {
        elemento.focus();
        const seleccion = window.getSelection();
        if (!seleccion || !seleccion.rangeCount) return;
        const rango = seleccion.getRangeAt(0);
        if (!rango.collapsed) {
            rango.deleteContents();
        } else {
            rango.setStart(rango.startContainer, Math.max(0, rango.startOffset - 1));
            rango.deleteContents();
        }
        seleccion.removeAllRanges();
        seleccion.addRange(rango);
    } else if (typeof elemento.selectionStart === 'number') {
        const inicio = elemento.selectionStart;
        const fin = elemento.selectionEnd;
        const valor = elemento.value;
        if (inicio !== fin) {
            elemento.value = valor.slice(0, inicio) + valor.slice(fin);
            elemento.setSelectionRange(inicio, inicio);
        } else if (inicio > 0) {
            elemento.value = valor.slice(0, inicio - 1) + valor.slice(fin);
            elemento.setSelectionRange(inicio - 1, inicio - 1);
        }
        elemento.focus();
    } else if ('value' in elemento) {
        elemento.value = elemento.value.slice(0, -1);
        elemento.focus();
    }
    dispatchInputEvents(elemento);
}

function crearInterfazFlotante() {
    const svgFilters = document.createElement('div');
    svgFilters.innerHTML = `
        <svg id="vialibre-filtros-svg" style="display: none;">
            <defs>
                <filter id="protanopia"><feColorMatrix type="matrix" values="0.567, 0.433, 0, 0, 0, 0.558, 0.442, 0, 0, 0, 0, 0.242, 0.758, 0, 0, 0, 0, 0, 1, 0"/></filter>
                <filter id="deuteranopia"><feColorMatrix type="matrix" values="0.625, 0.375, 0, 0, 0, 0.7, 0.3, 0, 0, 0, 0, 0.3, 0.7, 0, 0, 0, 0, 0, 1, 0"/></filter>
                <filter id="tritanopia"><feColorMatrix type="matrix" values="0.95, 0.05, 0, 0, 0, 0, 0.433, 0.567, 0, 0, 0, 0.475, 0.525, 0, 0, 0, 0, 0, 1, 0"/></filter>
            </defs>
        </svg>
    `;
    document.body.appendChild(svgFilters);

    const panel = document.createElement('div');
    panel.id = 'vialibre-panel-flotante';
    panel.innerHTML = `
        <div class="vialibre-boton" title="Inicio"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg></div>
        <div class="vialibre-boton" id="btn-voz" title="Voz"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z"/></svg></div>
        <div class="vialibre-boton" id="btn-ojo-visual" title="Filtros Visuales"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg></div>
        <div class="vialibre-boton" id="btn-leer" title="Modo Lectura"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg></div>
        <div class="vialibre-boton" id="btn-teclado" title="Teclado Virtual"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M20 5H4c-1.1 0-1.99.9-1.99 2L2 17c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-9 3h2v2h-2V8zm0 3h2v2h-2v-2zM8 8h2v2H8V8zm0 3h2v2H8v-2zm-1 2H5v-2h2v2zm0-3H5V8h2v2zm9 7H8v-2h8v2zm0-4h-2v-2h2v2zm0-3h-2V8h2v2zm3 3h-2v-2h2v2zm0-3h-2V8h2v2z"/></svg></div>
        <div class="vialibre-boton" id="btn-toggle-gestos" title="Activar/Desactivar Gestos">ON</div>
        <div class="vialibre-boton" id="btn-configuracion" title="Configuracion"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.488.488 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1115.6 12 3.611 3.611 0 0112 15.6z"/></svg></div>
        <div class="vialibre-boton" id="btn-minimizar" title="Minimizar"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19 13H5v-2h14v2z"/></svg></div>
    `;
    document.body.appendChild(panel);
    panel.addEventListener('mousedown', (e) => {
        if (e.target.closest('.vialibre-boton')) {
            e.preventDefault();
        }
    });

    panel.addEventListener('click', (e) => {
        const btn = e.target.closest('.vialibre-boton');
        if (btn && btn.id !== 'btn-leer') {
            desactivarModoLectura();
        }
    });

    const subMenu = document.createElement('div');
    subMenu.id = 'vialibre-submenu-daltonismo';
    subMenu.innerHTML = `
        <button class="vialibre-btn-filtro" data-filtro="normal">Normal</button>
        <button class="vialibre-btn-filtro" data-filtro="protanopia">Protanopía (Rojo)</button>
        <button class="vialibre-btn-filtro" data-filtro="deuteranopia">Deuteranopía (Verde)</button>
        <button class="vialibre-btn-filtro" data-filtro="tritanopia">Tritanopía (Azul)</button>
        <button class="vialibre-btn-filtro" data-filtro="acromatopsia">Acromatopsia (Gris)</button>
    `;
    document.body.appendChild(subMenu);

    document.getElementById('btn-ojo-visual').addEventListener('click', () => {
        const displayActual = subMenu.style.display;
        subMenu.style.display = displayActual === 'flex' ? 'none' : 'flex';
    });

    const botonesFiltro = document.querySelectorAll('.vialibre-btn-filtro');
    botonesFiltro.forEach(btn => {
        btn.addEventListener('click', (e) => {
            botonesFiltro.forEach(b => b.classList.remove('activo'));
            e.target.classList.add('activo');
            const filtro = e.target.getAttribute('data-filtro');

            if (filtro === 'normal') document.documentElement.style.filter = 'none';
            else if (filtro === 'acromatopsia') document.documentElement.style.filter = 'grayscale(100%)';
            else document.documentElement.style.filter = `url(#${filtro})`;
            
            subMenu.style.display = 'none';
        });
    });

    const tecladoDOM = document.createElement('div');
    tecladoDOM.id = 'vialibre-teclado-virtual';
    tecladoDOM.style.display = 'none';
    tecladoDOM.innerHTML = `
        <div class="vialibre-teclado-fila">
            ${['1','2','3','4','5','6','7','8','9','0'].map(k => `<div class="vialibre-tecla">${k}</div>`).join('')}
        </div>
        <div class="vialibre-teclado-fila">
            ${['Q','W','E','R','T','Y','U','I','O','P'].map(k => `<div class="vialibre-tecla">${k}</div>`).join('')}
        </div>
        <div class="vialibre-teclado-fila">
            ${['A','S','D','F','G','H','J','K','L','Ñ'].map(k => `<div class="vialibre-tecla">${k}</div>`).join('')}
        </div>
        <div class="vialibre-teclado-fila">
            ${['Z','X','C','V','B','N','M',',','.','?','!'].map(k => `<div class="vialibre-tecla">${k}</div>`).join('')}
            <div class="vialibre-tecla tecla-larga" data-key="Backspace">Borrar</div>
        </div>
        <div class="vialibre-teclado-fila">
            <div class="vialibre-tecla tecla-larga" data-key="Shift">Shift</div>
            <div class="vialibre-tecla tecla-media" data-key="Tab">Tab</div>
            <div class="vialibre-tecla tecla-espacio" data-key=" ">Espacio</div>
            <div class="vialibre-tecla tecla-media" data-key="Enter">Enter</div>
        </div>
        <div class="vialibre-teclado-fila">
            ${['@','#','$','%','&','*','-','_','=','+'].map(k => `<div class="vialibre-tecla">${k}</div>`).join('')}
        </div>
        <div class="vialibre-teclado-fila">
            <div class="vialibre-tecla tecla-larga" id="btn-cerrar-teclado" style="background:#ff5252; color:white;">Ocultar</div>
        </div>
    `;
    document.body.appendChild(tecladoDOM);

    document.getElementById('btn-teclado').addEventListener('click', () => {
        tecladoDOM.style.display = tecladoDOM.style.display === 'flex' ? 'none' : 'flex';
    });
    document.getElementById('btn-cerrar-teclado').addEventListener('click', () => {
        tecladoDOM.style.display = 'none';
    });

    const teclas = document.querySelectorAll('.vialibre-tecla:not(#btn-cerrar-teclado)');
    teclas.forEach(tecla => {
        tecla.addEventListener('click', (e) => {
            e.preventDefault();

            const char = e.target.getAttribute('data-key') || e.target.innerText;
            const elementoTexto = esEntradaTexto(ultimoElementoEnfocado) ? ultimoElementoEnfocado : document.activeElement;

            if (!esEntradaTexto(elementoTexto)) return;

            if (char === 'Backspace') {
                borrarTextoEnElemento(elementoTexto);
            } else if (char === 'Shift') {
                mayusculasActivadas = !mayusculasActivadas;
                tecla.classList.toggle('activo', mayusculasActivadas);
            } else if (char === 'Tab') {
                dispatchKeyboardEvent(elementoTexto, 'Tab');
            } else if (char === 'Enter') {
                enviarEnter(elementoTexto);
            } else {
                let textoParaInsertar = char;
                if (textoParaInsertar.length === 1 && /[A-ZÑ]/.test(textoParaInsertar)) {
                    textoParaInsertar = mayusculasActivadas ? textoParaInsertar : textoParaInsertar.toLowerCase();
                }
                insertarTextoEnElemento(elementoTexto, textoParaInsertar);
            }
        });
    });

    tecladoDOM.addEventListener('mousedown', (e) => e.preventDefault());

    const cursor = document.createElement('div');
    cursor.id = 'vialibre-cursor';
    document.body.appendChild(cursor);

    const iframe = document.createElement('iframe');
    iframe.id = 'vialibre-tracker-iframe';
    iframe.src = chrome.runtime.getURL("tracker.html");
    iframe.allow = "camera; autoplay";
    iframe.style.position = "fixed";
    iframe.style.width = "1px"; iframe.style.height = "1px"; iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none"; iframe.style.zIndex = "-9999";
    document.body.appendChild(iframe);

    const burbuja = document.createElement('div');
    burbuja.id = 'vialibre-burbuja';
    burbuja.innerHTML = '<span>V</span>';
    document.body.appendChild(burbuja);
    burbuja.style.display = 'none';

    document.getElementById('btn-minimizar').addEventListener('click', () => {
        panel.style.display = 'none';
        burbuja.style.display = 'flex';
    });

    burbuja.addEventListener('click', () => {
        burbuja.style.display = 'none';
        panel.style.display = 'flex';
    });

    const btnToggle = document.getElementById('btn-toggle-gestos');
    btnToggle.addEventListener('click', () => {
        gestosActivos = !gestosActivos;
        btnToggle.textContent = gestosActivos ? 'ON' : 'OFF';
        btnToggle.classList.toggle('gestos-off', !gestosActivos);
    });

    let temporizadorRescate = null;
    let estaRescatando = false;
    const btnToggleCache = document.getElementById('btn-toggle-gestos');

    setInterval(() => {
        if (gestosActivos) return;

        const elementoBajoCursor = document.elementFromPoint(targetX, targetY);
        const sobreBotonOff = elementoBajoCursor && (elementoBajoCursor.id === 'btn-toggle-gestos' || elementoBajoCursor.closest('#btn-toggle-gestos'));

        if (sobreBotonOff) {
            if (!estaRescatando) {
                estaRescatando = true;
                btnToggleCache.style.transform = "scale(1.15)";
                btnToggleCache.style.boxShadow = "0 0 15px rgba(0, 230, 118, 0.6)";
                
                temporizadorRescate = setTimeout(() => {
                    btnToggleCache.click();
                    estaRescatando = false;
                    btnToggleCache.style.transform = "";
                    btnToggleCache.style.boxShadow = "";
                }, 1500);
            }
        } else {
            if (estaRescatando) {
                clearTimeout(temporizadorRescate);
                estaRescatando = false;
                btnToggleCache.style.transform = "";
                btnToggleCache.style.boxShadow = "";
            }
        }
    }, 150);

    const backdropConfig = document.createElement('div');
    backdropConfig.id = 'vialibre-modal-backdrop';
    document.body.appendChild(backdropConfig);

    const modalConfig = document.createElement('div');
    modalConfig.id = 'vialibre-modal-config';
    modalConfig.innerHTML = `
        <div class="vialibre-config-header">
            <h3>Configuracion</h3>
            <button id="btn-cerrar-config" class="vialibre-config-cerrar">&times;</button>
        </div>
        <div class="vialibre-config-cuerpo">
            <div class="vialibre-config-grupo">
                <label>Color del cursor</label>
                <div class="vialibre-color-opciones" id="vialibre-color-picker">
                    ${['#00b4d8','#e91e63','#ff9800','#9c27b0','#4caf50','#f44336','#ffffff','#333333'].map(c =>
                        `<div class="vialibre-color-muestra${c === '#00b4d8' ? ' activo' : ''}" data-color="${c}" style="background:${c};${c === '#ffffff' ? 'border:1px solid rgba(255,255,255,0.2);' : ''}"></div>`
                    ).join('')}
                </div>
            </div>
            <div class="vialibre-config-grupo">
                <label>Tamano del cursor: <span id="valor-tamano-cursor">24px</span></label>
                <input type="range" id="range-tamano-cursor" min="16" max="48" value="24">
            </div>
            <div class="vialibre-config-grupo">
                <label>Tamano del menu: <span id="valor-tamano-menu">1.0x</span></label>
                <input type="range" id="range-tamano-menu" min="0.7" max="2.5" step="0.1" value="1.0">
            </div>
            <div class="vialibre-config-grupo">
                <label>Sensibilidad del cursor: <span id="valor-sensibilidad">0.08</span></label>
                <input type="range" id="range-sensibilidad" min="0.02" max="0.25" step="0.01" value="0.08">
            </div>
            <div class="vialibre-config-grupo">
                <label>Transparencia del teclado: <span id="valor-transparencia-teclado">92%</span></label>
                <input type="range" id="range-transparencia-teclado" min="0.10" max="1.00" step="0.02" value="0.92">
            </div>
            <div class="vialibre-config-grupo">
                <label>Voz para lectura</label>
                <select id="select-voz-lectura" style="width:100%; padding:6px 10px; border-radius:8px; border:1px solid #00b4d8; background:#0d1b2a; color:#fff; font-size:13px;">
                    <option value="">Cargando voces...</option>
                </select>
            </div>
            <div class="vialibre-config-grupo">
                <label>Velocidad de voz: <span id="valor-velocidad-voz">1.0x</span></label>
                <input type="range" id="range-velocidad-voz" min="0.5" max="2.0" step="0.1" value="1.0">
            </div>
        </div>
        <div class="vialibre-config-footer">
            <button id="btn-guardar-config">Guardar</button>
        </div>
    `;
    document.body.appendChild(modalConfig);

    const cerrarModal = () => {
        backdropConfig.style.display = 'none';
        modalConfig.style.display = 'none';
    };

    document.getElementById('btn-configuracion').addEventListener('click', () => {
        document.getElementById('range-tamano-cursor').value = configViaLibre.cursorSize;
        document.getElementById('valor-tamano-cursor').textContent = configViaLibre.cursorSize + 'px';
        document.getElementById('range-tamano-menu').value = configViaLibre.panelScale;
        document.getElementById('valor-tamano-menu').textContent = configViaLibre.panelScale.toFixed(1) + 'x';
        document.getElementById('range-sensibilidad').value = configViaLibre.sensibilidadMovimiento;
        document.getElementById('valor-sensibilidad').textContent = configViaLibre.sensibilidadMovimiento.toFixed(2);
        document.getElementById('range-transparencia-teclado').value = configViaLibre.tecladoOpacity;
        document.getElementById('valor-transparencia-teclado').textContent = Math.round(configViaLibre.tecladoOpacity * 100) + '%';
        selectVoz.value = configViaLibre.vozSeleccionada || '';
        document.getElementById('range-velocidad-voz').value = configViaLibre.velocidadVoz;
        document.getElementById('valor-velocidad-voz').textContent = configViaLibre.velocidadVoz.toFixed(1) + 'x';
        document.querySelectorAll('#vialibre-color-picker .vialibre-color-muestra').forEach(el => {
            el.classList.toggle('activo', el.dataset.color === configViaLibre.cursorColor);
        });
        backdropConfig.style.display = 'block';
        modalConfig.style.display = 'block';
    });

    document.getElementById('btn-cerrar-config').addEventListener('click', cerrarModal);
    backdropConfig.addEventListener('click', cerrarModal);

    document.querySelectorAll('#vialibre-color-picker .vialibre-color-muestra').forEach(el => {
        el.addEventListener('click', () => {
            document.querySelectorAll('#vialibre-color-picker .vialibre-color-muestra').forEach(b => b.classList.remove('activo'));
            el.classList.add('activo');
            configViaLibre.cursorColor = el.dataset.color;
            const cursor = document.getElementById('vialibre-cursor');
            if (cursor) aplicarConfigCursor(cursor);
        });
    });

    document.getElementById('range-tamano-cursor').addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        document.getElementById('valor-tamano-cursor').textContent = val + 'px';
        configViaLibre.cursorSize = val;
        const cursor = document.getElementById('vialibre-cursor');
        if (cursor) aplicarConfigCursor(cursor);
    });

    document.getElementById('range-tamano-menu').addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        document.getElementById('valor-tamano-menu').textContent = val.toFixed(1) + 'x';
        configViaLibre.panelScale = val;
        document.body.style.setProperty('--panel-scale', val);
    });

    document.getElementById('range-sensibilidad').addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        document.getElementById('valor-sensibilidad').textContent = val.toFixed(2);
        configViaLibre.sensibilidadMovimiento = val;
    });

    document.getElementById('range-transparencia-teclado').addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        document.getElementById('valor-transparencia-teclado').textContent = Math.round(val * 100) + '%';
        configViaLibre.tecladoOpacity = val;
        const teclado = document.getElementById('vialibre-teclado-virtual');
        if (teclado) teclado.style.setProperty('--kb-opacity', val);
    });

    document.getElementById('btn-guardar-config').addEventListener('click', () => {
        guardarConfiguracion();
        cerrarModal();
    });

    cargarConfiguracion();

    // ─── SPEECH SYNTHESIS ────────────────────────────────────────────────
    const synth = window.speechSynthesis;

    // ─── CARGAR VOCES DISPONIBLES ────────────────────────────────────────
    const selectVoz = document.getElementById('select-voz-lectura');
    const rangeVelocidad = document.getElementById('range-velocidad-voz');

    function cargarVoces() {
        const voces = synth.getVoices();
        const vocesES = voces.filter(v => v.lang.startsWith('es'));
        const todas = vocesES.length > 0 ? vocesES : voces;

        selectVoz.innerHTML = '';
        todas.forEach(vox => {
            const opt = document.createElement('option');
            opt.value = vox.voiceURI;
            opt.textContent = `${vox.name} (${vox.lang})`;
            selectVoz.appendChild(opt);
        });

        if (configViaLibre.vozSeleccionada && selectVoz.querySelector(`option[value="${configViaLibre.vozSeleccionada}"]`)) {
            selectVoz.value = configViaLibre.vozSeleccionada;
        } else {
            const vozGoogle = todas.find(v => v.name.includes('Google') && v.lang.startsWith('es'));
            const vozDefault = todas.find(v => v.default);
            if (vozGoogle) selectVoz.value = vozGoogle.voiceURI;
            else if (vozDefault) selectVoz.value = vozDefault.voiceURI;
            configViaLibre.vozSeleccionada = selectVoz.value;
        }

        rangeVelocidad.value = configViaLibre.velocidadVoz;
        document.getElementById('valor-velocidad-voz').textContent = configViaLibre.velocidadVoz.toFixed(1) + 'x';
    }

    cargarVoces();
    if (synth.onvoiceschanged !== undefined) {
        synth.onvoiceschanged = cargarVoces;
    }

    selectVoz.addEventListener('change', () => {
        configViaLibre.vozSeleccionada = selectVoz.value;
    });

    rangeVelocidad.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        document.getElementById('valor-velocidad-voz').textContent = val.toFixed(1) + 'x';
        configViaLibre.velocidadVoz = val;
    });

    const btnVoz = document.getElementById('btn-voz');

    const cajaVozContent = document.createElement('div');
    cajaVozContent.style.cssText = `
        position: fixed; top: 90px; left: 50%; transform: translateX(-50%);
        background: rgba(13, 27, 42, 0.95); backdrop-filter: blur(10px);
        color: #fff; padding: 12px 24px; border-radius: 20px; border: 1px solid #00b4d8;
        font-family: Arial, sans-serif; font-size: 14px; font-weight: bold;
        box-shadow: 0 4px 20px rgba(0, 180, 216, 0.4); display: none; z-index: 9999999;
    `;
    document.body.appendChild(cajaVozContent);

    if (reconocimientoVoz) {
        reconocimientoVoz.onresult = (event) => {
            const transcripcion = event.results[0][0].transcript;
            cajaVozContent.innerHTML = `Entendido: <span style="color:#00e676;">"${transcripcion}"</span>`;

            const elementoTexto = esEntradaTexto(ultimoElementoEnfocado) ? ultimoElementoEnfocado : document.activeElement;
            if (esEntradaTexto(elementoTexto)) {
                insertarTextoEnElemento(elementoTexto, transcripcion + " ");
            }
        };

        reconocimientoVoz.onend = () => {
            escuchandoVoz = false;
            btnVoz.style.color = "";
            btnVoz.style.background = "";

            setTimeout(() => {
                if (!escuchandoVoz) cajaVozContent.style.display = 'none';
            }, 2000);
        };

        reconocimientoVoz.onerror = (event) => {
            console.error("Error de voz:", event.error);
            escuchandoVoz = false;
            btnVoz.style.color = "#ff5252";
            btnVoz.style.background = "rgba(255, 82, 82, 0.2)";

            if (event.error === 'not-allowed') {
                cajaVozContent.innerHTML = `⚠️ Permiso denegado. Por favor, permite el acceso al micrófono en el navegador.`;
            } else if (event.error === 'no-speech') {
                cajaVozContent.innerHTML = `⚠️ No se escuchó nada. Haz clic e intenta de nuevo.`;
            } else {
                cajaVozContent.innerHTML = `⚠️ Error inesperado: ${event.error}`;
            }

            setTimeout(() => {
                if (!escuchandoVoz) {
                    cajaVozContent.style.display = 'none';
                    btnVoz.style.color = ""; 
                    btnVoz.style.background = "";
                }
            }, 3500);
        };

        btnVoz.addEventListener('click', () => {
            if (escuchandoVoz) {
                reconocimientoVoz.stop();
            } else {
                try {
                    reconocimientoVoz.start();
                    escuchandoVoz = true;
                    btnVoz.style.color = "#00e676";
                    btnVoz.style.background = "rgba(0, 230, 118, 0.2)";

                    cajaVozContent.style.display = 'block';
                    cajaVozContent.innerHTML = "Escuchando... (Habla ahora)";
                } catch (e) {
                    console.log("El microfono ya estaba iniciandose");
                }
            }
        });
    } else {
        btnVoz.style.opacity = "0.3";
        btnVoz.title = "Navegador no compatible con dictado de voz";
    }

    // ─── MODO LECTURA (POINT-AND-READ) ─────────────────────────────────
    const btnLeer = document.getElementById('btn-leer');
    let modoLecturaActivo = false;

    function desactivarModoLectura() {
        if (!modoLecturaActivo) return;
        modoLecturaActivo = false;
        btnLeer.style.removeProperty('color');
        btnLeer.style.removeProperty('background');
        document.body.style.cursor = '';
        synth.cancel();
    }

    btnLeer.addEventListener('click', (e) => {
        e.stopPropagation();
        modoLecturaActivo = !modoLecturaActivo;

        if (modoLecturaActivo) {
            btnLeer.style.setProperty('color', '#00e676', 'important');
            btnLeer.style.setProperty('background', 'rgba(0, 230, 118, 0.2)', 'important');
            document.body.style.cursor = 'help';
        } else {
            btnLeer.style.removeProperty('color');
            btnLeer.style.removeProperty('background');
            document.body.style.cursor = '';
            synth.cancel();
        }
    });

    document.addEventListener('click', (e) => {
        if (!modoLecturaActivo) return;
        if (panel.contains(e.target) || e.target.closest('#vialibre-panel-flotante')) return;

        e.preventDefault();
        e.stopPropagation();

        const texto = (e.target.innerText || e.target.textContent || '').trim();
        if (!texto) return;

        synth.cancel();

        const utter = new SpeechSynthesisUtterance(texto);
        utter.lang = 'es-ES';
        utter.rate = configViaLibre.velocidadVoz;

        const voces = synth.getVoices();
        const vozElegida = voces.find(v => v.voiceURI === configViaLibre.vozSeleccionada);
        if (vozElegida) utter.voice = vozElegida;

        const originalBg = e.target.style.backgroundColor;
        e.target.style.transition = 'background-color 0.3s';
        e.target.style.backgroundColor = 'rgba(0, 180, 216, 0.3)';

        utter.onend = () => {
            e.target.style.backgroundColor = originalBg;
        };

        synth.speak(utter);
    }, true);

}

// ─── ALERTA DE BAJA ILUMINACION ────────────────────────────────────────
function mostrarAlertaIluminacion() {
    let alerta = document.getElementById('vialibre-alerta-luz');
    if (!alerta) {
        alerta = document.createElement('div');
        alerta.id = 'vialibre-alerta-luz';
        alerta.innerHTML = `
            <div class="vialibre-alerta-icono">⚠️</div>
            <div class="vialibre-alerta-texto">
                <strong>Poca luz detectada</strong>
                <p>La cámara no puede encontrar tu rostro. Asegúrate de tener buena iluminación para que el seguimiento funcione correctamente.</p>
            </div>
            <button id="btn-cerrar-alerta-luz">Entendido</button>
        `;
        document.body.appendChild(alerta);
        document.getElementById('btn-cerrar-alerta-luz').addEventListener('click', () => {
            alerta.classList.add('vialibre-alerta-oculta');
            setTimeout(() => { alerta.style.display = 'none'; }, 300);
        });
    }
    alerta.style.display = 'flex';
    alerta.classList.remove('vialibre-alerta-oculta');
}

function ocultarAlertaIluminacion() {
    const alerta = document.getElementById('vialibre-alerta-luz');
    if (alerta) {
        alerta.classList.add('vialibre-alerta-oculta');
        setTimeout(() => { alerta.style.display = 'none'; }, 300);
    }
}

let targetX = window.innerWidth / 2;
let targetY = window.innerHeight / 2;
let currentX = window.innerWidth / 2;
let currentY = window.innerHeight / 2;

let cursorElementCache = null;
function getCursor() {
    if (!cursorElementCache || !cursorElementCache.isConnected) {
        cursorElementCache = document.getElementById('vialibre-cursor');
    }
    return cursorElementCache;
}

function animarCursorSuave() {
    const cursor = getCursor();
    if (cursor) {
        const fluidez = configViaLibre.sensibilidadMovimiento;
        let deltaX = targetX - currentX;
        let deltaY = targetY - currentY;
        
        currentX += deltaX * fluidez;
        currentY += deltaY * fluidez;
        
        cursor.style.transform = `translate(${currentX - configViaLibre.cursorSize / 2}px, ${currentY - configViaLibre.cursorSize / 2}px)`;
    }
    requestAnimationFrame(animarCursorSuave);
}
animarCursorSuave();

function mapearCoordenada(valor, minCrudo, maxCrudo) {
    if (maxCrudo === minCrudo) return 0.5; 
    let amplitud = maxCrudo - minCrudo;
    let margen = amplitud * 0.10; 
    let minReal = minCrudo + margen;
    let maxReal = maxCrudo - margen;
    let amplitudReal = maxReal - minReal;
    if (amplitudReal <= 0) return 0.5; 
    let valorMap = (valor - minReal) / amplitudReal;
    return Math.max(0, Math.min(1, valorMap));
}

window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data) return;
    const cursor = getCursor();

    if (data.tipo === "VIALIBRE_COORDENADAS_AVANZADAS") {
        if (cursor) cursor.style.display = 'block';

        let xMap = mapearCoordenada(data.nx, data.calibXmin, data.calibXmax);
        let yMap = mapearCoordenada(data.ny, data.calibYmin, data.calibYmax);

        targetX = (1 - xMap) * window.innerWidth;
        targetY = yMap * window.innerHeight;
    }
    else if (data.tipo === "VIALIBRE_SIN_ROSTRO") {
        mostrarAlertaIluminacion();
    }
    else if (data.tipo === "VIALIBRE_ROSTRO_RECUPERADO") {
        ocultarAlertaIluminacion();
    }
    else if (data.tipo === "VIALIBRE_ACCION") {
        if (!gestosActivos) return;

        if (cursor) cursor.style.display = 'none';

        const elementoBajoCursor = document.elementFromPoint(targetX, targetY);

        if (data.accion === "clic_izquierdo" && elementoBajoCursor) {

            let elementoFinal = elementoBajoCursor;

            if (elementoFinal.tagName === 'INPUT' && elementoFinal.type === 'range') {
                const rect = elementoFinal.getBoundingClientRect();
                const porcentaje = Math.max(0, Math.min(1, (targetX - rect.left) / rect.width));
                const min = parseFloat(elementoFinal.min) || 0;
                const max = parseFloat(elementoFinal.max) || 100;
                const step = parseFloat(elementoFinal.step) || 1;
                let valor = min + porcentaje * (max - min);
                valor = Math.round(valor / step) * step;
                valor = Math.max(min, Math.min(max, valor));
                elementoFinal.value = valor;
                elementoFinal.dispatchEvent(new Event('input', { bubbles: true }));
            } else if (elementoFinal.tagName === 'SELECT') {
                elementoFinal.size = elementoFinal.options.length > 5 ? 5 : elementoFinal.options.length;
                elementoFinal.style.position = 'relative';
                elementoFinal.style.zIndex = '1000025';
                const closeHandler = (ev) => {
                    if (!elementoFinal.contains(ev.target)) {
                        elementoFinal.size = 1;
                        elementoFinal.style.zIndex = '';
                        document.removeEventListener('click', closeHandler);
                    }
                };
                setTimeout(() => document.addEventListener('click', closeHandler), 100);
            } else {
                const modalConfig = document.getElementById('vialibre-modal-config');
                if (!modalConfig || modalConfig.style.display !== 'block') {
                    const botones = document.querySelectorAll('.vialibre-boton, .vialibre-tecla, .vialibre-btn-filtro');
                    let distMin = 60;
                    botones.forEach(btn => {
                        const rect = btn.getBoundingClientRect();
                        const centroX = rect.left + rect.width / 2;
                        const centroY = rect.top + rect.height / 2;
                        const d = Math.sqrt(Math.pow(targetX - centroX, 2) + Math.pow(targetY - centroY, 2));
                        if (d < distMin) {
                            elementoFinal = btn;
                            distMin = d;
                        }
                    });
                }

                const clickOpts = { bubbles: true, cancelable: true, clientX: targetX, clientY: targetY };
                elementoFinal.dispatchEvent(new MouseEvent('mousedown', clickOpts));
                elementoFinal.dispatchEvent(new MouseEvent('mouseup', clickOpts));
                elementoFinal.click();
            }
            
            if (cursor) {
                cursor.style.boxShadow = "0 0 30px rgba(0, 230, 118, 0.8), inset 0 0 12px rgba(0, 230, 118, 0.3)";
                cursor.style.borderColor = "#00e676";
                setTimeout(() => { cursor.style.boxShadow = ""; cursor.style.borderColor = ""; }, 300);
            }
        }
        else if (data.accion === "clic_derecho" && elementoBajoCursor) {
            elementoBajoCursor.dispatchEvent(new MouseEvent('contextmenu', { 
                bubbles: true, cancelable: true, clientX: targetX, clientY: targetY 
            }));
            
            if (cursor) {
                cursor.style.boxShadow = "0 0 30px rgba(255, 82, 82, 0.8), inset 0 0 12px rgba(255, 82, 82, 0.3)";
                cursor.style.borderColor = "#ff5252";
                setTimeout(() => { cursor.style.boxShadow = ""; cursor.style.borderColor = ""; }, 300);
            }
        }
        else if (data.accion === "scroll_abajo") {
            let el = document.elementFromPoint(targetX, targetY);
            let hizoScroll = false;
            
            while (el && el !== document.body && el !== document.documentElement) {
                const style = window.getComputedStyle(el);
                const isScrollable = (style.overflowY === 'auto' || style.overflowY === 'scroll');
                
                if (isScrollable && el.scrollHeight > el.clientHeight) {
                    el.scrollBy({ top: 400, behavior: 'smooth' });
                    hizoScroll = true;
                    break;
                }
                el = el.parentElement;
            }
            if (!hizoScroll) {
                window.scrollBy({ top: 400, behavior: 'smooth' });
            }
        }
        else if (data.accion === "scroll_arriba") {
            let el = document.elementFromPoint(targetX, targetY);
            let hizoScroll = false;
            
            while (el && el !== document.body && el !== document.documentElement) {
                const style = window.getComputedStyle(el);
                const isScrollable = (style.overflowY === 'auto' || style.overflowY === 'scroll');
                
                if (isScrollable && el.scrollHeight > el.clientHeight) {
                    el.scrollBy({ top: -400, behavior: 'smooth' });
                    hizoScroll = true;
                    break;
                }
                el = el.parentElement;
            }
            if (!hizoScroll) {
                window.scrollBy({ top: -400, behavior: 'smooth' });
            }
        }

        if (cursor) cursor.style.display = 'block';
    }
});