/* =========================================================
    NAVEGACIÓN ENTRE SECCIONES
========================================================= */

/* Día que se está viendo en toda la app (Semana, Entreno, Comida e Historial). null = hoy */
function viewDate() { return selectedDate || foodDate || null; }
function setViewDate(key) {
    const k = key && key !== dateKey() ? key : null;
    selectedDate = k;
    foodDate = k;
}

/* Botón "Hoy" a la derecha del título: solo en Comida al ver otro día (en Entreno el ✓ lleva de vuelta al calendario) */
function updateTodayButton(sectionId) {
    const btn = document.getElementById("todayBtn");
    if (!btn) return;
    const show = !!viewDate() && sectionId === "food";
    btn.hidden = !show;
    btn.onclick = show ? () => navFade(() => { setViewDate(null); showSection(sectionId); }) : null;
}

/* El título del día se achica si no cabe (fechas largas como "Miércoles, 29 de septiembre") */
function fitHeaderDate() {
    const el = document.getElementById("weekDate");
    if (!el) return;
    el.style.fontSize = "";
    const base = parseFloat(getComputedStyle(el).fontSize) || 20;
    let size = base;
    while (el.scrollWidth > el.clientWidth + 1 && size > 12) {
        size -= 1;
        el.style.fontSize = size + "px";
    }
}

/* El título grande se achica si no cabe (nombres de días largos) */
function fitTabLabel() {
    const el = document.querySelector(".week-tab-label");
    if (!el) return;
    el.style.fontSize = "";
    const base = parseFloat(getComputedStyle(el).fontSize) || 30;
    let size = base;
    while (el.scrollWidth > el.clientWidth + 1 && size > 14) {
        size -= 1;
        el.style.fontSize = size + "px";
    }
}

/* ---------- Seguir donde se quedó ----------
   El entreno de hoy que está abierto (y en qué ejercicio va) y el deporte que se estaba anotando
   se recuerdan: deslizar a otra sección y volver, o salir de la app y entrar, regresa ahí mismo.
   Solo vale para hoy; se olvida al tocar el nombre del día (vuelve a Semana) o al completar el día. */
const RESUME_KEY = "qpeeg_resume";

function readResume() {
    try {
        const r = JSON.parse(localStorage.getItem(RESUME_KEY) || "null");
        return r && r.date === dateKey(new Date()) ? r : null;
    } catch { return null; }
}

function writeResume(patch) {
    try {
        const r = { ...(readResume() || {}), ...patch, date: dateKey(new Date()) };
        Object.keys(r).forEach(k => { if (r[k] === null) delete r[k]; });
        localStorage.setItem(RESUME_KEY, JSON.stringify(r));
    } catch { /* sin almacenamiento: no se recuerda */ }
}

/* El entreno de hoy que quedó abierto (si el día aún existe y no se completó) */
function openWorkoutToResume() {
    const r = readResume(), w = r && r.workout;
    if (!w || viewDate()) return null;
    const routine = findRoutine(w.routineId);
    if (!routine || !findDay(routine, w.dayId)) return null;
    const entry = state.logs[w.routineId]?.[dateKey(new Date())];
    if (entry && entry.done) return null;
    return w;
}

function resumeWorkout() {
    const w = openWorkoutToResume();
    if (!w) return false;
    activeWorkout = { routineId: w.routineId, dayId: w.dayId };
    workoutPage = w.page || 0;
    showSection("workout");
    return true;
}

/* Al entrar a la app: el entreno abierto y, encima, el deporte a medio anotar */
function resumeWhereLeft() {
    resumeWorkout();
    const sp = readResume()?.sport;
    if (sp && !viewDate()) resumeSportDraft(sp);
}

function showSection(sectionId) {
    document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
    document.getElementById(sectionId).classList.add("active");

    const label = document.querySelector(".week-tab-label");
    label.onclick = null;
    label.classList.remove("clickable");

    if (sectionId === "exercises") {
        routineNav = { level: "root", routineId: null, dayId: null };
        renderRoutinesTab();
    } else if (sectionId === "week") {
        setHeaderDateText(getDateText(viewDate() ? parseKey(viewDate()) : new Date()));
        renderWeekSection();
        renderSeriesPanel();
    } else if (sectionId === "workout") {
        const day = findDay(findRoutine(activeWorkout.routineId), activeWorkout.dayId);
        /* tocar el nombre del día cierra el entreno (vuelve a Semana y ya no se retoma) */
        setHeaderDateText(day ? day.name : "", () => { writeResume({ workout: null }); navFade(() => showSection("week")); });
        renderWorkoutForDay(activeWorkout.routineId, activeWorkout.dayId);
        if (!viewDate()) writeResume({ workout: { routineId: activeWorkout.routineId, dayId: activeWorkout.dayId, page: workoutPage } });
    } else if (sectionId === "food") {
        setHeaderDateText(getDateText(viewDate() ? parseKey(viewDate()) : new Date()));
        renderFood();
    } else if (sectionId === "history") {
        setHeaderDateText(getDateText(viewDate() ? parseKey(viewDate()) : new Date()));
        renderHistory();
    } else {
        setHeaderDateText("");
    }

    /* Editando un día anterior (desde el calendario): la flecha regresa al calendario */
    if (viewDate() && (sectionId === "week" || sectionId === "food")) setHeaderBack(() => returnToCalendar(viewDate()));

    updateTodayButton(sectionId);
    updateInfoButton(sectionId);
    updateDayDoneButton(sectionId);
    requestAnimationFrame(fitHeaderDate);

    const tab = TAB_ORDER.find(t => t.id === sectionId);
    label.textContent = tab ? tab.label : (sectionId === "workout" ? "ENTRENO" : label.textContent);

    /* Entreno de un día anterior: arriba el nombre del día de la rutina y abajo la fecha de ese día */
    if (sectionId === "workout" && viewDate()) {
        const day = findDay(findRoutine(activeWorkout.routineId), activeWorkout.dayId);
        if (day) {
            label.textContent = day.name.toUpperCase();
            setHeaderDateText(getDateText(parseKey(viewDate())), () => navFade(() => showSection("week")));
        }
    }
    requestAnimationFrame(fitTabLabel);

    /* Entreno pertenece a Semana: ilumina el punto de Semana. Editando un día anterior no hay puntos (no se cambia de pestaña) */
    const dotId = sectionId === "workout" ? "week" : sectionId;
    renderDots(document.getElementById("tabDots"), viewDate() ? 0 : TAB_ORDER.length, TAB_ORDER.findIndex(t => t.id === dotId));
}

/* Puntos indicadores (index = -1: ninguno activo) */
function renderDots(container, total, index) {
    container.innerHTML = "";
    if (total < 2) return;
    for (let i = 0; i < total; i++) {
        const dot = document.createElement("span");
        dot.className = "page-dot" + (i === index ? " active" : "");
        container.appendChild(dot);
    }
}

/* Botón de la casita (siempre visible en el encabezado): vuelve a la pantalla de inicio de toda la app,
   la del perfil. Al volver a entrar, la app empieza en Semana.
   En una sección interna (entreno de un día, días de una rutina) se vuelve flecha y regresa a la sección de antes. */
const HOME_ICON = '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h5v-6h3v6h5V10"/>';
const BACK_ICON = '<path d="M15 5l-7 7 7 7"/>';
let headerBack = null;

function setHeaderBack(onBack) {
    headerBack = onBack;
    const btn = document.getElementById("homeBtn");
    if (!btn) return;
    const mode = onBack ? "back" : "home";
    if (btn.dataset.mode === mode) return;
    btn.dataset.mode = mode;
    btn.querySelector("svg").innerHTML = onBack ? BACK_ICON : HOME_ICON;
    btn.setAttribute("aria-label", onBack ? "Volver" : "Ir al inicio");
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("homeBtn").addEventListener("click", () => {
        if (SWIPE.busy) return;
        if (headerBack) headerBack(); else goHome();
    });
    document.getElementById("dayDoneBtn").addEventListener("click", toggleDayDone);
});

/* ✓ del entreno del día: lo da por terminado aunque falten ejercicios por marcar
   (los que faltan no cuentan; lo marcado sigue su color). Se quita tocando otra vez. */
function workoutEntry() {
    if (!activeWorkout || !activeWorkout.routineId) return null;
    return state.logs[activeWorkout.routineId]?.[getWorkoutDateKey()] || null;
}

function updateDayDoneButton(sectionId) {
    const btn = document.getElementById("dayDoneBtn");
    if (!btn) return;
    const entry = sectionId === "workout" ? workoutEntry() : null;
    btn.hidden = !entry;
    const on = !!(entry && entry.done);
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", on ? "Quitar día terminado" : "Dar el día por terminado");
    /* aviso cada 5 s junto al ✓ mientras el día no esté terminado */
    let hint = document.getElementById("dayDoneHint");
    if (!hint) {
        hint = document.createElement("div");
        hint.id = "dayDoneHint";
        hint.className = "day-done-hint";
        hint.setAttribute("aria-hidden", "true");
        hint.textContent = "Completar";
        btn.parentElement.appendChild(hint);
    }
    hint.classList.toggle("on", !!entry && !on);
}

async function toggleDayDone() {
    const entry = workoutEntry();
    if (!entry) return;
    /* día anterior ya terminado: el ✓ solo regresa al calendario */
    if (entry.done && viewDate()) { returnToCalendar(getWorkoutDateKey(), true); return; }
    if (entry.done) {   /* hoy: quitarlo sin preguntar y sin salir */
        delete entry.done;
        saveState();
        updateDayDoneButton("workout");
        return;
    }
    const ok = await askConfirm({ title: "¿Estás seguro?", message: "El día se dará por terminado.", confirmLabel: "Completar", danger: false });
    if (!ok || workoutEntry() !== entry) return;
    entry.done = true;
    saveState();
    writeResume({ workout: null });
    updateDayDoneButton("workout");
    returnToCalendar(getWorkoutDateKey(), true, "workout");
}

/* Vuelta al calendario (✓ del entreno, flecha de un día anterior, deporte guardado): se desvanece,
   aparece el calendario en el mes de ese día y, si se pide, el día pulsa una vez. Deja de ver el día anterior. */
async function returnToCalendar(key, pulse = false, mode = null) {
    if (navFading || SWIPE.busy) return;
    navFading = true;
    const parts = () => [document.querySelector("main"), document.querySelector(".week-tab-label"), document.getElementById("weekDate")].filter(Boolean);
    try {
        await Promise.all(parts().map(t => t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260 * NAV_SPEED, easing: "ease-in", fill: "forwards" }).settled));
        const now = new Date(), d = parseKey(key);
        if (mode) historyMode = mode;
        historyView = "calendar";
        setViewDate(null);
        historyOffset = (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth();
        showSection("history");
    } finally {
        parts().forEach(t => {
            t.getAnimations().forEach(a => a.cancel());
            t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 * NAV_SPEED, easing: "ease-out" });
        });
        navFading = false;
    }
    if (pulse) pulseCalendarDay(key);
}

/* el día recién completado: el pulso de "hoy" (mismo ritmo, 3,4 s), con el doble de intensidad, una vez */
function pulseCalendarDay(key) {
    const cell = document.querySelector(`.history-cell[data-key="${key}"]`);
    if (cell) {
        cell.classList.add("just-done");
        cell.addEventListener("animationend", () => cell.classList.remove("just-done"), { once: true });
    }
}

function goHome() {
    if (SWIPE.busy) return;

    switchScreen(document.getElementById("mainApp"), document.getElementById("landing"), "flex", () => {
        setViewDate(null);
        showSection("week");
        stopTooltipLoop();
        startTooltipLoop();
        window.scrollTo(0, 0);
    });
}
