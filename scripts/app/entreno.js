/* =========================================================
    ENTRENAMIENTO: CARRUSELES DE KG Y REPS
========================================================= */

const KG_STEP = 2.5;

/* Entreno en vertical: se ven 2 ejercicios completos y la mitad del siguiente.
   Cada deslizamiento vertical avanza (o retrocede) exactamente un ejercicio, con desplazamiento suave.
   workoutPage = índice del ejercicio que queda arriba. */
let workoutPage = 0;
let activeWorkout = { routineId: null, dayId: null };

function renderWorkoutForDay(routineId, dayId) {
    const container = document.getElementById("workoutExercises");
    container.innerHTML = "";
    container.dataset.scroll = "1";     /* el ajuste del diseño no cuenta lo que queda bajo la pantalla */

    const routine = findRoutine(routineId);
    const day = routine ? findDay(routine, dayId) : null;
    if (!day) return;

    const track = document.createElement("div");
    track.className = "workout-track";
    day.exercises.forEach(exercise => track.appendChild(buildExerciseCard(routineId, dayId, exercise.id)));

    /* entreno extraordinario: se pueden añadir ejercicios ahí mismo */
    if (routineId === EXTRA_ROUTINE_ID && day.exercises.length < MAX_EXERCISES_PER_DAY) {
        track.appendChild(addSquare("Añadir ejercicio", () => addRoutineExercise(routineId, dayId, id => { refreshWorkout(); scrollWorkoutTo(id); }), "add-wide workout-add"));
    }
    /* rutina normal: al final, los ejercicios extra de hoy (reemplazan a los que no se hicieron) y el botón para añadir más */
    const extraDay = routineId !== EXTRA_ROUTINE_ID ? extraDayFor(getWorkoutDateKey()) : null;
    if (routineId !== EXTRA_ROUTINE_ID) {
        (extraDay ? extraDay.exercises : []).forEach(ex => track.appendChild(buildExerciseCard(EXTRA_ROUTINE_ID, extraDay.id, ex.id)));
        if (!extraDay || extraDay.exercises.length < MAX_EXERCISES_PER_DAY) {
            track.appendChild(addSquare("Añadir ejercicio extra", () => {
                const xd = ensureExtraDay(getWorkoutDateKey());
                addRoutineExercise(EXTRA_ROUTINE_ID, xd.id, id => { refreshWorkout(); scrollWorkoutTo(id); }, day.name);
            }, "add-wide workout-add"));
        }
    }
    container.appendChild(track);

    /* alto de cada tarjeta: caben 2 y media */
    const gap = 10;
    track.style.setProperty("--card-h", `${Math.max(150, (container.clientHeight - 2 * gap) / 2.5)}px`);

    day.exercises.forEach(exercise => updateSemaphore(routineId, dayId, exercise.id));
    if (extraDay) extraDay.exercises.forEach(exercise => updateSemaphore(EXTRA_ROUTINE_ID, extraDay.id, exercise.id));

    workoutPage = Math.min(workoutPage, workoutStops().length - 1);
    setWorkoutOffset(workoutStops()[workoutPage] || 0, false);
    renderWorkoutDots();
}

/* Posiciones donde se detiene la lista: el inicio de cada tarjeta, sin pasar del final */
function workoutStops() {
    const container = document.getElementById("workoutExercises");
    const track = container.querySelector(".workout-track");
    if (!track) return [0];
    const max = Math.max(0, track.scrollHeight - container.clientHeight);
    const stops = [...track.children].map(c => Math.min(c.offsetTop, max));
    return [...new Set(stops.map(v => Math.round(v)))].sort((a, b) => a - b);
}

function setWorkoutOffset(y, animate) {
    const track = document.querySelector("#workoutExercises .workout-track");
    if (!track) return Promise.resolve();
    track.getAnimations().forEach(a => a.cancel());
    const from = track._y || 0;
    track._y = y;
    track.style.transform = `translateY(${-y}px)`;
    if (!animate) return Promise.resolve();
    return track.animate([{ transform: `translateY(${-from}px)` }, { transform: `translateY(${-y}px)` }],
        { duration: 340 * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)" }).settled;
}

/* En vez de puntos, una flecha hacia abajo (como ">" girado) del mismo ancho que ocuparían los puntos;
   solo aparece si todavía hay más ejercicios abajo */
function renderWorkoutDots() {
    const box = document.getElementById("workoutDots");
    const total = workoutStops().length;
    const more = total > 1 && workoutPage < total - 1;
    const w = total * 7 + (total - 1) * 6;
    /* recordar en qué ejercicio va (para volver ahí) */
    if (!viewDate() && activeWorkout.routineId && document.getElementById("workout").classList.contains("active")) {
        writeResume({ workout: { routineId: activeWorkout.routineId, dayId: activeWorkout.dayId, page: workoutPage } });
    }
    box.innerHTML = more
        ? `<svg class="more-arrow" width="${w}" height="7" viewBox="0 0 ${w} 7" aria-label="Hay más abajo"><polyline points="1,1 ${w / 2},6 ${w - 1},1"/></svg>`
        : "";
}

function shiftWorkoutPage(direction) {
    const stops = workoutStops();
    workoutPage = Math.max(0, Math.min(stops.length - 1, workoutPage + direction));
    renderWorkoutDots();
    return setWorkoutOffset(stops[workoutPage], true);
}

/* Lleva la lista hasta un ejercicio (por ejemplo, el recién añadido) */
function scrollWorkoutTo(exerciseId) {
    const card = document.querySelector(`#workoutExercises [data-exercise="${exerciseId}"]`);
    if (!card) return;
    const stops = workoutStops();
    let i = stops.findIndex(v => v >= Math.min(card.offsetTop, stops[stops.length - 1]));
    if (i < 0) i = stops.length - 1;
    workoutPage = i;
    renderWorkoutDots();
    setWorkoutOffset(stops[i], true);
}

function getWorkoutExercise(routineId, dayId, exerciseId) {
    const day = findDay(findRoutine(routineId), dayId);
    return day ? day.exercises.find(e => e.id === exerciseId) : undefined;
}

/* Tarjeta de Entreno:
     Press banca                              ● Faltan reps
     [ 80 | kg/lb ] × 4 × 8–12  │  figura de      ← plan del día
       I    II   III   IV       │  cristal        ← series teñidas según su estado (4 por fila)
       V                        │  haciendo el
                                │  ejercicio
     [ + Añadir serie extra ]                     ← siempre dorada (progreso) */
const SERIE_LABEL = { green: "En meta", gold: "Superado", red: "Faltan reps", pending: "Sin empezar" };

function buildExerciseCard(routineId, dayId, exerciseId) {
    const ex = () => getWorkoutExercise(routineId, dayId, exerciseId);
    const e0 = ex();
    const key = getWorkoutDateKey();
    const log = readExerciseLog(routineId, key, e0);
    const ranges = targetsFor(routineId, key, e0);

    const card = document.createElement("div");
    card.className = "exercise wb-card";
    card.dataset.exercise = exerciseId;

    const head = document.createElement("div");
    head.className = "wb-head";
    const name = document.createElement("div");
    name.className = "exercise-name";
    name.textContent = e0.name;
    const badge = document.createElement("span");
    badge.className = "wb-badge";
    badge.id = `badge-${exerciseId}`;
    badge.innerHTML = `<i></i><span></span>`;
    const nameRow = document.createElement("div");
    nameRow.className = "ex-name-row";
    nameRow.append(name, exerciseGear(routineId, dayId, exerciseId, ex => {
        name.textContent = ex.name;
        figure.innerHTML = exerciseFigure(ex.name, ex.fig);
        renderSeriesPanel();
    }));
    head.append(nameRow, badge);

    /* Plan del día: peso (editable) × series × reps */
    const plan = document.createElement("div");
    plan.className = "wb-plan";
    const kgBox = document.createElement("div");
    kgBox.className = "rx-kg wb-kg";
    const kgValue = document.createElement("div");
    kgValue.className = "kg-value";
    kgValue.id = `kg-${exerciseId}`;
    kgValue.textContent = String(log.kg);
    /* La unidad solo se muestra (se cambia en Rutinas): así la fila del plan mide siempre lo mismo que las 4 series */
    const unitCap = document.createElement("small");
    unitCap.className = "wb-unit";
    unitCap.textContent = unitOf(e0);
    /* Caben 3 dígitos; con decimales (22.5, 102.5) la cifra se achica un poco para no salirse */
    const fitKg = () => kgValue.classList.toggle("long", kgValue.textContent.trim().length > 3);
    fitKg();
    new MutationObserver(fitKg).observe(kgValue, { childList: true, subtree: true, characterData: true });
    attachValueSwipe(kgValue, dir => changeWorkoutKg(routineId, dayId, exerciseId, dir * KG_STEP), () => openStepper({
        title: e0.name,
        subtitle: "Peso",
        unit: () => unitOf(ex()),
        read: () => String(readExerciseLog(routineId, getWorkoutDateKey(), ex()).kg),
        step: dir => changeWorkoutKg(routineId, dayId, exerciseId, dir * KG_STEP),
        onEdit: text => { const n = parseAmount(text); if (n === null) return "x"; setWorkoutKg(routineId, dayId, exerciseId, n); return ""; },
        /* extraordinario: la unidad se cambia aquí mismo (no tiene editor en Rutinas) */
        extra: routineId === EXTRA_ROUTINE_ID ? {
            label: () => `Cambiar a ${unitOf(ex()) === "lb" ? "kg" : "lb"}`,
            onClick: () => { const e = ex(); e.unit = unitOf(e) === "lb" ? "kg" : "lb"; saveState(); unitCap.textContent = unitOf(e); return false; }
        } : null,
        onClose: refreshWorkout
    }), VALUE_STEP_PX, { area: kgBox });                   /* todo el cuadro, con "kg" */
    kgBox.append(kgValue, unitCap);

    const planValue = (value, caption) => {
        const d = document.createElement("div");
        d.className = "wb-pv";
        d.innerHTML = `<b></b><small>${caption}</small>`;
        d.querySelector("b").textContent = value;
        return d;
    };
    const times = () => { const t = document.createElement("span"); t.className = "rx-times wb-times"; t.textContent = "×"; return t; };
    /* Entreno extraordinario: solo el peso (sin series ni rango de reps); las series son las que se añadan */
    const free = routineId === EXTRA_ROUTINE_ID;
    if (free) {
        plan.classList.add("free");
        plan.append(kgBox);
        const xBtn = document.createElement("span");
        xBtn.className = "day-delete-x wb-x";
        xBtn.textContent = "✕";
        keyButton(xBtn, "Quitar ejercicio");
        xBtn.onclick = e => { e.stopPropagation(); deleteRoutineExercise(routineId, dayId, exerciseId, refreshWorkout); };
        head.appendChild(xBtn);
    } else {
        const setsPv = planValue(String(e0.series.length), "Series");
        const repsPv = planValue(fmtRange(ranges[0] || rangeOf(e0)), "Reps");
        plan.append(kgBox, times(), setsPv, times(), repsPv);
    }

    const seriesRow = document.createElement("div");
    seriesRow.className = "wb-sets";
    seriesRow.id = `series-row-${exerciseId}`;

    /* izquierda: plan y series (4 por fila) · derecha: la figura de cristal haciendo el ejercicio */
    const left = document.createElement("div");
    left.className = "wb-left";
    left.append(plan, seriesRow);
    const figure = document.createElement("div");
    figure.className = "wb-figure";
    figure.innerHTML = exerciseFigure(e0.name, e0.fig);
    const body = document.createElement("div");
    body.className = "wb-body";
    body.append(left, figure);

    card.append(head, body);

    renderWorkoutSeries(routineId, dayId, exerciseId, card);
    return card;
}

function renderWorkoutSeries(routineId, dayId, exerciseId, cardEl) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const key = getWorkoutDateKey();
    const log = readExerciseLog(routineId, key, ex);
    const row = (cardEl || document.querySelector(`.exercise[data-exercise="${exerciseId}"]`))
        .querySelector(`#series-row-${exerciseId}`);

    row.innerHTML = "";
    const regular = ex.series.length;
    const free = routineId === EXTRA_ROUTINE_ID;   /* extraordinario: sin metas, sin series extra; solo "Añadir serie" */

    log.reps.forEach((reps, index) => {
        const isExtra = !free && index >= regular;
        const wrap = document.createElement("div");
        wrap.className = "wb-serie" + (isExtra ? " extra" : "");
        wrap.dataset.i = index;
        wrap.innerHTML = `
            <span class="serie-label">${isExtra ? "+" : ""}${toRoman(index + 1)}</span>
            <div class="reps-value">${reps}</div>
            ${log.kgs && log.kgs[index] != null ? `<span class="serie-kg" title="Peso de esta serie">${fmtNum(log.kgs[index], 2)}</span>` : ""}
        `;
        const valueBox = wrap.querySelector(".reps-value");
        const current = () => readExerciseLog(routineId, getWorkoutDateKey(), getWorkoutExercise(routineId, dayId, exerciseId));
        attachValueSwipe(valueBox, dir => changeWorkoutReps(routineId, dayId, exerciseId, index, dir, valueBox), () => openStepper({
            title: ex.name,
            subtitle: free ? `Serie ${toRoman(index + 1)} · repeticiones`
                : isExtra
                ? `Serie extra ${toRoman(index + 1)} · repeticiones (cuenta como progreso)`
                : `Serie ${toRoman(index + 1)} · repeticiones (meta ${fmtRange(targetsFor(routineId, getWorkoutDateKey(), ex)[index] || rangeOf(ex))})`,
            firstLabel: "Reps",
            read: () => String(current().reps[index] ?? 0),
            /* a la derecha, el peso de solo esta serie (las demás siguen con el del ejercicio) */
            second: {
                label: unitOf(ex) === "lb" ? "Peso lb" : "Peso kg",
                read: () => fmtNum(serieKg(current(), index), 2),
                step: dir => changeSerieKg(routineId, dayId, exerciseId, index, dir * KG_STEP),
                editMode: "decimal",
                onEdit: text => { const n = parseAmount(text); if (n === null) return "x"; setSerieKg(routineId, dayId, exerciseId, index, n); return ""; }
            },
            step: dir => changeWorkoutReps(routineId, dayId, exerciseId, index, dir, null),
            editMode: "numeric",
            onEdit: text => { const n = parseAmount(text, { integer: true, max: 999 }); if (n === null) return "x"; setWorkoutReps(routineId, dayId, exerciseId, index, n, false); return ""; },
            extra: free
                ? (regular > 1 ? { label: "Quitar serie", onClick: () => { removeFreeSerie(routineId, dayId, exerciseId, index); return true; } } : null)
                : isExtra
                ? { label: "Quitar serie extra", onClick: () => { removeExtraSerie(routineId, dayId, exerciseId, index); return true; } }
                : (index < log.reps.length - 1 ? { label: "Rellenar", onClick: () => { setWorkoutReps(routineId, dayId, exerciseId, index, current().reps[index], true); return true; } } : null),
            onClose: refreshWorkout
        }), VALUE_STEP_PX, { area: wrap, glow: valueBox });  /* toda la serie, con su número romano */
        row.appendChild(wrap);
    });

    /* "+" con forma de serie, junto a las demás: añade una serie extra (máximo 8 en total) */
    if (log.reps.length < MAX_SERIES_PER_EXERCISE) {
        const add = document.createElement("div");
        add.className = "wb-serie wb-add-serie";
        add.innerHTML = `<span class="serie-label">${free ? "Serie" : "Extra"}</span>`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "reps-value wb-add-btn";
        btn.setAttribute("aria-label", free ? "Añadir serie" : "Añadir serie extra");
        btn.textContent = "+";
        btn.onclick = () => (free ? addFreeSerie : addExtraSerie)(routineId, dayId, exerciseId);
        add.appendChild(btn);
        row.appendChild(add);
    }

    updateSemaphore(routineId, dayId, exerciseId);
}

function addExtraSerie(routineId, dayId, exerciseId) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    const regular = ex.series.length;
    if (regular + (log.extra || 0) >= MAX_SERIES_PER_EXERCISE) return;
    log.reps = Array.from({ length: regular + (log.extra || 0) }, (_, i) => log.reps[i] || 0).concat(0);
    log.extra = (log.extra || 0) + 1;
    saveState();
    refreshWorkout();
    const card = document.querySelector(`.exercise[data-exercise="${exerciseId}"]`);
    const added = card && [...card.querySelectorAll(".wb-serie:not(.wb-add-serie)")].pop();
    if (added) { added.animate([{ opacity: 0, transform: "scale(.8)" }, { opacity: 1, transform: "none" }], { duration: 300 * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)" }); glowOnce(added.querySelector(".reps-value")); }
}

/* Extraordinario: "+" añade una serie normal (sin meta) y se puede quitar cualquiera, dejando al menos una */
function addFreeSerie(routineId, dayId, exerciseId) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    if (ex.series.length >= MAX_SERIES_PER_EXERCISE) return;
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    ex.series.push({ min: 0, max: 0 });
    log.reps = Array.from({ length: ex.series.length }, (_, i) => log.reps[i] || 0);
    saveState();
    refreshWorkout();
    const card = document.querySelector(`.exercise[data-exercise="${exerciseId}"]`);
    const added = card && [...card.querySelectorAll(".wb-serie:not(.wb-add-serie)")].pop();
    if (added) { added.animate([{ opacity: 0, transform: "scale(.8)" }, { opacity: 1, transform: "none" }], { duration: 300 * NAV_SPEED, easing: "cubic-bezier(.2,.8,.2,1)" }); glowOnce(added.querySelector(".reps-value")); }
}

function removeFreeSerie(routineId, dayId, exerciseId, index) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    if (ex.series.length <= 1) return;
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    ex.series.splice(index, 1);
    log.reps.splice(index, 1);
    if (log.kgs) {
        const kgs = {};
        for (const i in log.kgs) { const n = Number(i); if (n < index) kgs[n] = log.kgs[i]; else if (n > index) kgs[n - 1] = log.kgs[i]; }
        if (Object.keys(kgs).length) log.kgs = kgs; else delete log.kgs;
    }
    saveState();
}

function removeExtraSerie(routineId, dayId, exerciseId, index) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    if (!log.extra || index < ex.series.length) return;
    log.reps.splice(index, 1);
    log.extra -= 1;
    /* los pesos propios de las series que siguen se corren un lugar */
    if (log.kgs) {
        const kgs = {};
        for (const i in log.kgs) { const n = Number(i); if (n < index) kgs[n] = log.kgs[i]; else if (n > index) kgs[n - 1] = log.kgs[i]; }
        if (Object.keys(kgs).length) log.kgs = kgs; else delete log.kgs;
    }
    saveState();
}

/* La unidad (kg / lb) es solo un texto de cada ejercicio: nunca convierte los números */
const unitOf = ex => (ex && ex.unit === "lb" ? "lb" : "kg");

/* Números escritos a mano: acepta coma o punto. Devuelve null si no sirve. */
function parseAmount(text, { integer = false, max = 9999 } = {}) {
    const n = parseFloat(String(text).replace(",", "."));
    if (isNaN(n) || n < 0 || n > max) return null;
    return integer ? Math.round(n) : Math.round(n * 100) / 100;
}

function setWorkoutKg(routineId, dayId, exerciseId, value) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex).kg = value;
    if (!selectedDate) ex.kg = value;
    saveState();
}

/* Pone `value` repeticiones en la serie `index` y, si fill = true, también en todas las siguientes */
function setWorkoutReps(routineId, dayId, exerciseId, index, value, fill) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    const total = ex.series.length + (log.extra || 0);
    for (let i = index; i < total; i++) { if (i === index || fill) log.reps[i] = value; }
    saveState();
    updateSemaphore(routineId, dayId, exerciseId);
    renderSeriesPanel();
}

/* Si el ejercicio ya tiene registro de hoy, su peso se actualiza para que Entreno y Rutina coincidan */
function syncKgToToday(routineId, exercise) {
    const logged = state.logs[routineId]?.[dateKey()]?.exercises?.[exercise.id];
    if (logged) logged.kg = exercise.kg;
}

function changeWorkoutKg(routineId, dayId, exerciseId, delta) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    const before = log.kg;
    log.kg = Math.max(0, log.kg + delta);
    if (!selectedDate) ex.kg = log.kg;   /* el peso de hoy también queda en la rutina (los días pasados no la tocan) */
    saveState();
    const box = document.getElementById(`kg-${exerciseId}`);
    if (box && log.kg !== before) animateValue(box, delta > 0 ? 1 : -1, String(log.kg));
}

/* Peso de una serie: el suyo propio si se le puso, si no el del ejercicio */
const serieKg = (log, index) => (log.kgs && log.kgs[index] != null ? log.kgs[index] : log.kg);

/* Peso propio de una sola serie; las demás siguen con el peso del ejercicio. Igual al del ejercicio = sin peso propio */
function setSerieKg(routineId, dayId, exerciseId, index, value) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    const v = Math.max(0, Math.round(value * 100) / 100);
    if (v === log.kg) { if (log.kgs) delete log.kgs[index]; }
    else (log.kgs ||= {})[index] = v;
    if (log.kgs && !Object.keys(log.kgs).length) delete log.kgs;
    saveState();
}
const changeSerieKg = (routineId, dayId, exerciseId, index, delta) => {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    setSerieKg(routineId, dayId, exerciseId, index, Math.max(0, serieKg(log, index) + delta));
};

function changeWorkoutReps(routineId, dayId, exerciseId, index, delta, valueBox) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const log = ensureExerciseLog(routineId, getWorkoutDateKey(), dayId, ex);
    const before = log.reps[index] || 0;
    log.reps[index] = Math.max(0, before + delta);
    saveState();

    if (valueBox && log.reps[index] !== before) animateValue(valueBox, delta > 0 ? 1 : -1, String(log.reps[index]));
    updateSemaphore(routineId, dayId, exerciseId);
    renderSeriesPanel();
}

function toRoman(number) {
    const romans = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
    return romans[number - 1] || number;
}

/* =========================================================
    SEMÁFORO (verde / dorado / rojo)
========================================================= */

function updateSemaphore(routineId, dayId, exerciseId) {
    const ex = getWorkoutExercise(routineId, dayId, exerciseId);
    const badge = document.getElementById(`badge-${exerciseId}`);
    if (!badge || !ex) return;

    const key = getWorkoutDateKey();
    const ranges = targetsFor(routineId, key, ex);
    const reps = readExerciseLog(routineId, key, ex).reps;
    /* extraordinario: sin metas → solo verde (hecho) o sin empezar */
    const free = routineId === EXTRA_ROUTINE_ID;
    const marked = reps.filter(r => r > 0).length;
    const status = free ? (marked === 0 ? "pending" : "green") : exerciseStatus(ranges, reps);

    badge.className = `wb-badge ${status}`;
    badge.querySelector("span").textContent = free
        ? (marked === 0 ? "Sin empezar" : `${marked} ${marked === 1 ? "serie" : "series"}`)
        : SERIE_LABEL[status];

    const row = document.getElementById(`series-row-${exerciseId}`);
    if (row) row.querySelectorAll(".wb-serie").forEach(el => {
        const i = Number(el.dataset.i);
        const st = free ? (reps[i] > 0 ? "green" : "") : i >= ex.series.length ? "gold" : serieStatus(ranges[i] || rangeOf(ex), reps[i]);
        el.classList.remove("green", "gold", "red");
        if (st) el.classList.add(st);
    });
}
