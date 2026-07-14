chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({ id: "recalibrar", title: "Recalibrar", contexts: ["action"] });
    chrome.contextMenus.create({ id: "activar", title: "Activar ViaLibre", contexts: ["action"] });
    chrome.contextMenus.create({ id: "desactivar", title: "Desactivar ViaLibre", contexts: ["action"] });
});

chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "actualizarBadge") {
        actualizarInterfazIcono(request.estado);
    }
});

chrome.action.onClicked.addListener((tab) => {
    chrome.storage.local.get("perfilViaLibre", (data) => {
        if (!data.perfilViaLibre || data.perfilViaLibre.estado !== "completado") {
            chrome.tabs.create({ url: 'index.html' });
        }
    });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "recalibrar") {
        chrome.tabs.create({ url: 'index.html' });
    } else if (info.menuItemId === "activar") {
        setEstado(true);
    } else if (info.menuItemId === "desactivar") {
        setEstado(false);
    }
});

function setEstado(nuevoEstado) {
    chrome.storage.local.get("perfilViaLibre", (data) => {
        if (data.perfilViaLibre) {
            data.perfilViaLibre.activo = nuevoEstado;
            chrome.storage.local.set({ perfilViaLibre: data.perfilViaLibre }, () => {
                actualizarInterfazIcono(nuevoEstado);
            });
        }
    });
}

function actualizarInterfazIcono(activo) {
    const texto = activo ? "ON" : "OFF";
    const color = activo ? "#00e676" : "#ff5252";
    
    chrome.action.setBadgeText({ text: texto });
    chrome.action.setBadgeBackgroundColor({ color: color });
}