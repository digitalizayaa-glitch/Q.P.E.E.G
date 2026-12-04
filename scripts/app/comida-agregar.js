/* =========================================================
    COMIDA — agregar: buscador, cantidades, comida rápida y dar el día
========================================================= */

/* ---------- agregar ---------- */

const FREQUENT_MIN = 4;                       /* "más de 3 veces" */
const FREQUENT_WINDOW = 3 * 24 * 3600 * 1000; /* 3 días sin agregarla → deja de ser frecuente */

/* Comidas agregadas más de 3 veces y usadas en los últimos 3 días, de la más usada a la menos */
function frequentFoods(now = Date.now()) {
    const stats = new Map();
    const log = (state.food && state.food.log) || {};
    for (const day in log) {
        const dayTs = parseKey(day).getTime() + 12 * 3600 * 1000;
        for (const e of log[day]) {
            if (!e.n || !(FOOD_GROUP[e.g] || (e.g === FAST_GROUP && FAST_FOOD_BY_KEY.has(e.n)))) continue;
            const key = e.g + "|" + e.n;
            const s = stats.get(key) || { g: e.g, n: e.n, count: 0, last: 0 };
            s.count++;
            s.last = Math.max(s.last, e.ts || dayTs);
            stats.set(key, s);
        }
    }
    return [...stats.values()]
        .filter(s => s.count >= FREQUENT_MIN && now - s.last <= FREQUENT_WINDOW)
        .sort((a, b) => b.count - a.count || b.last - a.last)
        .slice(0, 8)
        .map(s => s.g === FAST_GROUP
            ? { g: FAST_GROUP, fk: s.n }
            : { g: s.g, item: (FOOD_CATALOG[s.g] || []).find(i => i[0] === s.n) || [s.n, "1 porción"] });
}

/* Los alimentos de FOOD_RECENT, ya ubicados en su grupo (los que no se encuentren se omiten) */
function recentFoods() {
    return FOOD_RECENT.map(name => {
        if (FAST_FOOD_BY_KEY.has(name)) return { g: FAST_GROUP, fk: name };
        for (const g of Object.keys(FOOD_CATALOG)) {
            const item = FOOD_CATALOG[g].find(i => i[0] === name);
            if (item) return { g, item };
        }
        return null;
    }).filter(Boolean);
}

/* draft (opcional): armar o editar una comida guardada ({ id?, name?, items: [...] }); lo elegido va al borrador */
function openFoodPicker(groupKey, draft = null) {
    const keys = groupKey ? [groupKey] : FOOD_GROUPS.map(g => g.k);
    const picked = new Map();                 /* lo agregado en este menú (clave → { id, qty }): se pinta con el color de la app */
    const sink = draft ? draftSink(draft) : FOOD_DAY_SINK;
    if (draft) draft.items.forEach(e => picked.set(e.g + "|" + e.n, { id: e.id, qty: e.q ?? e.p }));
    const keyOf = v => (v.meal ? "meal|" + v.meal : v.g + "|" + (v.fk || v.item[0]));
    const asItem = (g, item) => ({ label: item[0], sub: item[1], value: { g, item } });
    const fastItem = key => {
        const { item } = FAST_FOOD_BY_KEY.get(key);
        return { label: key, sub: `1 ${item[1]} · ${fmtNum(item[3], 0)} kcal`, value: { g: FAST_GROUP, fk: key } };
    };

    const frequent = frequentFoods().filter(f => f.g === FAST_GROUP ? !groupKey : keys.includes(f.g));
    const groups = keys.map(k => ({
        title: groupKey ? null : FOOD_GROUP[k].name,
        items: FOOD_CATALOG[k].map(item => asItem(k, item))
    }));
    if (!groupKey) {
        FAST_FOOD.forEach(({ chain, items, super: market, drink }) => groups.push({
            title: `${drink ? "Bebidas" : market ? "Supermercado" : "Comida rápida"} · ${chain}`,
            items: items.map(it => fastItem(`${chain} · ${it[0]}`))
        }));
    }
    /* Recientes: lo agregado al catálogo en la última actualización (debajo de Frecuentes) */
    const recent = recentFoods().filter(f => f.g === FAST_GROUP ? !groupKey : keys.includes(f.g));
    if (recent.length) groups.unshift({ title: "Recientes", items: recent.map(f => f.g === FAST_GROUP ? fastItem(f.fk) : asItem(f.g, f.item)) });
    if (frequent.length) groups.unshift({ title: "Frecuentes", items: frequent.map(f => f.g === FAST_GROUP ? fastItem(f.fk) : asItem(f.g, f.item)) });
    /* Comidas guardadas, primero (no al armar una) */
    if (!groupKey && !draft) groups.unshift({ title: "Guardadas", items: [
        ...savedMeals().map(m => ({ label: m.name, sub: `${m.items.length} ${m.items.length === 1 ? "alimento" : "alimentos"} · ${fmtNum(foodTotals(m.items).kcal, 0)} kcal`, value: { meal: m.id } })),
        { label: "+ Nueva comida guardada", sub: "Elige los alimentos y sus cantidades", value: { meal: "new" } }
    ] });

    const pick = (v, refresh) => {
        if (v.meal) {
            closePicker();
            if (v.meal === "new") openMealBuilder();
            else { const m = savedMeals().find(x => x.id === v.meal); if (m) askSavedMeal(m); }
            return;
        }
        const key = keyOf(v);
        /* Si ya se agregó en este menú (y sigue registrado), se abre en esa cantidad para corregirla */
        let existing = picked.get(key) || null;
        if (existing && !sink.entries().some(e => e.id === existing.id)) { picked.delete(key); existing = null; }
        const done = res => {
            if (res) picked.set(key, res); else picked.delete(key);
            refresh();
        };
        foodSink = draft ? sink : null;
        if (v.g === FAST_GROUP) askFastFood(v.fk, done, existing);
        else askFoodAmount(v.g, v.item, done, existing);
    };
    /* lo elegido en este menú que sigue registrado */
    const pickedEntries = () => [...picked.values()].map(p => sink.entries().find(e => e.id === p.id)).filter(Boolean);

    openPicker({
        title: draft ? (draft.id ? `Editar: ${draft.name}` : "Nueva comida guardada") : groupKey ? FOOD_GROUP[groupKey].name : "Agregar comida",
        footer: () => {
            const list = pickedEntries();
            if (draft) return [
                ...(draft.id ? [{ label: "Borrar", cls: "danger", onClick: () => deleteSavedMeal(draft.id) }] : []),
                ...(list.length ? [{ label: `Guardar comida (${list.length})`, cls: "accent", onClick: () => saveMealFrom(list, draft) }] : [])
            ];
            /* varios elegidos: guardarlos como una comida */
            return list.length >= 2 ? [{ label: "Guardar como comida", cls: "accent", onClick: () => saveMealFrom(list) }] : [];
        },
        searchable: true,
        keepOpen: true,
        itemClass: v => picked.has(keyOf(v)) ? "picked" : "",
        groups,
        filters: [
            { label: "Todos" },
            ...(frequent.length ? [{ label: "Frecuentes", match: t => t === "Frecuentes" }] : []),
            ...(recent.length ? [{ label: "Recientes", match: t => t === "Recientes" }] : []),
            ...(groupKey ? [] : FOOD_GROUPS.map(g => ({ label: g.name, match: t => t === g.name }))),
            ...(groupKey ? [] : [
                { label: "Comida rápida", match: t => t.startsWith("Comida rápida") },
                { label: "Supermercado", match: t => t.startsWith("Supermercado") },
                { label: "Bebidas", match: t => t.startsWith("Bebidas") }
            ])
        ],
        createLabel: "Porciones sueltas",
        onPick: pick,
        onCreate: query => {
            const loose = g => {
                if (draft) { foodSink = sink; askFoodAmount(g, [query || FOOD_GROUP[g].name, "1 porción"], () => openFoodPicker(groupKey, draft)); return; }
                askFoodAmount(g, [query || FOOD_GROUP[g].name, "1 porción"]);
            };
            if (groupKey) { loose(groupKey); return; }
            openPicker({
                title: "¿De qué grupo?",
                groups: [{ items: FOOD_GROUPS.map(g => ({ label: g.name, sub: `≈ ${fmtNum(groupKcal(g), 0)} kcal`, value: g.k })) }],
                onPick: loose
            });
        },
        emptyText: "Sin alimentos"
    });
}

/* Cuadro de cantidad común. Con "existing" ({ id, qty }) abre en la cantidad ya agregada en este menú:
   se puede subir, bajar o dejar en 0 para quitarla. done({ id, qty }) al guardar, done(null) al quitar. */
/* unitOne: la unidad en singular, para 1 o menos ("1 rebanada", "2 rebanadas") */
/* Ficha de un alimento, por 1 unidad de lo que cuenta el número:
     1 taza (250 ml) = 1 lácteo · 0,5 grasa        ← equivalencia, siempre en un renglón
     128 kcal                                      ← un poco más chico
     Carbohidratos 12 g · Proteína 8 g · Grasa 5 g  ← 3 columnas: macros, fibra, azúcar, sodio, edulcorante */
function foodFacts(equiv, entry) {
    const t = foodTotals([entry]);
    const pt = hasOwnKcal(entry) && entry.pt ? entry.pt : { [entry.g]: entry.p };
    const wrap = el("div", "food-facts");
    const line = el("div", "food-facts-eq");
    line.textContent = `${equiv} = ${portionsText(pt)}`;
    const kcal = el("div", "food-facts-kcal");
    kcal.textContent = `${fmtNum(t.kcal, 0)} kcal`;
    const grid = el("div", "food-facts-grid");
    const cell = (label, value) => { const c = el("span", "", `${label} <b></b>`); c.querySelector("b").textContent = value; grid.appendChild(c); };
    cell("Carbohidratos", `${fmtNum(t.c, 1)} g`);
    cell("Proteína", `${fmtNum(t.p, 1)} g`);
    cell("Grasa", `${fmtNum(t.f, 1)} g`);
    if (t.x.fb > 0) cell("Fibra", `${fmtNum(t.x.fb, 1)} g`);
    if (t.x.az > 0) cell("Azúcar añad.", `${fmtNum(t.x.az, 1)} g`);
    if (t.x.na > 0) cell("Sodio", `${fmtNum(t.x.na, 0)} mg`);
    if (t.x.ed > 0) cell("Edulcorante", t.x.ed === 1 ? "Sí" : `${fmtNum(t.x.ed, 2)} porc.`);
    wrap.append(line, kcal, grid);
    /* la equivalencia no se parte: si no cabe, la letra se achica */
    requestAnimationFrame(() => {
        let size = parseFloat(getComputedStyle(line).fontSize) || 15;
        while (line.scrollWidth > line.clientWidth + 1 && size > 10) { size -= 0.5; line.style.fontSize = size + "px"; }
    });
    return wrap;
}

function amountStepper({ title, subtitle, unit, unitOne, existing, makeEntry, done, equiv }) {
    /* adónde va: el día, o el borrador de una comida guardada (foodSink, puesto por quien abre) */
    const sink = foodSink || FOOD_DAY_SINK;
    foodSink = null;
    let qty = existing ? existing.qty : 1;
    const allowZero = !!existing;
    openStepper({
        title,
        subtitle,
        subNode: equiv ? foodFacts(equiv, makeEntry(1)) : null,
        unit: () => (!unit ? "" : unitOne && qty > 0 && qty <= 1 ? unitOne : unit),
        doneLabel: existing ? "Guardar" : "Agregar",
        cancelLabel: "Cancelar",
        read: () => fmtNum(qty, 2),
        step: dir => { qty = stepByOne(qty, dir, allowZero); },
        onEdit: text => {
            const n = parseAmount(text, { max: 99 });
            if (n === null || n < 0 || (n === 0 && !allowZero)) return "x";
            qty = n;
            return "";
        },
        onClose: confirmed => {
            if (!confirmed) return;
            if (existing && qty === 0) {
                sink.remove(existing.id);
                renderFood();
                if (done) done(null);
                return;
            }
            const entry = makeEntry(qty);
            const id = existing ? existing.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            if (existing) sink.update(id, entry);
            else sink.add(Object.assign({ id }, entry));
            renderFood();
            if (done) done({ id, qty });
        }
    });
}

function askFoodAmount(groupKey, item, done, existing) {
    /* la calibración ({ k, c, p, f, pt }) va al final de la línea: no es la unidad */
    const [name, equiv, unit, per] = item.filter(x => !x || typeof x !== "object");
    const perUnit = per || 1;
    const unitName = unit || "porciones";
    const cal = FOOD_CALIBRATION[name] || null;    /* alimentos calibrados: calorías reales y porciones en varios grupos */
    /* porciones sueltas ("1 porción" a secas): cuánto vale una porción de ese grupo, sin repetir "porción" */
    const loose = !unit && equiv === "1 porción";
    amountStepper({
        title: name,
        equiv: loose ? "1 porción" : equiv,   /* "1 taza (250 ml)", "1 rebanada (31 g)"… */
        unit: "",   /* la ficha ya dice qué cuenta el número (porción, rebanada, lata…) */
        unitOne: unit ? unit.replace(/s$/, "") : "porción",   /* latas, scoops, rebanadas */
        existing,
        done,
        makeEntry: qty => ({
            n: name,
            g: groupKey,
            p: qty * perUnit,
            q: qty,
            t: `${fmtNum(qty, 2)} ${qty === 1 ? unitName.replace(/(ciones|s)$/, m => m === "ciones" ? "ción" : "") : unitName}`,
            ...(cal ? { k: cal.k, mc: cal.c, mp: cal.p, mf: cal.f, pt: cal.pt } : {})
        })
    });
}

/* ---------- comida rápida ---------- */

function askFastFood(key, done, existing) {
    const { item } = FAST_FOOD_BY_KEY.get(key);
    const [name, unit, plural, kcal, c, p, f] = item;
    const pt = item[7] || fastPortions(c, p, f);
    amountStepper({
        title: name,
        equiv: `1 ${unit}`,
        unit: "",
        unitOne: unit,
        existing,
        done,
        makeEntry: qty => ({
            n: key, g: FAST_GROUP, p: qty, q: qty, k: kcal, mc: c, mp: p, mf: f, pt,
            t: `${fmtNum(qty, 2)} ${qty === 1 ? unit : plural}`
        })
    });
}

/* ---------- dar el día (volumen sucio) ----------
   Para días en que se come fuera de lo común y no se puede contar: un solo deslizable con las calorías
   a sumar (de 200 en 200); el subtítulo dice al momento en cuánto queda el día. Se guarda como una entrada
   "Volumen sucio" (sin macros: no se conocen). Si ya se dio el día, el mismo botón permite quitarlo. */
const DIRTY_STEP = 200;

async function giveTheDay() {
    const entries = foodEntries();
    const given = entries.find(e => e.g === FREE_GROUP);
    if (given) {
        const ok = await askConfirm({
            title: "Quitar el volumen sucio",
            message: `Se quitarán las ${fmtNum(entryKcal(given), 0)} kcal de volumen sucio de este día.`,
            confirmLabel: "Quitar"
        });
        if (!ok) return;
        removeFoodEntry(given.id);
        renderFood();
        return;
    }
    const goal = nutritionPlan().kcal;
    const now = Math.round(foodTotals(entries).kcal);
    /* empieza en lo que falta para la meta (redondeado a 200); si ya llegaste, en 600 */
    let kcal = Math.max(DIRTY_STEP, Math.round(Math.max(goal - now, 600) / DIRTY_STEP) * DIRTY_STEP);
    openStepper({
        title: "Volumen sucio",
        subtitle: "",
        unit: () => `Calorías totales: ${fmtNum(now + kcal, 0)} kcal`,   /* cómo queda el día */
        read: () => String(kcal),
        suffix: " kcal",
        step: dir => { kcal = Math.min(10000, Math.max(DIRTY_STEP, kcal + dir * DIRTY_STEP)); },
        editMode: "numeric",
        onEdit: text => { const n = parseAmount(text, { integer: true, max: 10000 }); if (n === null || n <= 0) return "x"; kcal = n; return ""; },
        doneLabel: "Agregar",
        cancelLabel: "Cancelar",
        onClose: ok => {
            if (!ok) return;
            addFoodEntry({
                id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                n: "Volumen sucio", g: FREE_GROUP, p: 1, k: kcal, t: `+${fmtNum(kcal, 0)} kcal`
            });
            renderFood();
        }
    });
}
