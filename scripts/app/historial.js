/* =========================================================
    HISTORIAL
========================================================= */

let historyOffset = 0;          /* 0 = mes actual, -1 = anterior… */
let historyMode = "workout";    /* "workout" = ejercicio, "food" = calorías */

/* Calorías del día frente a la meta del plan: ≤60 % rojo, 61-75 % amarillo, 76-120 % verde, ≥121 % rojo */
function foodDayStatus(key) {
    const entries = foodEntries(key).filter(e => e.g !== "agua");   /* el agua no tiene calorías: un día con solo agua queda gris */
    return entries.length ? kcalStatus(foodTotals(entries).kcal) : "empty";
}

const HISTORY_KIND = { workout: "Entrenos", food: "Calorías", sport: "Deportes" };

let historyView = "calendar";   /* "calendar" o "chart" */
let chartPeriod = "day";        /* "day", "week" o "month" */
let chartShift = 0;             /* cuántos días/semanas/meses hacia atrás se corrió la gráfica (deslizando sobre ella) */

function renderHistory(animate) {
    const now = new Date();
    const view = new Date(now.getFullYear(), now.getMonth() + historyOffset, 1);
    const year = view.getFullYear();
    const month = view.getMonth();
    const isChart = historyView === "chart";

    /* el botón cambia entre ejercicio → calorías → deportes */
    const MODES = ["workout", "food", "sport"], NEXT_LABEL = { workout: "Ver calorías", food: "Ver deportes", sport: "Ver ejercicio" };
    const modeBtn = document.getElementById("histModeBtn");
    modeBtn.textContent = NEXT_LABEL[historyMode];
    modeBtn.onclick = () => { historyMode = MODES[(MODES.indexOf(historyMode) + 1) % MODES.length]; renderHistory(true); };

    /* En la gráfica, "Calendario completo" pasa a ser el filtro: cada toque cambia Días → Semanas → Meses */
    const monthsBtn = document.getElementById("histMonthsBtn");
    /* (en el calendario no hace falta: los meses se recorren deslizando sobre él) */
    monthsBtn.hidden = !isChart;
    monthsBtn.textContent = `Por ${CHART_PERIODS[chartPeriod].label.toLowerCase()}`;
    monthsBtn.onclick = () => { const order = Object.keys(CHART_PERIODS); chartPeriod = order[(order.indexOf(chartPeriod) + 1) % order.length]; chartShift = 0; renderHistory(true); };

    const chartBtn = document.getElementById("histChartBtn");
    chartBtn.textContent = isChart ? "Ver calendario" : "Ver gráfica";
    chartBtn.onclick = () => fadeHistoryView(isChart ? "calendar" : "chart");

    const grid = document.getElementById("historyGrid");
    const chart = document.getElementById("historyChart");
    grid.hidden = isChart;
    chart.hidden = !isChart;

    /* Entre el calendario y los botones: en qué calendario se está (en la gráfica ya lo dice su título) */
    const kind = document.getElementById("historyKind");
    kind.hidden = isChart;

    if (isChart) {
        document.getElementById("historyTitle").textContent = `${{ workout: "Peso levantado", food: "Calorías", sport: "Deportes" }[historyMode]} por ${CHART_PERIODS[chartPeriod].unit}`;
        renderHistoryChart(chart, animate);
        return;
    }

    /* arriba qué calendario es (Entrenos, Calorías, Deportes); abajo, el mes */
    const title = view.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
    document.getElementById("historyTitle").textContent = HISTORY_KIND[historyMode];
    kind.textContent = title.charAt(0).toUpperCase() + title.slice(1);

    grid.innerHTML = "";

    const routine = findRoutine(state.activeRoutineId);
    if (historyMode === "workout" && !routine && !findRoutine(EXTRA_ROUTINE_ID)) {
        const msg = document.createElement("p");
        msg.className = "split-caption";
        msg.style.gridColumn = "1 / -1";
        msg.textContent = "Selecciona una rutina en la pestaña Rutinas";
        grid.appendChild(msg);
        if (animate) popIn(grid.children);
        return;
    }

    fillMonthGrid(grid, year, month, true);
    if (animate) popIn(grid.children);
}


/* Llena una cuadrícula con el mes (cabecera de días y un botón por día). live = false: copia de un mes vecino
   que se ve mientras se desliza, sin toques */
function fillMonthGrid(grid, year, month, live) {
    ["L", "M", "X", "J", "V", "S", "D"].forEach(letter => {
        const h = document.createElement("div");
        h.className = "history-weekday";
        h.textContent = letter;
        grid.appendChild(h);
    });

    const firstOffset = (new Date(year, month, 1).getDay() + 6) % 7; // lunes primero
    for (let i = 0; i < firstOffset; i++) {
        const blank = document.createElement("div");
        blank.className = "history-cell blank";
        grid.appendChild(blank);
    }

    const todayKey = dateKey(new Date());
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    for (let d = 1; d <= daysInMonth; d++) {
        const key = dateKey(new Date(year, month, d));
        const status = historyMode === "workout" ? workoutDayStatus(key)
            : historyMode === "food" ? foodDayStatus(key)
            : (state.sports[key] ? "sport" : "empty");

        const cell = document.createElement("button");
        cell.className = "history-cell";
        cell.textContent = d;
        cell.dataset.key = key;

        if (status === "green") cell.classList.add("green");
        if (status === "red") cell.classList.add("red");
        if (status === "gold") cell.classList.add("gold");
        if (status === "orange") cell.classList.add("orange");
        if (status === "sport") cell.classList.add("sport");
        if (key === todayKey) cell.classList.add("today");

        if (key > todayKey) {
            cell.classList.add("future");
        } else if (!live) {
            /* mes vecino mientras se desliza: solo se ve */
        } else if (historyMode === "workout") {
            cell.onclick = () => navFade(() => openHistoryDay(key));
        } else if (historyMode === "sport") {
            cell.onclick = () => openSportDay(key);   /* la ventana de deportes de ese día, sin salir del calendario */
        } else {
            cell.onclick = () => navFade(() => { setViewDate(key); showSection("food"); });
        }
        if (key === viewDate()) cell.classList.add("viewing");   /* el día que se está viendo */
        if (state.nutrition && state.nutrition.nextTest === key) { cell.classList.add("test-day"); cell.title = "Registrar nueva marca"; }
        cell.setAttribute("aria-label", dayAriaLabel(key, d, status) + (state.nutrition && state.nutrition.nextTest === key ? ", toca registrar una nueva marca" : ""));   /* el color también en palabras (lectores de pantalla) */

        grid.appendChild(cell);
    }

}

const DAY_STATUS_WORDS = {
    workout: { green: "entreno en meta", gold: "entreno superado", red: "faltaron repeticiones", empty: "sin entreno" },
    food: { green: "calorías en meta", orange: "calorías un poco fuera de meta", red: "calorías muy bajas", empty: "sin comidas" },
    sport: { sport: "con deporte", empty: "sin deporte" }
};
function dayAriaLabel(key, d, status) {
    const month = parseKey(key).toLocaleDateString("es-ES", { month: "long" });
    const words = [`${d} de ${month}`, (DAY_STATUS_WORDS[historyMode] || {})[status] || ""];
    if (historyMode !== "sport" && state.sports[key]) words.push("con deporte");
    if (key === dateKey(new Date())) words.push("hoy");
    return words.filter(Boolean).join(", ");
}

/* Aparición del calendario al cambiar de uno a otro: cada elemento surge un poco más pequeño y transparente */
/* Calendario <-> gráfica: el contenido se desvanece y aparece el otro */
async function fadeHistoryView(next) {
    const parts = ["historyKind", "historyTitle", "historyGrid", "historyChart"].map(id => document.getElementById(id));
    await Promise.all(parts.map(p => p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110 * NAV_SPEED, easing: "ease-in", fill: "forwards" }).settled));
    historyView = next;
    renderHistory(false);
    parts.forEach(p => { p.getAnimations().forEach(a => a.cancel()); p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 * NAV_SPEED, easing: "ease-out" }); });
}

/* ---------- Gráfica del historial: calorías o peso levantado (kg × reps) ---------- */

const CHART_PERIODS = {
    day:   { label: "Días",    unit: "día",    count: 14, back: 365 },
    week:  { label: "Semanas", unit: "semana", count: 8,  back: 104 },
    month: { label: "Meses",   unit: "mes",    count: 6,  back: 36 }
};
const LB_TO_KG = 0.4536;

/* Fecha (clave) del primer registro del historial que se está viendo */
function chartFirstKey(mode) {
    let first = null;
    const note = k => { if (/^\d{4}-\d{2}-\d{2}$/.test(k) && (!first || k < first)) first = k; };
    if (mode === "food") Object.keys((state.food && state.food.log) || {}).forEach(note);
    else if (mode === "sport") Object.keys(state.sports || {}).forEach(k => { if ((state.sports[k] || []).length) note(k); });
    else Object.values(state.logs || {}).forEach(byDate => Object.keys(byDate || {}).forEach(note));
    return first;
}

/* Cuántos grupos tiene la gráfica: desde el del primer registro hasta el actual (al menos los que se ven) */
function chartBucketCount(period, firstKey) {
    const { count, back } = CHART_PERIODS[period];
    if (!firstKey) return count;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const [y, mo, d] = firstKey.split("-").map(Number);
    const first = new Date(y, mo - 1, d);
    let span;
    if (period === "day") span = Math.round((today - first) / 864e5);
    else if (period === "week") {
        const mon = x => new Date(x.getFullYear(), x.getMonth(), x.getDate() - ((x.getDay() + 6) % 7));
        span = Math.round((mon(today) - mon(first)) / (7 * 864e5));
    } else span = (today.getFullYear() - first.getFullYear()) * 12 + today.getMonth() - first.getMonth();
    return Math.max(count, Math.min(count + back, span + 1));
}

/* Grupos de fechas, del más antiguo (el del primer registro) al actual (sin días futuros).
   Se ven los últimos `count` corridos `chartShift` hacia atrás; el resto queda a los lados para deslizar */
function chartBuckets(period, total = CHART_PERIODS[period].count) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = dateKey(today);
    const out = [];
    const daysFrom = (start, n) => Array.from({ length: n }, (_, i) => dateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))).filter(k => k <= todayKey);
    const short = d => d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");

    for (let i = total - 1; i >= 0; i--) {
        if (period === "day") {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
            out.push({ label: String(d.getDate()), title: d.toLocaleDateString("es-ES", { day: "numeric", month: "long" }), keys: [dateKey(d)] });
        } else if (period === "week") {
            const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7) - i * 7);
            out.push({ label: short(monday), title: `Semana del ${short(monday)}`, keys: daysFrom(monday, 7) });
        } else {
            const first = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
            const name = first.toLocaleDateString("es-ES", { month: "short" }).replace(".", "");
            out.push({ label: name, title: first.toLocaleDateString("es-ES", { month: "long", year: "numeric" }), keys: daysFrom(first, days) });
        }
    }
    return out;
}

/* Calorías de un día (sin el agua); null si no se registró comida */
function dayKcal(key) {
    const entries = foodEntries(key).filter(e => e.g !== "agua");
    return entries.length ? foodTotals(entries).kcal : null;
}

/* Variantes del color del destello para cada día de entreno (Push, Pull, Legs...):
   mismo tono base, corrido un poco y con otra luminosidad. Cada una va además con su forma
   de punto, para que se distingan aunque los colores se parezcan. */
function glowVariants(n) {
    const rgb = getComputedStyle(document.documentElement).getPropertyValue("--ui-rgb").split(",").map(Number);
    const [r, g, b] = rgb.map(v => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    /* en tema claro, tonos más oscuros para que se lean sobre el fondo claro */
    const light = document.documentElement.dataset.theme === "light";
    const OFFS = [0, -34, 34, -68, 68, 102];
    const LIGHT = light ? [.45, .36, .55, .30, .50, .40] : [.55, .70, .45, .64, .52, .74];
    return Array.from({ length: n }, (_, i) => `hsl(${Math.round(h + OFFS[i % 6])} ${Math.round(Math.max(45, Math.min(85, sat * 100)))}% ${Math.round(LIGHT[i % 6] * 100)}%)`);
}

/* Formas distintas antes de repetir (la estrella queda reservada para los entrenos extraordinarios) */
const MARKER_SHAPES = 11, MARKER_STAR = -1;
const WORKOUT_EXTRA_GROUP = "extra", EXTRA_COLOR = "#c9c3d6";

/* Forma de punto n.º i centrada en (x, y) con radio r (MARKER_STAR: estrella) */
function markerPath(i, x, y, r) {
    const pts = (n, rot, rr = r) => Array.from({ length: n }, (_, k) => {
        const a = rot + (k * 2 * Math.PI) / n;
        return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
    }).join(" L");
    if (i === MARKER_STAR) {   /* estrella de 5 puntas */
        return "M" + Array.from({ length: 10 }, (_, k) => {
            const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.62 : r * 1.45;
            return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
        }).join(" L") + " Z";
    }
    switch (((i % MARKER_SHAPES) + MARKER_SHAPES) % MARKER_SHAPES) {
        case 0: return `M${x - r},${y} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0`;   /* círculo */
        case 1: return `M${pts(4, Math.PI / 4, r * 1.25)} Z`;                                              /* cuadrado */
        case 2: return `M${pts(4, 0, r * 1.3)} Z`;                                                         /* rombo */
        case 3: return `M${pts(3, -Math.PI / 2, r * 1.35)} Z`;                                             /* triángulo */
        case 4: return `M${pts(3, Math.PI / 2, r * 1.35)} Z`;                                              /* triángulo invertido */
        case 5: return `M${pts(6, 0, r * 1.2)} Z`;                                                         /* hexágono */
        case 6: return `M${pts(5, -Math.PI / 2, r * 1.25)} Z`;                                             /* pentágono */
        case 7: return `M${pts(3, 0, r * 1.35)} Z`;                                                        /* triángulo a la derecha */
        case 8: return `M${pts(3, Math.PI, r * 1.35)} Z`;                                                  /* triángulo a la izquierda */
        case 9: { const a = r * 0.42, b = r * 1.2;                                                         /* cruz */
            return `M${x - a},${y - b} h${2 * a} v${b - a} h${b - a} v${2 * a} h${a - b} v${b - a} h${-2 * a} v${a - b} h${a - b} v${-2 * a} h${b - a} Z`; }
        default: return `M${pts(5, Math.PI / 2, r * 1.3)} Z`;                                              /* pentágono invertido */
    }
}

/* Estilo de cada grupo de la gráfica de entrenos: los extraordinarios (y los días borrados) siempre estrella y gris;
   el resto, forma propia sin repetir mientras alcancen (11) */
function workoutStyleOf(groups, colors) {
    const regular = groups.filter(g => g.group !== WORKOUT_EXTRA_GROUP);
    return group => {
        if (group === WORKOUT_EXTRA_GROUP) return { color: EXTRA_COLOR, shape: MARKER_STAR };
        const k = Math.max(0, regular.findIndex(g => g.group === group));
        return { color: colors[k], shape: k };
    };
}

/* Sesiones de entreno de un día: [{ group, name, volume }]. group = rutina + día (Push, Pull...) */
function daySessions(key) {
    const out = [];
    for (const rid in state.logs) {
        const entry = state.logs[rid][key];
        if (!entry) continue;
        const routine = findRoutine(rid);
        let volume = 0;
        for (const id in entry.exercises) {
            const x = entry.exercises[id];
            const ex = routine && routine.days.flatMap(d => d.exercises).find(e => e.id === id);
            const toKg = ex && ex.unit === "lb" ? LB_TO_KG : 1;
            /* peso × repeticiones de cada serie (con el peso propio de la serie si lo tiene) */
            x.reps.forEach((r, i) => { volume += (x.kgs && x.kgs[i] != null ? x.kgs[i] : (x.kg || 0)) * toKg * (r || 0); });
        }
        if (volume <= 0) continue;
        const day = routine && findDay(routine, entry.dayId);
        /* extraordinarios y días que ya no existen: un solo grupo, "Extraordinario" */
        if (rid === EXTRA_ROUTINE_ID || !day) out.push({ group: WORKOUT_EXTRA_GROUP, name: "Extraordinario", volume });
        else out.push({ group: `${rid}/${entry.dayId}`, name: day.name, volume });
    }
    return out;
}

function renderHistoryChart(box, animate) {
    const total = chartBucketCount(chartPeriod, chartFirstKey(historyMode));
    const buckets = chartBuckets(chartPeriod, total);
    const count = CHART_PERIODS[chartPeriod].count;
    chartShift = Math.max(0, Math.min(total - count, chartShift));
    /* ¿el grupo i se ve ahora? (el resumen de arriba cuenta solo lo que se ve) */
    const inView = i => { const a = total - count - chartShift; return i >= a && i < a + count; };
    const seen = points => points.filter(p => inView(p.i));
    const perDay = chartPeriod === "day";
    const fmt = v => fmtNum(Math.round(v), 0);
    box.innerHTML = "";

    if (historyMode === "food") {
        const points = [];
        buckets.forEach((b, i) => {
            const days = b.keys.map(dayKcal).filter(v => v !== null);
            if (days.length) points.push({ i, value: days.reduce((a, v) => a + v, 0) / days.length, group: "kcal", n: days.length });
        });
        const goal = planKcal();
        dotPanel(box, {
            buckets, points, goal, animate, aria: "Calorías",
            styleOf: () => ({ color: "var(--ui)", shape: 0 }),
            summary: () => { const v = seen(points); return v.length ? `Promedio <b>${fmt(v.reduce((a, p) => a + p.value, 0) / v.length)} kcal</b>${perDay ? "" : " al día"} · meta ${fmt(goal)}` : `Sin comidas en estos días · meta ${fmt(goal)}`; },
            detail: p => `${buckets[p.i].title} · <b>${fmt(p.value)} kcal</b>${perDay ? "" : ` al día (${p.n} ${p.n === 1 ? "día" : "días"})`}`,
            empty: "Aún no hay comidas registradas en este periodo."
        });
        return;
    }

    if (historyMode === "workout") {
        const points = [], groups = [];
        buckets.forEach((b, i) => {
            const byGroup = new Map();
            b.keys.forEach(k => daySessions(k).forEach(sx => {
                const g = byGroup.get(sx.group) || { name: sx.name, total: 0, n: 0 };
                g.total += sx.volume; g.n += 1;
                byGroup.set(sx.group, g);
            }));
            byGroup.forEach((g, group) => {
                if (!groups.some(x => x.group === group)) groups.push({ group, name: g.name });
                points.push({ i, value: g.total / g.n, group, name: g.name, n: g.n });   /* promedio por sesión */
            });
        });
        const colors = glowVariants(Math.max(1, groups.filter(g => g.group !== WORKOUT_EXTRA_GROUP).length));
        const lifted = () => buckets.reduce((a, b, i) => a + (inView(i) ? b.keys.reduce((s2, k) => s2 + daySessions(k).reduce((t, x) => t + x.volume, 0), 0) : 0), 0);
        dotPanel(box, {
            buckets, points, groups, animate, aria: "Peso levantado",
            styleOf: workoutStyleOf(groups, colors),
            summary: () => `Total <b>${fmt(lifted())} kg</b> levantados${perDay ? "" : " · puntos = promedio por sesión"}`,
            detail: p => `${p.name} · ${buckets[p.i].title} · <b>${fmt(p.value)} kg</b>${p.n > 1 ? ` (promedio de ${p.n} sesiones)` : ""}`,
            empty: "Aún no hay entrenos registrados en este periodo."
        });
        return;
    }

    /* Deportes: una sola gráfica con la carga (100 = 40 min de ejercicio moderado: ver deportes.js), cada deporte con su color y forma.
       La carga junta tiempo, distancia y desnivel (ver deportes.js), así que todos los deportes se comparan */
    const groups = [];
    const points = [];
    buckets.forEach((b, i) => {
        const sums = new Map();
        b.keys.forEach(k => (state.sports[k] || []).forEach(sp => {
            const group = normalizeText(sp.n);
            const g = sums.get(group) || { name: sp.n, load: 0, n: 0, min: 0, km: 0, up: 0 };
            g.load += sportLoad(sp); g.n += 1;
            g.min += sp.min || 0; g.km += sp.km || 0; g.up += sp.up || 0;
            sums.set(group, g);
        }));
        sums.forEach((g, group) => {
            if (!groups.some(x => x.group === group)) groups.push({ group, name: g.name });
            points.push({ i, value: Math.round(g.load), group, name: g.name, n: g.n, raw: g });
        });
    });
    if (!groups.length) {
        dotPanel(box, { buckets, points: [], empty: "Aún no hay deportes registrados en este periodo." });
        return;
    }
    const colors = glowVariants(groups.length);
    const load = () => seen(points).reduce((a, p) => a + p.value, 0);
    const sessions = () => seen(points).reduce((a, p) => a + p.n, 0);
    dotPanel(box, {
        buckets, points, groups, animate, aria: "Carga de deportes",
        heading: "Carga 100 = ejercicio moderado",
        goal: chartPeriod === "day" ? 100 : null, goalLabel: "Moderado",
        styleOf: group => { const k = Math.max(0, groups.findIndex(g => g.group === group)); return { color: colors[k], shape: k }; },
        summary: () => `Carga total <b>${fmtNum(load(), 0)}</b> · ${sessions()} ${sessions() === 1 ? "salida" : "salidas"}${chartPeriod === "day" ? "" : " · cada punto suma las salidas"}`,
        detail: p => `${p.name} · ${buckets[p.i].title} · carga <b>${p.value}</b>${sportSummary(p.raw) ? " · " + sportSummary(p.raw) : ""}${p.n > 1 ? ` (${p.n} veces)` : ""}`
    });
}

/* Texto en un solo renglón con la letra más grande que quepa (por defecto 16 → 11 px) */
function fitText(el, max = 16, min = 11) {
    for (let size = max; size >= min; size -= 0.5) {
        el.style.fontSize = size + "px";
        if (el.scrollWidth <= el.clientWidth + 1) return;
    }
}
const fitCaption = el => fitText(el);

/* Un panel de puntos: resumen arriba, leyenda (si hay grupos), una sola escala, halo del color de cada punto,
   línea fina que une los puntos de un mismo grupo y detalle al tocar un punto */
function dotPanel(box, { buckets, points, groups = [], H, goal = null, goalLabel = "Meta", animate, aria = "", heading, styleOf, summary, detail, empty }) {
    if (heading) {
        const h = document.createElement("div");
        h.className = "chart-heading";
        h.textContent = heading;
        box.appendChild(h);
    }
    const caption = document.createElement("div");
    caption.className = "chart-caption";
    box.appendChild(caption);

    if (!points.length) {
        const p = document.createElement("p");
        p.className = "chart-empty";
        p.textContent = empty || "Sin datos en este periodo.";
        box.appendChild(p);
        return;
    }
    caption.innerHTML = summary();
    fitCaption(caption);

    if (groups.length) {
        const legend = document.createElement("div");
        legend.className = "chart-legend";
        groups.forEach(g => {
            const { color, shape } = styleOf(g.group);
            const item = document.createElement("span");
            item.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${markerPath(shape, 8, 8, 5)}" fill="${color}"/></svg>`;
            item.append(g.name);
            legend.appendChild(item);
        });
        box.appendChild(legend);
    }

    const W = Math.max(260, box.clientWidth || 340);
    /* El alto de la gráfica es el que queda libre en su caja (la caja tiene alto fijo: todas las gráficas
       miden lo mismo y los botones de abajo no se mueven) */
    if (!H) {
        const used = [...box.children].reduce((a, c) => a + c.offsetHeight, 0);
        const gaps = Math.max(0, box.children.length) * (parseFloat(getComputedStyle(box).rowGap) || 0);
        H = Math.max(110, Math.floor((box.clientHeight || 375) - used - gaps));
    }
    const m = { l: 40, r: 10, t: 14, b: 22 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const top = Math.max(goal || 0, ...points.map(p => p.value)) * 1.12;
    const step = niceStep(top / (H > 250 ? 4 : 2));
    const max = Math.ceil(top / step) * step;
    const y = v => m.t + ph - (v / max) * ph;
    /* se ven `view` grupos; los demás (más antiguos, o más nuevos si se corrió) esperan a los lados, fuera del recorte */
    const view = Math.min(buckets.length, CHART_PERIODS[chartPeriod].count);
    const slot = pw / view;
    const maxShift = buckets.length - view;
    const offsetFor = shift => -(buckets.length - view - shift) * slot;
    /* zona donde deslizar corre la gráfica: el área de los puntos, sin los bordes (para no robarle el gesto
       a cambiar de sección) */
    box._chart = { slot, maxShift, offsetFor, zone: { l: m.l + 14, r: W - m.r - 14, t: m.t, b: m.t + ph },
                   refresh: () => { if (!box.querySelector(".chart-svg.has-selection")) { caption.innerHTML = summary(); fitCaption(caption); } } };
    const short = v => (v >= 1000 ? `${fmtNum(v / 1000, 1)} k` : fmtNum(v, v < 10 ? 1 : 0));

    points.forEach(p => {
        const same = points.filter(q => q.i === p.i);
        const k = same.indexOf(p), spread = Math.min(12, slot / (same.length + 1));
        p.x = m.l + slot * p.i + slot / 2 + (k - (same.length - 1) / 2) * spread;
        p.y = y(p.value);
    });

    let svg = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${aria}">`;
    for (let v = 0; v <= max + 1e-9; v += step) {
        svg += `<line class="chart-grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="chart-tick" x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${short(v)}</text>`;
    }
    svg += `<line class="chart-base" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}"/>`;
    if (goal) svg += `<line class="chart-goal" x1="${m.l}" x2="${W - m.r}" y1="${y(goal)}" y2="${y(goal)}"/><text class="chart-goal-label" x="${goalLabel === "Meta" ? W - m.r : m.l + 2}" y="${y(goal) - 5}" text-anchor="${goalLabel === "Meta" ? "end" : "start"}">${goalLabel}</text>`;
    /* lo que se desliza: fechas, líneas y puntos, recortado al área de la gráfica */
    svg += `<clipPath id="chartClip"><rect x="${m.l - 1}" y="0" width="${pw + 2}" height="${H}"/></clipPath>
        <g clip-path="url(#chartClip)"><g class="chart-scroll" style="transform:translateX(${offsetFor(chartShift)}px)">`;
    const every = view > 7 ? 2 : 1;
    buckets.forEach((b, i) => {
        if ((buckets.length - 1 - i) % every === 0) svg += `<text class="chart-label" x="${m.l + slot * i + slot / 2}" y="${H - 6}" text-anchor="middle">${b.label}</text>`;
    });

    [...new Set(points.map(p => p.group))].forEach(group => {
        const ps = points.filter(p => p.group === group).sort((a, b) => a.i - b.i);
        if (ps.length > 1) svg += `<polyline class="chart-line" points="${ps.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" style="stroke:${styleOf(group).color}"/>`;
    });
    points.forEach((p, n) => {
        const { color, shape } = styleOf(p.group);
        svg += `<g class="chart-pt" data-n="${n}" style="--c:${color}">
            <circle class="chart-halo" cx="${p.x}" cy="${p.y}" r="13"/>
            <path class="chart-dot" d="${markerPath(shape, p.x, p.y, 5)}"/>
            <circle class="chart-hit" cx="${p.x}" cy="${p.y}" r="18"/>
        </g>`;
    });
    svg += `</g></g></svg>`;
    box.insertAdjacentHTML("beforeend", svg);

    /* tocar un punto muestra su detalle; tocarlo otra vez vuelve al resumen */
    let selected = -1;
    const svgEl = box.querySelector(".chart-svg");
    svgEl.addEventListener("click", e => {
        const hit = e.target.closest(".chart-pt");
        if (!hit) return;
        const n = Number(hit.dataset.n);
        selected = selected === n ? -1 : n;
        svgEl.classList.toggle("has-selection", selected >= 0);
        svgEl.querySelectorAll(".chart-pt").forEach(g => g.classList.toggle("selected", Number(g.dataset.n) === selected));
        caption.innerHTML = selected < 0 ? summary() : detail(points[selected]);
        fitCaption(caption);
    });

    /* entran solo los puntos que se ven (los de los lados ya están en su sitio) */
    const a0 = buckets.length - view - chartShift;
    if (animate) [...svgEl.querySelectorAll(".chart-pt")].filter(g => { const i = points[Number(g.dataset.n)].i; return i >= a0 && i < a0 + view; }).forEach((g, k) =>
        g.animate([{ opacity: 0, transform: "scale(.4)" }, { opacity: 1, transform: "none" }], { duration: 300 * NAV_SPEED, delay: k * 14 * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }));
}

/* Paso "bonito" para la cuadrícula: 1, 2 o 5 × 10ⁿ */
function niceStep(raw) {
    if (!(raw > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(raw));
    const f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function popIn(elements) {
    [...elements].forEach((el, i) => {
        if (el.classList.contains("blank")) return;
        el.animate(
            [{ opacity: 0, transform: "scale(0.7) translateY(6px)" }, { transform: "none" }],
            { duration: 240 * NAV_SPEED, delay: Math.min(i, 40) * 8 * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }
        );
    });
}


/* Tocar un día: abre su entreno si ya existe, o el selector de días de la rutina */
/* Estado del día en el calendario: la rutina activa y el entreno extraordinario juntos (gana el peor) */
function workoutDayStatus(key) {
    const rank = { red: 3, gold: 2, green: 1 };
    let best = "empty";
    [findRoutine(state.activeRoutineId), findRoutine(EXTRA_ROUTINE_ID)].forEach(r => {
        if (!r) return;
        const st = dayStatus(r, key);
        if ((rank[st] || 0) > (rank[best] || 0)) best = st;
    });
    return best;
}

/* ¿Se marcó el ✓ de ese día (rutina activa o entreno extraordinario)? */
function workoutDayDone(key) {
    return [state.activeRoutineId, EXTRA_ROUTINE_ID].some(rid => rid && state.logs[rid]?.[key]?.done);
}

/* Deportes: tocar un día abre la ventana de deportes de esa fecha; al guardar, el día pulsa */
function openSportDay(key) {
    addSport({ key, fromCalendar: true, onSaved: () => { renderHistory(); pulseCalendarDay(key); } });
}

function openHistoryDay(key) {
    setViewDate(key);

    const entry = state.logs[state.activeRoutineId]?.[key];
    const routine = findRoutine(state.activeRoutineId);
    const extra = extraDayFor(key);

    if (entry && routine && findDay(routine, entry.dayId)) {
        activeWorkout = { routineId: routine.id, dayId: entry.dayId };
        workoutPage = 0;
        showSection("workout");
    } else if (extra && state.logs[EXTRA_ROUTINE_ID]?.[key]) {
        activeWorkout = { routineId: EXTRA_ROUTINE_ID, dayId: extra.id };
        workoutPage = 0;
        showSection("workout");
    } else {
        showSection("week");
    }
}

/* ¿El toque empezó dentro de la zona de la gráfica que se puede deslizar? */
function chartSwipeZone(e) {
    const svg = e.target.closest && e.target.closest("#historyChart .chart-svg");
    const box = document.getElementById("historyChart");
    if (!svg || !box._chart || box._chart.maxShift <= 0) return false;
    const r = svg.getBoundingClientRect(), sx = r.width / (svg.viewBox.baseVal.width || r.width);
    const x = (e.clientX - r.left) / sx, y = (e.clientY - r.top) / sx, z = box._chart.zone;
    return x >= z.l && x <= z.r && y >= z.t && y <= z.b;
}

/* Arrastre horizontal sobre la gráfica: sigue al dedo (a la derecha, días anteriores; a la izquierda, hacia hoy).
   Pasado el primer registro o el día de hoy, ofrece resistencia y al soltar vuelve */
function chartDragPos(base, dx) {
    const c = document.getElementById("historyChart")._chart;
    let s = base + dx / c.slot;
    if (s < 0) s *= 0.25;
    else if (s > c.maxShift) s = c.maxShift + (s - c.maxShift) * 0.25;
    return s;
}

function chartDrag(base, dx) {
    const box = document.getElementById("historyChart"), c = box._chart, g = box.querySelector(".chart-scroll");
    if (!c || !g) return;
    g.getAnimations().forEach(a => a.cancel());
    g.style.transform = `translateX(${c.offsetFor(chartDragPos(base, dx))}px)`;
}

/* Al soltar: con un poco de impulso, se asienta en el grupo más cercano con la misma curva suave del resto de la app */
function chartDragEnd(base, dx, velocity) {
    const box = document.getElementById("historyChart"), c = box._chart, g = box.querySelector(".chart-scroll");
    if (!c || !g) return;
    const from = chartDragPos(base, dx);
    const target = Math.max(0, Math.min(c.maxShift, Math.round(from + (velocity * 180) / c.slot)));
    chartShift = target;
    const end = `translateX(${c.offsetFor(target)}px)`;
    const dist = Math.abs(target - from);
    g.animate([{ transform: g.style.transform }, { transform: end }],
        { duration: Math.min(520, 240 + dist * 22) * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)" });
    g.style.transform = end;
    c.refresh();
}

/* ── Calendario: los meses se recorren deslizando de lado sobre él (sigue al dedo, como la gráfica) ── */

/* ¿El toque empezó sobre el calendario (sin los bordes, que siguen cambiando de sección)? */
function calendarSwipeZone(e) {
    const grid = document.getElementById("historyGrid");
    if (historyView !== "calendar" || grid.hidden || !e.target.closest || !e.target.closest("#historyGrid")) return false;
    if (!grid.querySelector(".history-cell")) return false;   /* "Selecciona una rutina…" */
    const r = grid.getBoundingClientRect();
    return e.clientX >= r.left + 14 && e.clientX <= r.right - 14;
}

/* Meses a los que se puede ir: desde el del primer registro hasta el actual */
function calendarMinOffset() {
    const first = chartFirstKey(historyMode);
    if (!first) return 0;
    const now = new Date(), [y, m] = first.split("-").map(Number);
    return Math.min(0, (y - now.getFullYear()) * 12 + (m - 1) - now.getMonth());
}

/* Al empezar a deslizar: el mes anterior y el siguiente quedan listos a los lados, fuera de la pantalla */
function calendarDragStart() {
    const grid = document.getElementById("historyGrid");
    grid.getAnimations().forEach(a => a.cancel());
    grid.querySelectorAll(".month-ghost").forEach(g => g.remove());
    const section = document.getElementById("history");
    const pad = parseFloat(getComputedStyle(section).paddingLeft) || 0;
    const D = grid.offsetWidth + 2 * pad;
    const now = new Date();
    const ghost = (offset, side) => {
        const v = new Date(now.getFullYear(), now.getMonth() + offset, 1);
        const el = document.createElement("div");
        el.className = "history-grid month-ghost";
        el.setAttribute("aria-hidden", "true");
        el.style.transform = `translateX(${side * D}px)`;
        fillMonthGrid(el, v.getFullYear(), v.getMonth(), false);
        grid.appendChild(el);
    };
    const prev = historyOffset - 1 >= calendarMinOffset(), next = historyOffset + 1 <= 0;
    if (prev) ghost(historyOffset - 1, -1);
    if (next) ghost(historyOffset + 1, 1);
    grid._cal = { D, prev, next };
}

function calendarDragPos(dx) {
    const c = document.getElementById("historyGrid")._cal;
    /* sin mes a ese lado: resistencia */
    if ((dx > 0 && !c.prev) || (dx < 0 && !c.next)) return dx * 0.25;
    return Math.max(-c.D, Math.min(c.D, dx));
}

function calendarDrag(dx) {
    const grid = document.getElementById("historyGrid");
    if (grid._cal) grid.style.transform = `translateX(${calendarDragPos(dx)}px)`;
}

/* Al soltar: pasa al mes de al lado si se deslizó lo suficiente (o rápido); si no, vuelve. Misma curva suave */
async function calendarDragEnd(dx, velocity) {
    const grid = document.getElementById("historyGrid"), c = grid._cal;
    if (!c) return;
    const x = calendarDragPos(dx);
    const dir = dx > 0 ? -1 : 1;   /* a la derecha: mes anterior */
    const can = dir < 0 ? c.prev : c.next;
    const go = can && (Math.abs(x) > c.D * 0.22 || (Math.abs(velocity) > 0.4 && Math.abs(dx) > 24));
    const to = go ? -dir * c.D : 0;
    SWIPE.busy = true;
    try {
        await grid.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${to}px)` }],
            { duration: (go ? 320 : 260) * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" }).finished.catch(() => {});
    } finally {
        grid.getAnimations().forEach(a => a.cancel());
        grid.style.transform = "";
        grid._cal = null;
        if (go) historyOffset += dir;
        if (go) renderHistory(false);
        else grid.querySelectorAll(".month-ghost").forEach(g => g.remove());
        SWIPE.busy = false;
    }
}
