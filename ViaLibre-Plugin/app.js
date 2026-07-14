import { FaceLandmarker, FilesetResolver } from "./libs/vision.js";

const video = document.getElementById('webcam');
video.muted = true;
const canvas = document.getElementById('output_canvas');
const ctx = canvas.getContext('2d');
const btnSiguiente = document.getElementById('btn-siguiente');
const mensajeCamara = document.getElementById('mensaje-camara');
const marcoCamara = document.getElementById('marco-camara');
const checkExito = document.getElementById('check-exito');

let camaraEncendida = false;
let faceLandmarker;
let lastVideoTime = -1;
let ultimosResultados = null;
let gestoDetectadoReciente = false;

let completadoLadoA = false; 
let completadoLadoB = false;

let peakBrowInnerUp = 0;
let umbralBrowInnerUp = 0.45;

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let reconocimientoVoz;
let microfonoActivo = false;

if (SpeechRecognition) {
    reconocimientoVoz = new SpeechRecognition();
    reconocimientoVoz.lang = 'es-ES';
    reconocimientoVoz.continuous = true; 
    reconocimientoVoz.interimResults = true;

    reconocimientoVoz.onresult = (event) => {
        const transcripcion = event.results[event.results.length - 1][0].transcript.toLowerCase().trim();
        document.getElementById('texto-voz').innerText = transcripcion;

        const textoLimpio = transcripcion.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

        if (textoLimpio.includes('activar el control por voz') && !gestoDetectadoReciente) {
            mostrarExitoVisual();
        }
    }
}

const pasosCalibracion = [
    { texto: "Paso 1: Coloque su rostro en el centro del recuadro", progreso: "10%", tipo: "centro" },
    { texto: "Paso 2: Mueva la cabeza un poco hacia la Izquierda y luego a la Derecha", progreso: "25%", tipo: "cabeza_x" },
    { texto: "Paso 3: Mueva la cabeza un poco hacia Arriba y luego hacia Abajo", progreso: "40%", tipo: "cabeza_y" },
    { texto: "Paso 4: Cierre SOLO el ojo IZQUIERDO (Guiño)", progreso: "55%", tipo: "gesto", blendshape: "eyeBlinkLeft" },
    { texto: "Paso 5: Cierre SOLO el ojo DERECHO (Guiño)", progreso: "70%", tipo: "gesto", blendshape: "eyeBlinkRight" },
    { texto: "Paso 6: Abra la boca exageradamente", progreso: "80%", tipo: "gesto", blendshape: "jawOpen" },
    { texto: "Paso 7: Levante las CEJAS para calibrar el scroll hacia arriba", progreso: "88%", tipo: "gesto", blendshape: "browInnerUp" },
    { texto: "Paso 8: Prueba de Micrófono. Diga la siguiente oracion 'activar el control por voz'", progreso: "95%", tipo: "voz" },
    { texto: "¡Calibración completada con éxito!", progreso: "100%", tipo: "fin" }
];

let pasoActual = 0;

async function cargarModeloIA() {
    try {
        const filesetResolver = await FilesetResolver.forVisionTasks(chrome.runtime.getURL("libs/wasm"));
        
        faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
            baseOptions: {
                modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
                delegate: "GPU"
            },
            outputFaceBlendshapes: true,
            runningMode: "VIDEO",
            numFaces: 1
        });
    } catch (error) {
        console.error("Error al cargar MediaPipe:", error);
    }
}
cargarModeloIA();

function resetearEstadoPuntos() {
    completadoLadoA = false;
    completadoLadoB = false;
    peakBrowInnerUp = 0;
    const puntos = document.querySelectorAll('.punto-guia');
    puntos.forEach(punto => {
        punto.style.backgroundColor = '#00b4d8';
    });
}

function avanzarPaso() {
    pasoActual++;
    resetearEstadoPuntos();

    if (pasoActual < pasosCalibracion.length) {
        const paso = pasosCalibracion[pasoActual];
        document.getElementById('instruccion-paso').innerText = paso.texto;
        document.getElementById('barra-verde').style.width = paso.progreso;
        
        gestionarPuntosGuia(paso.tipo);

        if (paso.tipo === "voz") {
            document.getElementById('caja-voz').style.display = 'block';
            if (reconocimientoVoz && !microfonoActivo) {
                try {
                    reconocimientoVoz.start();
                    microfonoActivo = true;
                } catch(e) {console.log("Microfono ya iniciado"); }
            }
        } else {
            document.getElementById('caja-voz').style.display = 'none';
            if (reconocimientoVoz && microfonoActivo) {
                reconocimientoVoz.stop();
                microfonoActivo = false;
            }
        }
        
        if (pasoActual === pasosCalibracion.length - 1) {
            btnSiguiente.innerText = "Finalizar y Guardar";
        } else {
            btnSiguiente.innerText = "Omitir Paso";
        }
    } else {
        const datosCalibracion = {
            estado: "completado",
            fecha: new Date().toLocaleDateString(),
            activo: true
        };

        umbralBrowInnerUp = peakBrowInnerUp > 0.3 ? Math.max(0.35, peakBrowInnerUp * 0.65) : 0.45;
        const configGestos = {
            umbralBrowInnerUp: umbralBrowInnerUp
        };

        if (typeof chrome !== "undefined" && chrome.storage) {
            chrome.storage.local.set({ perfilViaLibre: datosCalibracion, configGestos: configGestos }, function() {
                chrome.runtime.sendMessage({ action: "actualizarBadge", estado: true });
                
                alert("¡Éxito! Calibración guardada. ViaLibre se ha activado.");
                window.close();
            });
        }

        else {
            localStorage.setItem('perfilViaLibre', JSON.stringify(datosCalibracion));
            localStorage.setItem('configGestos', JSON.stringify(configGestos));
            alert("¡Éxito! Calibración guardada localmente.");
            window.close();
        }
    }
}

function mostrarExitoVisual() {
    gestoDetectadoReciente = true;
    marcoCamara.classList.add('marco-exito');
    checkExito.classList.add('animar'); 

    setTimeout(() => {
        marcoCamara.classList.remove('marco-exito');
        checkExito.classList.remove('animar');
        gestoDetectadoReciente = false;
        
        avanzarPaso();
    }, 1500); 
}

function gestionarPuntosGuia(tipoPaso) {
    document.getElementById('punto-izq').style.display = tipoPaso === 'cabeza_x' ? 'block' : 'none';
    document.getElementById('punto-der').style.display = tipoPaso === 'cabeza_x' ? 'block' : 'none';
    document.getElementById('punto-arr').style.display = tipoPaso === 'cabeza_y' ? 'block' : 'none';
    document.getElementById('punto-aba').style.display = tipoPaso === 'cabeza_y' ? 'block' : 'none';
}

async function procesarYdibujarFrame() {
    if (video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        
        let startTimeMs = performance.now();
        
        if (faceLandmarker && lastVideoTime !== video.currentTime) {
            lastVideoTime = video.currentTime;
            ultimosResultados = faceLandmarker.detectForVideo(video, startTimeMs);
        }

        ctx.save();
        ctx.scale(-1, 1);
        ctx.translate(-canvas.width, 0);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        if (ultimosResultados && ultimosResultados.faceLandmarks.length > 0) {
            const landmarks = ultimosResultados.faceLandmarks[0];

            const nariz = landmarks[1];
            ctx.fillStyle = "#00b4d8";
            ctx.beginPath();
            ctx.arc(nariz.x * canvas.width, nariz.y * canvas.height, 8, 0, 2 * Math.PI);
            ctx.fill();

            const paso = pasosCalibracion[pasoActual];
            
            if (paso && !gestoDetectadoReciente) {

                if (paso.tipo === "centro" && video.currentTime > 2.0) {
                    if (nariz.x > 0.35 && nariz.x < 0.65 && nariz.y > 0.35 && nariz.y < 0.65) {
                        mostrarExitoVisual();
                    }
                }

                else if (paso.tipo === "gesto" && ultimosResultados.faceBlendshapes.length > 0) {
                    const blendshapes = ultimosResultados.faceBlendshapes[0].categories;
                    const gestoInfo = blendshapes.find(c => c.categoryName === paso.blendshape);
                    
                    if (gestoInfo && gestoInfo.score > 0.5) {
                        let gestoValido = true;
                        
                        if (paso.blendshape === "eyeBlinkLeft") {
                            const ojoDerecho = blendshapes.find(c => c.categoryName === "eyeBlinkRight");
                            if (ojoDerecho && ojoDerecho.score > 0.25) gestoValido = false;
                        } else if (paso.blendshape === "eyeBlinkRight") {
                            const ojoIzquierdo = blendshapes.find(c => c.categoryName === "eyeBlinkLeft");
                            if (ojoIzquierdo && ojoIzquierdo.score > 0.25) gestoValido = false;
                        } else if (paso.blendshape === "browInnerUp") {
                            if (gestoInfo.score > peakBrowInnerUp) {
                                peakBrowInnerUp = gestoInfo.score;
                            }
                        }

                        if (gestoValido && paso.blendshape !== "browInnerUp") mostrarExitoVisual();
                    } else if (paso.blendshape === "browInnerUp" && peakBrowInnerUp > 0.3) {
                        mostrarExitoVisual();
                    }
                }

                else if (paso.tipo === "cabeza_x") {
                    const orejaIzq = landmarks[234];
                    const orejaDer = landmarks[454];
                    const anchoCara = Math.abs(orejaDer.x - orejaIzq.x);
                    const distanciaNarizIzq = Math.abs(nariz.x - orejaIzq.x);
                    const rotacionX = distanciaNarizIzq / anchoCara;
                    
                    if (rotacionX < 0.42) {
                        completadoLadoA = true;
                        document.getElementById('punto-izq').style.backgroundColor = '#00e676';
                    } 

                    else if (rotacionX > 0.58) {
                        completadoLadoB = true;
                        document.getElementById('punto-der').style.backgroundColor = '#00e676';
                    }

                    if (completadoLadoA && completadoLadoB) {
                        mostrarExitoVisual();
                    }
                }

                else if (paso.tipo === "cabeza_y") {
                    const frente = landmarks[10];
                    const menton = landmarks[152];
                    const altoCara = Math.abs(menton.y - frente.y);
                    const distanciaNarizFrente = Math.abs(nariz.y - frente.y);
                    const rotacionY = distanciaNarizFrente / altoCara;
                    
                    if (rotacionY < 0.42) {
                        completadoLadoA = true;
                        document.getElementById('punto-arr').style.backgroundColor = '#00e676';
                    } 

                    else if (rotacionY > 0.58) {
                        completadoLadoB = true;
                        document.getElementById('punto-aba').style.backgroundColor = '#00e676';
                    }

                    if (completadoLadoA && completadoLadoB) {
                        mostrarExitoVisual();
                    }
                }
            }
        }
        ctx.restore();
    }
    requestAnimationFrame(procesarYdibujarFrame);
}

btnSiguiente.addEventListener('click', async () => {
    if (!camaraEncendida) {
        btnSiguiente.innerText = "Conectando...";
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            video.srcObject = stream;
            video.onloadeddata = () => {
                mensajeCamara.style.display = "none";
                procesarYdibujarFrame();
                camaraEncendida = true;
                btnSiguiente.innerText = "Siguiente Paso";
            };
        } catch (error) {
            alert("Permite el acceso a la cámara para continuar.");
            btnSiguiente.innerText = "Reintentar";
        }
    } else {
        if (!gestoDetectadoReciente && pasoActual < pasosCalibracion.length) {
            avanzarPaso();
        }
    }
});