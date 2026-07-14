import { FaceLandmarker, FilesetResolver } from "../libs/vision.js";

const video1 = document.getElementById('webcam');
const video2 = document.createElement('video');
video2.id = 'webcam2';
video2.autoplay = true;
document.body.appendChild(video2);

let faceLandmarker1;
let faceLandmarker2; 
let lastVideoTime1 = -1;
let lastVideoTime2 = -1;
let camara1Activada = false;
let camara2Activada = false;

let ultimoClic = 0;
const TIEMPO_ESPERA = 800;

let umbralBrowInnerUp = 0.45;
chrome.storage.local.get('configGestos', (data) => {
    if (data.configGestos && data.configGestos.umbralBrowInnerUp) {
        umbralBrowInnerUp = data.configGestos.umbralBrowInnerUp;
    }
});

// Deteccion de baja iluminacion (sin rostro por varios segundos)
let framesSinRostro = 0;
const FRAMES_SIN_ROSTRO_ALERTA = 150;
let alertaIluminacionEnviada = false;

let lastTimestamp1 = 0;
let lastTimestamp2 = 0;

let ultimoTiempoDeteccion = 0;
let intervaloDeteccion = 33;

async function iniciarIA() {
    try {
        const filesetResolver = await FilesetResolver.forVisionTasks(chrome.runtime.getURL("libs/wasm"));
        const opcionesIA = {
            baseOptions: {
                modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
                delegate: "GPU"
            },
            outputFaceBlendshapes: true, runningMode: "VIDEO", numFaces: 1
        };

        faceLandmarker1 = await FaceLandmarker.createFromOptions(filesetResolver, opcionesIA);
        faceLandmarker2 = await FaceLandmarker.createFromOptions(filesetResolver, opcionesIA);

        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(device => device.kind === 'videoinput');

        if (videoDevices.length === 0) throw new Error("No se detectaron cámaras.");

        try {
            const stream1 = await navigator.mediaDevices.getUserMedia({ 
                video: { deviceId: { exact: videoDevices[0].deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } 
            });
            video1.srcObject = stream1;
            video1.onloadeddata = () => { video1.play().then(() => camara1Activada = true); };
        } catch (err1) { console.error("Error C1:", err1); }

        if (videoDevices.length > 1) {
            try {
                const stream2 = await navigator.mediaDevices.getUserMedia({ 
                    video: { deviceId: { exact: videoDevices[1].deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } 
                });
                video2.srcObject = stream2;
                video2.onloadeddata = () => { video2.play().then(() => camara2Activada = true); };
            } catch (err2) { console.error("Error C2:", err2); }
        }

        procesarFramesDuales();
    } catch (error) { console.error("ViaLibre Tracker Error:", error); }
}

function procesarFramesDuales() {
    if (!camara1Activada && !camara2Activada) {
        setTimeout(procesarFramesDuales, 33);
        return;
    }

    const ahoraLoop = performance.now();
    if (ahoraLoop - ultimoTiempoDeteccion < intervaloDeteccion) {
        setTimeout(procesarFramesDuales, Math.max(5, intervaloDeteccion - (ahoraLoop - ultimoTiempoDeteccion)));
        return;
    }

    let res1 = null;
    let res2 = null;
    let inicioDeteccion = ahoraLoop;

    try {
        if (camara1Activada && video1.currentTime !== lastVideoTime1) {
            lastVideoTime1 = video1.currentTime;
            let t1 = performance.now();
            if (t1 <= lastTimestamp1) t1 = lastTimestamp1 + 1; 
            lastTimestamp1 = t1;
            res1 = faceLandmarker1.detectForVideo(video1, t1);
        }
        
        const rostroEnCam1 = res1 && res1.faceLandmarks && res1.faceLandmarks.length > 0;
        if (!rostroEnCam1 && camara2Activada && video2.currentTime !== lastVideoTime2) {
            lastVideoTime2 = video2.currentTime;
            let t2 = performance.now();
            if (t2 <= lastTimestamp2) t2 = lastTimestamp2 + 1;
            lastTimestamp2 = t2;
            res2 = faceLandmarker2.detectForVideo(video2, t2);
        }

        if (res1 && res1.faceLandmarks && res1.faceLandmarks.length > 0) {
            let nariz = res1.faceLandmarks[0][1];

            const SENSIBILIDAD = 0.12;

            window.parent.postMessage({
                tipo: "VIALIBRE_COORDENADAS_AVANZADAS",
                nx: nariz.x, ny: nariz.y,
                calibXmin: 0.5 - SENSIBILIDAD, calibXmax: 0.5 + SENSIBILIDAD,
                calibYmin: 0.5 - SENSIBILIDAD, calibYmax: 0.5 + SENSIBILIDAD
            }, "*");
        }

        const rostroDetectado = (res1 && res1.faceLandmarks && res1.faceLandmarks.length > 0) ||
                               (res2 && res2.faceLandmarks && res2.faceLandmarks.length > 0);
        if (rostroDetectado) {
            framesSinRostro = 0;
            if (alertaIluminacionEnviada) {
                alertaIluminacionEnviada = false;
                window.parent.postMessage({ tipo: "VIALIBRE_ROSTRO_RECUPERADO" }, "*");
            }
        } else {
            framesSinRostro++;
            if (framesSinRostro >= FRAMES_SIN_ROSTRO_ALERTA && !alertaIluminacionEnviada) {
                alertaIluminacionEnviada = true;
                window.parent.postMessage({ tipo: "VIALIBRE_SIN_ROSTRO" }, "*");
            }
        }

        const ahora = performance.now();
        if (ahora - ultimoClic > TIEMPO_ESPERA) {
            const detectarGestos = (resultados) => {
                if (!resultados || !resultados.faceBlendshapes || !resultados.faceBlendshapes.length) {
                    return { izq: false, der: false, scroll: false, scrollArriba: false };
                }
                const gestos = resultados.faceBlendshapes[0].categories;
                const ojoIzq = gestos.find(g => g.categoryName === "eyeBlinkLeft")?.score || 0;
                const ojoDer = gestos.find(g => g.categoryName === "eyeBlinkRight")?.score || 0;
                const boca = gestos.find(g => g.categoryName === "jawOpen")?.score || 0;
                const cejas = gestos.find(g => g.categoryName === "browInnerUp")?.score || 0;

                const UMBRAL = 0.40;
                const DIFF = 0.18;
                const PARPADEO = 0.55;
                const BOCA = 0.18;

                const ambosCerrados = ojoIzq > PARPADEO && ojoDer > PARPADEO;
                let izq = false, der = false;

                if (!ambosCerrados) {
                    if (ojoIzq > UMBRAL && (ojoIzq - ojoDer) > DIFF) izq = true;
                    if (ojoDer > UMBRAL && (ojoDer - ojoIzq) > DIFF) der = true;
                }

                return { izq, der, scroll: boca > BOCA, scrollArriba: cejas > umbralBrowInnerUp };
            };

            const g1 = detectarGestos(res1);
            const g2 = detectarGestos(res2);
            const clicIzquierdo = g1.izq || g2.izq;
            const clicDerecho = g1.der || g2.der;
            const scrollAbajo = g1.scroll || g2.scroll;
            const scrollArriba = g1.scrollArriba || g2.scrollArriba;

            if (clicIzquierdo) {
                ultimoClic = ahora;
                window.parent.postMessage({ tipo: "VIALIBRE_ACCION", accion: "clic_izquierdo" }, "*");
            } 
            else if (clicDerecho) {
                ultimoClic = ahora;
                window.parent.postMessage({ tipo: "VIALIBRE_ACCION", accion: "clic_derecho" }, "*");
            } 
            else if (scrollAbajo) {
                ultimoClic = ahora - 400;
                window.parent.postMessage({ tipo: "VIALIBRE_ACCION", accion: "scroll_abajo" }, "*");
            }
            else if (scrollArriba) {
                ultimoClic = ahora - 400;
                window.parent.postMessage({ tipo: "VIALIBRE_ACCION", accion: "scroll_arriba" }, "*");
            } else {
                tiempoInicioIzq = 0;
                tiempoInicioDer = 0;
                tiempoInicioScroll = 0;
            }
        }
    } catch (e) {
        console.error("Crash recuperado en el tracker:", e);
    }

    const duracionDeteccion = performance.now() - inicioDeteccion;
    if (duracionDeteccion > 50) {
        intervaloDeteccion = Math.min(100, intervaloDeteccion + 5);
    } else if (duracionDeteccion < 25 && intervaloDeteccion > 33) {
        intervaloDeteccion = Math.max(33, intervaloDeteccion - 2);
    }
    ultimoTiempoDeteccion = performance.now();

    setTimeout(procesarFramesDuales, Math.max(5, intervaloDeteccion));
}

iniciarIA();