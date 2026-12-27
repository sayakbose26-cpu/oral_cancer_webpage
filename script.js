"use strict";

// Local Flask backend (run app.py first). Empty = demo mode.
const API_URL = "http://127.0.0.1:5000/predict";

const CLASS_NAMES = {
    Normal: "Normal",
    WDOSCC: "Well-differentiated OSCC",
    MDOSCC: "Moderately differentiated OSCC",
    PDOSCC: "Poorly differentiated OSCC"
};

const $ = (id) => document.getElementById(id);

// ---------- Storage ----------
const load = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
};
const save = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
};

let records = load("dm_history", []);   // shown in History
let notes = load("dm_notes", []);       // shown in Notifications
let scans = load("dm_scans", 0);

// Small DOM helper (textContent keeps file names and model text safe)
function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function emptyState(iconClass, message) {
    const box = el("div", "history-empty");
    const inner = el("div");
    inner.append(el("i", iconClass), el("p", "", message));
    box.append(inner);
    return box;
}

// ---------- Welcome screen ----------
$("enterBtn").addEventListener("click", () => $("welcome").classList.add("gone"));

// ---------- Side panels ----------
function setupPanel(openId, panelId, overlayId, closeId, onOpen) {
    const panel = $(panelId);
    const overlay = $(overlayId);
    // The navbar's backdrop-filter would trap fixed panels inside it
    document.body.append(overlay, panel);

    const toggle = (open) => {
        panel.classList.toggle("active", open);
        overlay.classList.toggle("active", open);
    };
    $(openId).addEventListener("click", () => { toggle(true); onOpen?.(); });
    $(closeId).addEventListener("click", () => toggle(false));
    overlay.addEventListener("click", () => toggle(false));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
}

setupPanel("profileBtn", "profilePanel", "profileOverlay", "profileClose");
setupPanel("notificationBtn", "notificationPanel", "notificationOverlay", "notificationClose",
    () => { $("notificationDot").style.display = "none"; });
$("notificationDot").style.display = "none";

// ---------- Navigation highlight ----------
const links = [...document.querySelectorAll(".nav-link")];
const sections = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);

function highlightNav() {
    let current = sections[0];
    sections.forEach((s) => { if (s.getBoundingClientRect().top <= 140) current = s; });
    links.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${current.id}`));
}
window.addEventListener("scroll", highlightNav, { passive: true });
highlightNav();

// ---------- Tissue atlas ----------
const atlasText = [
    "The tongue is one of the areas where a persistent sore, lump or unusual patch should be checked by a qualified professional.",
    "A sore or crusted area on the lip that does not heal within two weeks should be examined.",
    "Check the inner cheeks for white or red patches, thickening or rough areas that persist.",
    "Gum swelling, bleeding or a patch that does not settle should be seen by a dentist.",
    "The floor of the mouth is easy to miss. Lift your tongue and look for lumps or colour changes.",
    "A white patch that cannot be wiped away should be assessed. Only a professional can tell what it is."
];
const atlasCards = document.querySelectorAll(".atlas-card");

atlasCards.forEach((card) => card.addEventListener("click", () => {
    const i = Number(card.dataset.atlas);
    atlasCards.forEach((c) => c.classList.toggle("active", c === card));
    $("atlasCaption").textContent = atlasText[i];
    $("atlasCount").textContent = `0${i + 1} / 06`;
}));

// ---------- Image selection ----------
const input = $("tissueImage");
const detectBtn = $("detectButton");
const preview = $("uploadedTissue");
let file = null;
let imageData = "";
let lastResult = null;

input.addEventListener("change", () => {
    const chosen = input.files[0];
    if (!chosen) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(chosen.type)) {
        $("selectedFile").textContent = "Choose a PNG, JPG or WEBP image.";
        return;
    }

    const reader = new FileReader();
    reader.onload = () => {
        file = chosen;
        imageData = reader.result;
        preview.src = imageData;
        preview.classList.add("show");
        $("scannerPlaceholder").style.display = "none";
        $("selectedFile").textContent = chosen.name;
        $("scanStatus").textContent = "Image ready";
        $("analysisResult").style.display = "none";
        detectBtn.disabled = false;
    };
    reader.readAsDataURL(chosen);
});

// ---------- Analysis ----------
async function analyze() {
    if (!API_URL) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return {
            demo: true,
            label: "No prediction (demo mode)",
            description: "No model is connected, so this image was not analyzed."
        };
    }
    const body = new FormData();
    body.append("image", file);
    const response = await fetch(API_URL, { method: "POST", body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Server error ${response.status}`);
    if (!data.class) throw new Error("The server reply has no class");

    // Flask sends percentages (0-100); the page expects 0-1
    const scores = Object.entries(data.probabilities || {})
        .map(([name, value]) => `${CLASS_NAMES[name] || name}: ${value}%`)
        .join(", ");
    const warning = data.warning ? "Low confidence: do not rely on this result. " : "";
    return {
        label: CLASS_NAMES[data.class] || data.class,
        confidence: data.confidence / 100,
        description: `${warning}${scores}`
    };
}

detectBtn.addEventListener("click", async () => {
    if (!file) return;
    detectBtn.disabled = input.disabled = true;
    $("analysisResult").style.display = "none";
    $("scannerArea").classList.add("scanning");
    $("scanStatus").textContent = "Analyzing...";

    try {
        const result = await analyze();
        await showResult(result);
        $("scanStatus").textContent = result.demo ? "Demo complete" : "Analysis complete";
    } catch (error) {
        console.error(error);
        $("scanStatus").textContent = "Analysis failed. Check the server and try again.";
    } finally {
        $("scannerArea").classList.remove("scanning");
        detectBtn.disabled = input.disabled = false;
    }
});

function thumbnail(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const canvas = el("canvas");
            canvas.width = canvas.height = 90;
            canvas.getContext("2d").drawImage(img, 0, 0, 90, 90);
            resolve({ thumb: canvas.toDataURL("image/jpeg", 0.7), size: `${img.width} × ${img.height}` });
        };
        img.onerror = () => resolve({ thumb: "", size: "-" });
        img.src = src;
    });
}

async function showResult(result) {
    const { thumb, size } = await thumbnail(imageData);
    const percent = Number.isFinite(result.confidence) ? Math.round(result.confidence * 100) : null;
    const confidence = percent === null ? "--" : `${percent}%`;
    const mode = result.demo ? "Demo" : "Model connected";
    const time = new Date().toLocaleString();

    $("resultTissueImage").src = imageData;
    $("resultDisease").textContent = result.label;
    $("resultDescription").textContent = result.description || "";
    $("resultConfidence").textContent = confidence;
    $("resultProgress").style.width = `${percent ?? 0}%`;
    $("dFile").textContent = file.name;
    $("dSize").textContent = size;
    $("dTime").textContent = time;
    $("dMode").textContent = mode;

    // Show the heatmap only when the model actually returns one
    const heatRow = document.querySelector(".heat-row");
    heatRow.style.display = result.heatmap ? "" : "none";
    if (result.heatmap) {
        $("base").src = imageData;
        $("heat").src = result.heatmap;
        $("heat").style.opacity = $("opacity").value / 100;
    }

    lastResult = { name: file.name, label: result.label, confidence, mode, time, size };
    records = [{ ...lastResult, thumb }, ...records].slice(0, 20);
    notes = [{ label: result.label, confidence, time }, ...notes].slice(0, 20);
    scans += 1;
    save("dm_history", records);
    save("dm_notes", notes);
    save("dm_scans", scans);
    render();
    $("notificationDot").style.display = "";

    $("analysisResult").style.display = "block";
    $("analysisResult").scrollIntoView({ behavior: "smooth" });
}

$("opacity").addEventListener("input", (e) => { $("heat").style.opacity = e.target.value / 100; });

// ---------- Report ----------
$("reportBtn").addEventListener("click", () => {
    if (!lastResult) return;
    const r = lastResult;
    const report = [
        "DeepMorph report",
        `File: ${r.name}`, `Image size: ${r.size}`, `Analyzed: ${r.time}`, `Mode: ${r.mode}`,
        `Prediction: ${r.label}`, `Confidence: ${r.confidence}`,
        "", "This is an educational project, not a medical diagnosis.",
        "See a dentist or doctor for any sore or patch lasting over two weeks."
    ].join("\n");

    const link = el("a");
    link.href = URL.createObjectURL(new Blob([report], { type: "text/plain" }));
    link.download = "deepmorph-report.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

// ---------- History, notifications, profile ----------
function render() {
    const history = $("historyList");
    history.replaceChildren(...records.map((r) => {
        const row = el("div", "history-row");
        const box = el("div", "history-image");
        if (r.thumb) {
            const img = el("img");
            img.src = r.thumb;
            img.alt = "";
            img.style.cssText = "width:100%;height:100%;border-radius:10px";
            box.append(img);
        }
        row.append(box, el("span", "", r.name), el("strong", "", r.label),
            el("span", "history-confidence", r.confidence), el("span", "", r.time));
        return row;
    }));
    if (!records.length) history.append(emptyState("fa-solid fa-clock-rotate-left", "No detections yet."));

    const list = $("notificationList");
    list.replaceChildren(...notes.map((n) => {
        const item = el("div", "notification-item");
        const text = el("div");
        text.append(el("strong", "", n.label), el("span", "notif-confidence", n.confidence), el("span", "", n.time));
        item.append(el("div", "notification-icon", "🔬"), text);
        return item;
    }));
    if (!notes.length) list.append(emptyState("fa-solid fa-bell-slash", "No notifications yet."));

    $("scanCount").textContent = scans;
    $("lastActivity").textContent = notes[0]?.time || "No activity";
}

$("clearHistory").addEventListener("click", () => {
    if (!records.length || !confirm("Clear all detection history?")) return;
    records = [];
    notes = [];
    save("dm_history", records);
    save("dm_notes", notes);
    render();
});

render();

// ---------- Feedback ----------
const stars = [...document.querySelectorAll("#stars i")];
let rating = 0;

stars.forEach((star) => star.addEventListener("click", () => {
    rating = Number(star.dataset.rating);
    stars.forEach((s, i) => {
        s.classList.toggle("fa-solid", i < rating);
        s.classList.toggle("fa-regular", i >= rating);
    });
}));

$("feedbackForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const message = $("feedback").value.trim();
    if (!message) return;
    // Saved in this browser only; send to a server if you want to receive it
    save("dm_feedback", [...load("dm_feedback", []), { rating, message, time: Date.now() }]);
    e.target.reset();
    rating = 0;
    stars.forEach((s) => s.classList.replace("fa-solid", "fa-regular"));
    alert("Thanks for your feedback!");
});