/* Pruebas de la lógica pura de la app.  Ejecutar:  node --test tests/unit  */
const test = require("node:test");
const assert = require("node:assert/strict");
const QStore = require("../../scripts/core/almacenamiento.js");
const { loadApp } = require("./harness.js");

const app = loadApp();
/* Los objetos de la app vienen de otro "realm": se copian a JSON para compararlos con deepEqual */
const ev = expr => { const v = app(`JSON.stringify(${expr})`); return v === undefined ? undefined : JSON.parse(v); };
const call = (fn, ...args) => ev(`(${fn})(...${JSON.stringify(args)})`);

test("migración v1 → v2 añade metadatos sin tocar los datos", () => {
    const v1 = { routines: [{ id: "r1", name: "A", days: [] }], logs: {} };
    const out = QStore.migrate(v1);
    assert.equal(out.meta.schema, 2);
    assert.deepEqual(out.routines, v1.routines);
    assert.equal(v1.meta, undefined, "no modifica el objeto original");
});

test("datos de una versión más nueva no se rebajan", () => {
    const out = QStore.migrate({ meta: { schema: 9 }, routines: [] });
    assert.equal(out.meta.schema, 9);
});

test("cada migración registrada tiene número consecutivo hasta la versión actual", () => {
    const keys = Object.keys(QStore.MIGRATIONS).map(Number).sort((a, b) => a - b);
    assert.deepEqual(keys, Array.from({ length: QStore.SCHEMA_VERSION - 1 }, (_, i) => i + 2));
});

test("stateFrom repara datos dañados sin romper", () => {
    const s = call("stateFrom", {
        photo: "javascript:alert(1)",
        avatar: "desconocido",
        achievements: ["Correr 5 km", { t: "  " }, 42, { t: "Press 100", done: 1 }, "a", "b", "c", "d", "e"],
        routines: [{ id: "r1", name: "Rutina con un nombre larguísimo de más", days: [{ id: "d1", name: "Día", exercises: [
            { id: "e1", name: "Press", kg: -5, unit: "oz", series: [{ target: 8 }, { target: 12 }] }
        ] }] }, "basura", { sinId: true }],
        activeRoutineId: "no-existe",
        logs: { r1: { "2026-11-01": { dayId: "d1", exercises: { e1: { kg: 50, reps: [8, "x", -1], extra: 99 } } }, "fecha-mala": {} } },
        sports: { "2026-11-01": [{ n: "Correr", u: "km", v: 5 }, { n: "Mal", u: "millas", v: 1 }] }
    });
    assert.equal(s.photo, null);
    assert.equal(s.avatar, null);
    assert.equal(s.achievements.length, ev("ACH_MAX_TOTAL"));
    assert.deepEqual(s.achievements[0], { t: "Correr 5 km", done: false });
    assert.deepEqual(s.achievements[1], { t: "Press 100", done: true });
    assert.equal(s.routines.length, 1);
    assert.equal(s.routines[0].name.length, 24);
    const ex = s.routines[0].days[0].exercises[0];
    assert.equal(ex.kg, 0);
    assert.equal(ex.unit, "kg");
    assert.deepEqual(ex.series, [{ min: 8, max: 12 }, { min: 8, max: 12 }], "metas viejas → rango de la menor a la mayor");
    assert.equal(s.activeRoutineId, null);
    assert.deepEqual(Object.keys(s.logs.r1), ["2026-11-01"]);
    assert.deepEqual(s.logs.r1["2026-11-01"].exercises.e1.reps, [8, 0, 0]);
    assert.equal(s.logs.r1["2026-11-01"].exercises.e1.extra, ev("MAX_EXTRA_SERIES"));
    assert.ok(s.logs.r1["2026-11-01"].plan, "se congela el plan del día");
    assert.equal(s.sports["2026-11-01"].length, 1);
    assert.equal(s.meta.schema, 2);
    assert.ok(s.meta.device);
});

test("un ejercicio no pasa de MAX_SERIES_PER_EXERCISE series", () => {
    const many = Array.from({ length: 20 }, () => ({ min: 8, max: 10 }));
    const s = call("stateFrom", { routines: [{ id: "r", name: "R", days: [{ id: "d", name: "D", exercises: [{ id: "e", name: "X", series: many }] }] }] });
    assert.equal(s.routines[0].days[0].exercises[0].series.length, ev("MAX_SERIES_PER_EXERCISE"));
});

test("respaldo: exportar e importar deja los datos iguales", () => {
    app(`state = stateFrom({ routines: [{ id: "r1", name: "Push", days: [{ id: "d1", name: "Pecho", exercises: [{ id: "e1", name: "Press banca", kg: 60, unit: "kg", series: [{ min: 8, max: 12 }] }] }] }],
        logs: { r1: { "2026-11-02": { dayId: "d1", exercises: { e1: { kg: 60, reps: [10], extra: 0 } } } } } })`);
    const before = ev("state");
    const after = call("stateFrom", before);
    assert.deepEqual(after, before);
});

test("TDEE: fórmula de Mifflin-St Jeor sin % de grasa", () => {
    const t = call("calcTDEE", { sex: "m", age: 30, height: 180, weight: 80, activity: 1.55, bf: null });
    assert.equal(Math.round(t.bmr), 1780);
    assert.equal(Math.round(t.tdee), 2759);
    const f = call("calcTDEE", { sex: "f", age: 30, height: 165, weight: 60, activity: 1.2, bf: null });
    assert.equal(Math.round(f.bmr), Math.round(10 * 60 + 6.25 * 165 - 150 - 161));
});

test("TDEE: peso con el máximo muscular a 10, 13 y 16 % de grasa (mujeres 18, 21, 24)", () => {
    const m = call("calcTDEE", { sex: "m", age: 30, height: 180, weight: 80, activity: 1.55, bf: null });
    assert.deepEqual(m.weightsAtMax.map(x => x.bf), [10, 13, 16]);
    m.weightsAtMax.forEach(x => assert.ok(Math.abs(x.weight - m.leanMax / (1 - x.bf / 100)) < 1e-9));
    assert.ok(m.weightsAtMax[0].weight < m.weightsAtMax[1].weight && m.weightsAtMax[1].weight < m.weightsAtMax[2].weight);
    const f = call("calcTDEE", { sex: "f", age: 30, height: 165, weight: 60, activity: 1.2, bf: null });
    assert.deepEqual(f.weightsAtMax.map(x => x.bf), [18, 21, 24]);
});

test("TDEE: fórmula de Katch-McArdle con % de grasa", () => {
    const t = call("calcTDEE", { sex: "m", age: 30, height: 180, weight: 80, activity: 1.55, bf: 15 });
    assert.equal(Math.round(t.lean), 68);
    assert.equal(Math.round(t.bmr), Math.round(370 + 21.6 * 68));
});

test("plan de nutrición: objetivo aplica el factor y redondea a 10 kcal", () => {
    const profile = { sex: "m", age: 30, height: 180, weight: 80, activity: 1.55, bf: null };
    for (const [goal, factor] of [["maintain", 1], ["bulk", 1.1], ["cut", 0.8]]) {
        app(`state.nutrition = ${JSON.stringify({ profile, goal, diet: "mod" })}`);
        const plan = ev("nutritionPlan()");
        assert.equal(plan.kcal % 10, 0);
        assert.ok(Math.abs(plan.kcal - 2759 * factor) <= 5, goal);
        assert.equal(plan.water, 2750);
        for (const k in plan.goals) assert.ok(plan.goals[k] >= 1);
        const macroKcal = 4 * plan.macros.c + 4 * plan.macros.p + 9 * plan.macros.f;
        assert.ok(Math.abs(macroKcal - plan.kcal) / plan.kcal < 0.05, "los gramos de macros suman las calorías de la meta");
    }
});

test("macros: la dieta baja en carbos da menos carbohidratos y más proteína", () => {
    const profile = { sex: "m", age: 30, height: 180, weight: 80, activity: 1.55, bf: null };
    app(`state.nutrition = ${JSON.stringify({ profile, goal: "maintain", diet: "mod" })}`);
    const mod = ev("nutritionPlan().macros");
    app(`state.nutrition.diet = "low"`);
    const low = ev("nutritionPlan().macros");
    assert.ok(low.c < mod.c && low.p > mod.p && low.f > mod.f);
});

test("números romanos y rangos", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(n => call("toRoman", n)), ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"]);
    assert.equal(call("fmtRange", [8, 12]), "8–12");
    assert.equal(call("fmtRange", [10, 10]), "10");
});

test("fechas: clave AAAA-MM-DD ida y vuelta", () => {
    assert.match(ev("dateKey()"), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(ev(`dateKey(parseKey("2026-02-28"))`), "2026-02-28");
});

test("figuras: cada regla apunta a una pose que existe", () => {
    const missing = ev("FIGURE_RULES.map(r => r[1]).filter(k => !FIGURE_POSES[k])");
    assert.deepEqual([...missing], []);
    assert.equal(call("figureMoveFor", "Press banca"), "bench");
    assert.equal(call("figureMoveFor", "Ejercicio inventado"), "curl", "sin coincidencia usa la figura por defecto");
    assert.equal(call("figureMoveFor", "Sentadilla Hack"), "hacksquat");
    assert.equal(call("figureMoveFor", "Remo con apoyo al pecho o gironda"), "chestrow");
    assert.equal(call("figureMoveFor", "Curl de bíceps con barra Z"), "curl");
    assert.equal(call("figureMoveFor", "Biserie: Curl de bíceps con barra Z + Extensión de tríceps en polea"), "curl");
    assert.equal(call("figureMoveFor", "Extensión de tríceps en polea sobre la cabeza"), "overhead");
    assert.equal(call("figureMoveFor", "Press de banca plano"), "bench");
    assert.equal(call("figureMoveFor", "Abductores en máquina"), "hipabd");
    assert.equal(call("figureMoveFor", "Aductores en máquina"), "hipadd");
});

test("figuras: todas las poses generan un SVG", () => {
    const keys = [...ev("Object.keys(FIGURE_POSES)")];
    assert.ok(keys.length > 40);
    app("globalThis.__move = figureMoveFor");
    try {
        for (const k of keys) {
            const svg = app(`figureMoveFor = () => ${JSON.stringify(k)}; exerciseFigure("x")`);
            assert.match(svg, /^<svg[\s\S]*<\/svg>$/, k);
            assert.ok(!/NaN|undefined/.test(svg), "coordenadas inválidas en " + k);
        }
    } finally { app("figureMoveFor = globalThis.__move"); }
    assert.match(call("exerciseFigure", "Sentadilla"), /^<svg/);
});

test("figuras: los ejercicios de la rutina de 5 días tienen su dibujo", () => {
    const expected = {"Jalón agarre cerrado": "pulldown", "Remo agarre neutro": "cablerow", "Pullover acostado": "dbpullover", "Press militar máq.": "ohpseated", "Curl polea baja": "cablecurl", "Bíceps martillo": "curl", "Face pull": "facepull", "Sentadilla goblet": "goblet", "Desplantes caminando": "lunge", "Prensa vertical": "legpress", "Extensión rodillas": "legext", "Femoral acostado": "legcurl", "Aducción": "hipadd", "Pantorrillas prensa": "calfpress", "Press plano unilat.": "chestmachine", "Press inclin. manc.": "incline", "Extensión tríceps V": "pushdown", "Copa con mancuerna": "overhead", "Laterales mancuernas": "lateral", "Remo alto posterior": "facepull", "Hip thrust máquina": "hipthrust", "Desplante búlgaro": "bulgarian", "Sentadilla sumo": "sumo", "Patada glúteo polea": "cablekick", "Femoral sentado": "seatedlegcurl", "Abducción": "hipabd", "Pantorrillas máquina": "calf", "Jalón agarre medio": "pulldown", "Remo agarre cerrado": "cablerow", "Pullover en polea": "pullover", "Remo con barra Z": "uprightrow", "Frontales mancuernas": "frontraise", "Elevación laterales": "lateral", "Posterior en máquina": "revpecdeck"};
    for (const [name, pose] of Object.entries(expected)) {
        assert.ok(name.length <= 20, `${name}: máx. 20 caracteres`);
        assert.equal(call("figureMoveFor", name), pose, name);
    }
    /* los de siempre no cambian */
    for (const [name, pose] of [["Sentadilla búlgara", "bulgarian"], ["Elev. laterales", "lateral"], ["Abductores", "abduct"], ["Pullover polea", "pullover"], ["Press banca", "bench"], ["Sentadilla frontal", "frontsquat"], ["Curl femoral", "legcurl"], ["Gemelos", "calf"], ["Prensa", "legpress"]])
        assert.equal(call("figureMoveFor", name), pose, name);
    const svg = Object.keys(ev("FIGURE_POSES")).map(k => call("exerciseFigure", "x", k)).join("");
    assert.ok(!/NaN|undefined/.test(svg));
    for (const list of Object.values(ev("EXERCISE_CATALOG"))) for (const n of list) assert.ok(n.length <= 20, n);
    const catalog = Object.values(ev("EXERCISE_CATALOG")).flat();
    for (const name of Object.keys(expected)) assert.ok(catalog.includes(name), `${name} está en el catálogo`);
    assert.equal(new Set(catalog).size, catalog.length, "sin repetidos");
});

test("figuras: la imagen elegida en la galería manda sobre el nombre", () => {
    const eq = [...ev("Object.keys(EQUIPMENT_FIGURES)")];
    assert.deepEqual(eq, ["eq-mancuerna", "eq-barra", "eq-dominadas"]);
    for (const k of eq) {
        const svg = call("exerciseFigure", "Press banca", k);
        assert.match(svg, /^<svg[\s\S]*<\/svg>$/, k);
        assert.ok(!/NaN|undefined/.test(svg), k);
    }
    const norm = s => s.replace(/fg\d+/g, "fg");
    const pose = call("figureMoveFor", "Sentadilla");
    assert.equal(norm(call("exerciseFigure", "Press banca", pose)), norm(call("exerciseFigure", "Sentadilla")));
    assert.equal(norm(call("exerciseFigure", "Press banca", "no-existe")), norm(call("exerciseFigure", "Press banca")), "una imagen desconocida usa la automática");
});

test("ejercicio: la imagen elegida se guarda y se limpia si no es válida", () => {
    const mk = fig => call("stateFrom", { routines: [{ id: "r", name: "R", days: [{ id: "d", name: "D", exercises: [{ id: "e", name: "X", series: [], fig }] }] }] }).routines[0].days[0].exercises[0].fig;
    assert.equal(mk("eq-barra"), "eq-barra");
    assert.equal(mk("<b>x</b>"), undefined);
    assert.equal(mk(42), undefined);
});

test("deportes: carga TRIMP (100 = 40 min de ejercicio moderado), casos reales", () => {
    const load = sp => Math.round(call("sportLoad", sp));
    app("state.nutrition = { profile: { sex: 'm', age: 30, height: 175, weight: 75, activity: 1.55, bf: null }, goal: 'maintain', diet: 'mod' }");
    const within = (sp, lo, hi) => { const v = load(sp); assert.ok(v >= lo && v <= hi, `${JSON.stringify(sp)} = ${v} (esperado ${lo}–${hi})`); };
    /* bici tranquila con subida: cuenta, pero debajo de 100 */
    within({ k: "bike", km: 9, min: 60, up: 200 }, 70, 99);
    assert.equal(ev("sportPaceDetail({ k: 'bike', km: 9, min: 60, up: 200 }).zone"), "suave");
    within({ k: "walk", km: 4, min: 45 }, 40, 80);   /* caminar: +30 % desde 2.6.13 */
    within({ k: "walk", km: 6.6 }, 55, 100);
    within({ k: "bike", km: 15, min: 50 }, 90, 120);
    within({ k: "run", km: 5, min: 30 }, 120, 180);
    within({ k: "run", km: 10, min: 60 }, 180, 260);
    within({ k: "bike", km: 40, min: 120, up: 600 }, 250, 400);
    within({ k: "bike", km: 60, min: 180, up: 1000 }, 300, 550);
    within({ k: "volley", min: 60 }, 40, 80);
    /* más rápido la misma distancia carga más; más tiempo carga más pero sin doblar */
    assert.ok(load({ k: "run", km: 10, min: 50 }) > load({ k: "run", km: 10, min: 60 }));
    const w1 = call("sportLoad", { k: "walk", km: 5, min: 60 }), w2 = call("sportLoad", { k: "walk", km: 10, min: 120 });
    assert.ok(w2 > w1 * 1.3 && w2 < w1 * 2);
    /* el desnivel suma */
    assert.ok(load({ k: "walk", km: 6.6, up: 300 }) > load({ k: "walk", km: 6.6 }) * 1.3);
    /* tiempos imposibles avisan y no se disparan */
    assert.ok(ev("sportPaceDetail({ k: 'run', km: 10, min: 20 }).tooFast"));
    assert.ok(load({ k: "run", km: 10, min: 2 }) < 400);
    /* sin tiempo = el esperado */
    const exp = ev("sportPaceDetail({ k: 'run', km: 10 }).expected");
    assert.equal(Math.round(exp), 60);
    assert.equal(load({ k: "run", km: 10 }), load({ k: "run", km: 10, min: exp }));
    /* lo que no aplica al deporte no cuenta; otro deporte va por tiempo */
    assert.equal(load({ k: "volley", min: 45, km: 5, up: 500 }), load({ k: "volley", min: 45 }));
    assert.equal(load({ k: "volley", up: 500 }), 0);
    assert.ok(load({ k: "otro-que-no-existe", min: 60 }) > 0);
    /* las calorías del plan no cuentan; el cuerpo pesa poco */
    const ride = call("sportLoad", { k: "bike", km: 9, min: 60, up: 200 });
    app("state.nutrition.profile.activity = 1.9");
    assert.equal(call("sportLoad", { k: "bike", km: 9, min: 60, up: 200 }), ride);
    for (const bp of [{ s: "f", a: 30, h: 160, w: 55 }, { s: "m", a: 30, h: 175, w: 100 }, { s: "m", a: 22, h: 185, w: 80 }])
        assert.ok(Math.abs(call("sportLoad", { k: "bike", km: 9, min: 60, up: 200, bp }) / ride - 1) < 0.2, JSON.stringify(bp));
    assert.ok(call("sportLoad", { k: "bike", km: 9, min: 60, up: 200, bp: { s: "f", a: 60, h: 160, w: 70 } }) > ride, "a los 60 cuesta más");
    /* el cuerpo guardado en el registro manda sobre el perfil actual */
    app("state.nutrition.profile.weight = 120");
    assert.equal(call("sportLoad", { k: "bike", km: 9, min: 60, up: 200, bp: { s: "m", a: 30, h: 175, w: 75 } }), ride);
    /* el ritmo esperado sale del cuerpo */
    const v = body => ev(`sportSpeed("run", ${JSON.stringify(body)})`);
    assert.equal(v({ s: "m", a: 30, h: 175, w: 75 }), 10);
    assert.ok(v({ s: "m", a: 30, h: 175, w: 100 }) < 10 && v({ s: "m", a: 60, h: 175, w: 75 }) < 10 && v({ s: "f", a: 30, h: 175, w: 75 }) < 10);
    app("state.nutrition = null");
    assert.equal(call("sportLoad", { k: "bike", km: 9, min: 60, up: 200 }), ride, "sin plan: persona de referencia");
});

test("deportes: el cuerpo del día (bp) se guarda limpio", () => {
    const s = call("stateFrom", { sports: { "2026-11-01": [
        { id: "a", k: "run", n: "Correr", km: 5, bp: { s: "m", a: 30, h: 175, w: 75 } },
        { id: "b", k: "run", n: "Correr", km: 5, bp: { s: "x", h: "no" } }
    ] } }).sports["2026-11-01"];
    assert.deepEqual(s[0].bp, { s: "m", a: 30, h: 175, w: 75 });
    assert.equal(s[1].bp, undefined);
});

test("deportes: los registros viejos { u, v } se convierten y guardan u/v para teléfonos sin actualizar", () => {
    const s = call("stateFrom", { sports: { "2026-11-01": [
        { id: "a", k: "run", n: "Correr", u: "km", v: 5 },
        { id: "b", k: "bike", n: "Ciclismo", min: 90, km: 40, up: 450 },
        { id: "c", k: "bike", n: "Ciclismo", up: 300 },
        { id: "d", n: "Nada" }
    ] } }).sports["2026-11-01"];
    assert.deepEqual(s.map(x => x.id), ["a", "b", "c"]);
    assert.deepEqual([s[0].km, s[0].u, s[0].v], [5, "km", 5]);
    assert.deepEqual([s[1].min, s[1].km, s[1].up, s[1].u, s[1].v], [90, 40, 450, "km", 40]);
    assert.equal(s[2].up, 300);
    assert.equal(call("sportSummary", s[1]), "1 h 30 min · 40 km · +450 m");
});

test("versión: package.json y la app dicen lo mismo; hay notas de esta versión o, si es hotfix, de la que corrige", () => {
    const pkg = require("../../package.json");
    const { APP_VERSION, CHANGELOG } = require("../../scripts/core/version.js");
    assert.equal(pkg.version, APP_VERSION);
    assert.ok(CHANGELOG.every(e => call("compareVersions", e.v, APP_VERSION) <= 0), "no hay notas de una versión futura");
    const cur = CHANGELOG.find(e => e.v === ev("notesVersion()"));
    assert.ok(cur && cur.items.length > 0);
    assert.equal(cur.v.split(".").slice(0, 2).join("."), APP_VERSION.split(".").slice(0, 2).join("."), "un hotfix solo cambia el último número");
    assert.equal(call("compareVersions", "1.10.0", "1.9.2"), 1);
    assert.equal(call("compareVersions", "1.3", "1.3.0"), 0);
});

test("comida frecuente: más de 3 veces y usada en los últimos 3 días", () => {
    const day = d => { const x = new Date(2026, 10, d, 12); return { key: app(`dateKey(new Date(${x.getTime()}))`), ts: x.getTime() }; };
    const log = {};
    const add = (d, n, g = "h") => { const { key, ts } = day(d); (log[key] ??= []).push({ id: n + d + Math.random(), n, g, p: 1, t: "1 porción", ts }); };
    for (const d of [1, 2, 3, 4]) add(d, "Arroz blanco");      /* 4 veces, la última el día 4 */
    for (const d of [2, 3, 4]) add(d, "Banano", "fr");        /* solo 3 veces */
    for (const d of [1, 2, 3, 5, 6]) add(d, "Huevo (completo)", "mg");
    add(6, "Agua", "agua"); add(6, "Agua", "agua"); add(6, "Agua", "agua"); add(6, "Agua", "agua");
    app(`state.food = { log: ${JSON.stringify(log)} }`);
    const at = d => new Date(2026, 10, d, 12).getTime();
    const names = d => ev(`frequentFoods(${at(d)}).map(f => f.item[0])`);
    assert.deepEqual(names(6), ["Huevo (completo)", "Arroz blanco"], "más usada primero; banano (3) y agua no cuentan");
    assert.deepEqual(names(8), ["Huevo (completo)"], "arroz lleva 4 días sin agregarse: desaparece");
    assert.deepEqual(names(10), [], "a los 4 días de la última vez ya no hay frecuentes");
    assert.equal(ev(`frequentFoods(${at(6)})[0].item[1]`), "1 unidad", "usa la porción del catálogo");
});

test("comida rápida: catálogo coherente (calorías ≈ macros) y pizzas por slice", () => {
    const chains = ev("FAST_FOOD");
    assert.ok(chains.length >= 8);
    for (const { chain, items } of chains) for (const [name, unit, plural, kcal, c, p, f] of items) {
        const fromMacros = 4 * c + 4 * p + 9 * f;
        /* hasta 20 %: las cadenas redondean y la fibra/alcoholes de azúcar no suman igual (bebidas cero: ±12 kcal) */
        if (kcal < 20) assert.ok(Math.abs(fromMacros - kcal) <= 12, `${chain} · ${name}: ${kcal} kcal vs ${fromMacros}`);
        else assert.ok(Math.abs(fromMacros - kcal) / kcal < 0.2, `${chain} · ${name}: ${kcal} kcal vs ${fromMacros}`);
        if (/^Pizza /.test(name) && !/^Subway/.test(chain)) assert.equal(unit, "slice", `${chain} · ${name} va por slice`);
        assert.ok(plural && plural !== unit);
    }
});

test("catálogo: INISA sin repetidos y con su medida en tazas, cucharadas o unidades", () => {
    const all = Object.values(ev("FOOD_CATALOG")).flat().map(i => i[0]);
    const inisa = Object.values(ev("FOOD_INISA")).flat();
    assert.ok(inisa.length >= 80, "quedan los de INISA sin par");
    for (const gone of ["Huevo de gallina (INISA)", "Pan de rodaja blanco (INISA)", "Aguacate (INISA)", "Leche fluida de vaca (INISA)", "Leche condensada (INISA)"])
        assert.ok(!all.includes(gone), gone);
    for (const [name, eq] of inisa)
        assert.match(eq, /^(\d|1\/).*(taza|cda|cdta|unidad|rebanada|rodaja|pedazo|trozo|mediano|pequeñ).*\(\d+(,\d+)? (g|ml)\)$/, `${name}: ${eq}`);
    assert.equal(new Set(all).size, all.length, "nombres sin repetir");
    for (const k of Object.keys(ev("FOOD_CALIBRATION"))) assert.ok(all.includes(k), `calibración sin alimento: ${k}`);
});

test("pan cuadrado: se cuenta por rebanada (1 rebanada = 1 harina)", () => {
    const item = ev("FOOD_CATALOG.h.find(i => i[0] === 'Pan cuadrado blanco Bimbo')");
    assert.deepEqual(item.slice(0, 4), ["Pan cuadrado blanco Bimbo", "1 rebanada (31 g)", "rebanadas", 1]);
    assert.deepEqual(ev("FOOD_CALIBRATION['Pan cuadrado blanco Bimbo'].pt"), { h: 1 });
});

test("deportes: bici de montaña pesa más que la de ruta con los mismos datos", () => {
    app("state.nutrition = { profile: { sex: 'm', age: 17, height: 175, weight: 75, activity: 1.55, bf: null }, goal: 'maintain', diet: 'mod' }");
    const sp = { km: 9, min: 59, up: 200 };
    const ruta = call("sportLoad", { k: "bike", ...sp }), mtb = call("sportLoad", { k: "mtb", ...sp });
    assert.ok(mtb > ruta * 1.3, `${mtb} vs ${ruta}`);
    assert.equal(ev("sportPaceDetail({ k: 'mtb', km: 9, min: 59, up: 200 }).zone"), "moderada");
    assert.ok(ev("SPORT_BY_KEY.mtb.name") === "Bici de montaña");
    app("state.nutrition = null");
});

test("deportes: boxeo por rounds y minutos por round", () => {
    app("state.nutrition = { profile: { sex: 'm', age: 17, height: 175, weight: 75, activity: 1.55, bf: null }, goal: 'maintain', diet: 'mod' }");
    assert.deepEqual(ev("sportFields('boxing').map(f => f.f)"), ["rounds", "rmin"]);
    const l8 = call("sportLoad", { k: "boxing", rounds: 8, rmin: 3 }), l12 = call("sportLoad", { k: "boxing", rounds: 12, rmin: 3 });
    assert.ok(l8 > 60 && l12 > l8, `${l8} ${l12}`);
    assert.equal(Math.round(ev("sportPaceDetail({ k: 'boxing', rounds: 8, rmin: 3 }).minutes")), 24);
    assert.equal(call("sportLoad", { k: "boxing", rounds: 8 }), 0, "sin minutos por round no hay tiempo");
    assert.equal(call("sportSummary", { k: "boxing", rounds: 8, rmin: 3, min: 24 }), "8 rounds × 3 min");
    const st = call("stateFrom", { sports: { "2026-11-16": [{ id: "b", k: "boxing", n: "Boxeo", rounds: 8, rmin: 3 }] } });
    assert.deepEqual([st.sports["2026-11-16"][0].rounds, st.sports["2026-11-16"][0].rmin, st.sports["2026-11-16"][0].min], [8, 3, 24]);
    app("state.nutrition = null");
});

test("entreno: rojo solo con ≥25 % de series en rojo o sin hacer (las extra cuentan); tocar otro día no cambia el entrenado", () => {
    const ser = n => Array.from({ length: n }, () => ({ min: 6, max: 8 }));
    app(`state.routines = [{ id: "r1", name: "R", days: [
        { id: "push", name: "Push", exercises: [{ id: "a", name: "Press banca", kg: 50, unit: "lb", series: ${JSON.stringify(ser(3))} },
            { id: "b", name: "Peck deck", kg: 45, unit: "lb", series: ${JSON.stringify(ser(3))} },
            { id: "c", name: "Press militar", kg: 40, unit: "lb", series: ${JSON.stringify(ser(3))} },
            { id: "d", name: "Fondos", kg: 0, unit: "kg", series: ${JSON.stringify(ser(3))} }] },
        { id: "leg", name: "Pierna", exercises: [{ id: "rdl", name: "Peso muerto rumano", kg: 60, unit: "lb", series: ${JSON.stringify(ser(3))} }] }] }]`);
    const k = "2026-11-10", st = () => call("dayStatus", ev("state.routines[0]"), k);
    const put = reps => app(`state.logs = { r1: { "${k}": { dayId: "push", plan: planOf(state.routines[0].days[0]), exercises: ${JSON.stringify(reps)} } } }`);
    put({ a: { kg: 50, reps: [4, 7, 6] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [7, 7, 7] } });
    assert.equal(st(), "green", "1 de 12 series en rojo no pinta el día");
    put({ a: { kg: 50, reps: [4, 4, 4] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [7, 7, 7] } });
    assert.equal(st(), "red", "3 de 12 = 25 %");
    put({ a: { kg: 50, reps: [7, 7, 7] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [7, 7, 0] } });
    assert.equal(st(), "green", "1 serie sin marcar");
    put({ a: { kg: 50, reps: [7, 7, 7] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [0, 0, 0] } });
    assert.equal(st(), "red", "3 de 12 sin marcar = 25 %");
    put({ a: { kg: 50, reps: [7, 7, 7, 7] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [0, 0, 0] } });
    assert.equal(st(), "green", "1 serie extra cubre una: quedan 2 de 12 sin hacer (verde: no se hizo toda la rutina)");
    put({ a: { kg: 50, reps: [7, 7, 7] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [0, 0, 0] } });
    app(`state.logs.__extra = { "${k}": { dayId: "xd-${k}", exercises: { x1: { kg: 20, reps: [10, 10], extra: 0 } } } }`);
    assert.equal(st(), "green", "un ejercicio extra con 2 series reemplaza");
    assert.equal(ev(`dayProgress(state.routines[0], "${k}").done`), 11 / 12);
    put({ a: { kg: 50, reps: [7, 7, 9] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [7, 7, 7] } });
    assert.equal(st(), "gold", "todo en meta y una serie superada: amarillo");
    put({ a: { kg: 50, reps: [7, 7, 9] }, b: { kg: 45, reps: [7, 7, 5] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [7, 7, 7] } });
    assert.equal(st(), "green", "una superada pero otra en rojo: verde");
    app("delete state.logs.__extra");
    put({ a: { kg: 50, reps: [7, 7, 7] }, b: { kg: 45, reps: [7, 7, 7] }, c: { kg: 40, reps: [7, 7, 7] }, d: { kg: 0, reps: [7, 7, 7] } });
    /* tocar el peso muerto rumano (otro día) no cambia el día entrenado */
    app(`ensureExerciseLog("r1", "${k}", "leg", state.routines[0].days[1].exercises[0]).kg = 70`);
    assert.equal(ev(`state.logs.r1["${k}"].dayId`), "push");
    assert.equal(st(), "green");
    /* un registro guardado con el día equivocado se repara al cargar */
    app(`state.logs.r1["${k}"].dayId = "leg"`);
    const fixed = call("stateFrom", ev("state"));
    assert.equal(fixed.logs.r1[k].dayId, "push");
    app("state.logs = {}; state.routines = []");
});

test("comida: fibra, azúcar añadido, sodio y edulcorantes", () => {
    /* cada alimento del catálogo tiene sus valores; las piezas de comida rápida salen de su tipo */
    assert.deepEqual(ev("Object.values(FOOD_CATALOG).flat().map(i => i[0]).filter(n => !EXTRA_BY_NAME[n])"), []);
    assert.ok(ev("[...FAST_FOOD_BY_KEY].every(([k, h]) => { const x = fastExtras(k, h.chain, h.item, h.drink); return [x.fb, x.na, x.az, x.ed].every(Number.isFinite); })"));
    const day = [
        { n: "Frijol entero o molido", g: "h", p: 2 },
        { n: "Refrescos · Coca-Cola Sin Azúcar", g: "rapida", p: 2, k: 0, mc: 0, mp: 0, mf: 0 },
        { n: "Azúcar (blanca o morena)", g: "h", p: 1, k: 62, mc: 16, mp: 0, mf: 0 },
        { n: "Proteína BG", g: "bg", p: 3 },
        { n: "Volumen sucio", g: "libre", p: 1, k: 800 }
    ];
    const x = call("foodTotals", day).x;
    assert.equal(x.fb, 9);
    assert.equal(x.az, 16);
    assert.equal(x.ed, 2);
    assert.equal(x.na, 2 * 200 + 2 * 40 + 0 + 3 * 70);   /* frijol, refresco cero, azúcar, 3 porciones BG */
    /* metas: fibra 14 g/1000 kcal, azúcar < 10 % kcal, sodio 2000 mg, edulcorantes según el peso */
    assert.deepEqual(call("extraGoals", 2500, 75, 1.2), { fb: 35, az: 63, na: 2000, ed: 3 });
    /* más entreno en el test, más sodio (lo que se suda) */
    assert.deepEqual([1.375, 1.55, 1.725, 1.9].map(a => call("extraGoals", 2500, 75, a).na), [2300, 2500, 2800, 3200]);
    assert.equal(call("extraGoals", 2000, 50).ed, 2);
    assert.equal(call("extraGoals", 3000, 100).ed, 4);
    /* la opción de ocultarlos se guarda */
    const st = call("stateFrom", { nutrition: { profile: { sex: "m", age: 25, height: 175, weight: 75, activity: 1.55 }, goal: "maintain", diet: "mod", extras: false } });
    assert.equal(st.nutrition.extras, false);
});

test("entreno extraordinario: sin metas ni series extra, lo hecho es verde", () => {
    const k = "2026-11-18";
    const st = call("stateFrom", {
        routines: [{ id: "__extra", name: "Extraordinario", days: [{ id: "xd-" + k, name: "Extraordinario", exercises: [{ id: "dom", name: "Dominadas", kg: 15, unit: "kg", series: [{ min: 6, max: 8 }, { min: 6, max: 8 }, { min: 6, max: 8 }] }] }] }],
        logs: { __extra: { [k]: { dayId: "xd-" + k, exercises: { dom: { kg: 15, reps: [6, 5, 6, 5], extra: 1 } } } } }
    });
    /* la serie extra de antes pasa a ser una serie normal */
    assert.equal(st.routines.find(r => r.id === "__extra").days[0].exercises[0].series.length, 4);
    assert.equal(st.logs.__extra[k].exercises.dom.extra, undefined);
    app(`state = stateFrom(${JSON.stringify(st)})`);
    assert.equal(ev(`dayStatus(findRoutine("__extra"), "${k}")`), "green", "5 reps con meta 6–8 ya no es rojo");
    app("state = stateFrom({})");
});

test("nutrición: historial de tests", () => {
    const prof = { sex: "m", age: 17, height: 175, weight: 72, activity: 1.55, bf: null };
    /* un plan de antes del historial: queda su test actual, sin fecha */
    const st = call("stateFrom", { nutrition: { profile: prof, goal: "maintain", diet: "mod" } });
    assert.deepEqual(st.nutrition.tests, [{ d: null, profile: prof }]);
    /* con fecha y datos inválidos fuera */
    const st2 = call("stateFrom", { nutrition: { profile: prof, goal: "maintain", diet: "mod", tests: [{ d: "2026-11-19", profile: { ...prof, weight: 75, bf: 16 } }, { d: "x", profile: { age: -1 } }] } });
    assert.deepEqual(st2.nutrition.tests, [{ d: "2026-11-19", profile: { ...prof, weight: 75, bf: 16 } }]);
});

test("comida: colores de las calorías del día", () => {
    const goal = ev("planKcal()");
    const at = pct => call("kcalStatus", goal * pct / 100);
    assert.deepEqual([50, 75, 76, 80, 81, 100, 115, 116, 140].map(at), ["red", "red", "orange", "orange", "green", "green", "green", "orange", "orange"]);
});

test("deportes: desnivel comparado con el típico (baja poco, sube cada vez más desde 3 veces)", () => {
    const f = up => call("sportClimbFactor", "run", 7, up, 60);
    assert.equal(f(0), 1, "sin desnivel anotado: no se sabe");
    assert.ok(f(5) >= 0.95 && f(5) < f(30) && f(30) < f(60));
    assert.equal(Math.round(f(60) * 100), 100);
    const ups = [180, 500, 1000, 1500, 2000].map(f);
    for (let i = 1; i < ups.length; i++) assert.ok(ups[i] - ups[i - 1] > 0);
    assert.ok(ups[1] > 2 && ups[4] > 7 && ups[4] <= 8, ups.join(" "));
    /* lo de subir pesa mucho más que lo de bajar */
    assert.ok(f(120) - 1 > 1 - f(5));
});

test("comida: comidas guardadas", () => {
    const st = call("stateFrom", { food: { log: {}, meals: [
        { id: "m1", name: "Mi desayuno", items: [{ id: "x", ts: 1, n: "Gallo pinto / Yuca", g: "h", p: 6, t: "6 porciones" }, { n: "Huevo (completo)", g: "mg", p: 2, t: "2 porciones" }] },
        { id: "m2", name: "Vacía", items: [] }, "basura"
    ] } });
    assert.equal(st.food.meals.length, 1, "sin las vacías ni las inválidas");
    assert.deepEqual(Object.keys(st.food.meals[0].items[0]).sort(), ["g", "n", "p", "t"], "sin id ni hora");
    assert.equal(call("scaleFoodText", "1 porción", 1.5), "1,5 porciones");
    assert.equal(call("scaleFoodText", "2 rebanadas", 0.5), "1 rebanada");
    assert.equal(call("scaleFoodText", "3 tazas (24 g)", 2), "6 tazas (48 g)");
    assert.match(call("mealSummary", st.food.meals[0].items), /6 harinas/);
});

test("historial de tests: entrenos por mes (entreno con series marcadas o deporte)", () => {
    app(`state.logs = { r1: { "2026-10-03": { dayId: "d", exercises: { a: { kg: 10, reps: [8, 0] } } }, "2026-10-04": { dayId: "d", exercises: { a: { kg: 10, reps: [0] } } } },
        __extra: { "2026-11-02": { dayId: "x", exercises: { b: { kg: 5, reps: [10] } } } } };
        state.sports = { "2026-10-03": [{ id: "s", k: "walk", km: 3 }], "2026-11-09": [{ id: "t", k: "bike", km: 9 }] };`);
    const m = call("trainingDaysByMonth", "2026-10-03");
    assert.deepEqual(m.slice(0, 2).map(x => [x.ym, x.n]), [["2026-10", 1], ["2026-11", 2]], "un día cuenta una vez; sin series marcadas no cuenta");
    app("state.logs = {}; state.sports = {}");
});

test("nutrición: recordatorio de la próxima marca", () => {
    const prof = { sex: "m", age: 17, height: 175, weight: 72, activity: 1.55, bf: null };
    assert.equal(call("stateFrom", { nutrition: { profile: prof, goal: "maintain", diet: "mod", nextTest: "2026-12-10" } }).nutrition.nextTest, "2026-12-10");
    assert.equal(call("stateFrom", { nutrition: { profile: prof, goal: "maintain", diet: "mod", nextTest: "mañana" } }).nutrition.nextTest, undefined);
    assert.equal(call("addDaysKey", "2026-11-25", 15), "2026-12-10");
    assert.equal(call("addDaysKey", "2026-11-25", 60), "2027-01-24");
});

test("entreno: una serie con menos peso que el del ejercicio no cuenta como superada", () => {
    assert.equal(call("exerciseStatus", [[10, 11], [10, 11]], [12, 10]), "gold");
    assert.equal(call("exerciseStatus", [[10, 11], [10, 11]], [12, 10], { kg: 60, kgs: { 0: 45 } }), "green", "serie I con 45 < 60: verde");
    assert.equal(call("exerciseStatus", [[10, 11], [10, 11]], [12, 10], { kg: 60, kgs: { 0: 70 } }), "gold", "con más peso sí es superar");
    assert.equal(call("exerciseStatus", [[10, 11]], [8], { kg: 60, kgs: { 0: 45 } }), "red", "bajo el mínimo sigue en rojo");
});

test("comida: todos los Recientes existen en el catálogo", () => {
    const n = ev("FOOD_RECENT.length");
    assert.ok(n > 0);
    assert.equal(call("recentFoods").length, n, "cada nombre de FOOD_RECENT debe estar en el catálogo");
});

test("historial: días borrados y extraordinarios van juntos como Extraordinario, con estrella", () => {
    app(`state.routines = [{ id: "r1", name: "R", days: [{ id: "push", name: "Push", exercises: [{ id: "a", name: "Press", kg: 50, unit: "kg", series: [{ min: 8, max: 10 }] }] }] }];
        state.logs = { r1: { "2026-11-20": { dayId: "push", exercises: { a: { kg: 50, reps: [10] } } }, "2026-11-21": { dayId: "borrado", exercises: { a: { kg: 50, reps: [10] } } } },
                       __extra: { "2026-11-21": { dayId: "xd", exercises: { z: { kg: 10, reps: [10] } } } } };`);
    assert.deepEqual(call("daySessions", "2026-11-20").map(s => [s.group, s.name]), [["r1/push", "Push"]]);
    assert.deepEqual(call("daySessions", "2026-11-21").map(s => [s.group, s.name]), [["extra", "Extraordinario"], ["extra", "Extraordinario"]]);
    const style = ev(`(() => { const st = workoutStyleOf([{ group: "r1/push" }, { group: "extra" }, { group: "r1/pull" }], ["a", "b"]); return [st("extra"), st("r1/push"), st("r1/pull")]; })()`);
    assert.deepEqual(style.map(s => s.shape), [-1, 0, 1], "estrella reservada; los demás en orden, sin contar el extraordinario");
    app("state.logs = {}; state.routines = []");
});

test("entreno: peso propio de una serie (se guarda limpio y cuenta en el volumen)", () => {
    const st = call("stateFrom", { logs: { r1: { "2026-11-01": { dayId: "d1", exercises: {
        e0: { kg: 40, reps: [10, 10, 10], kgs: { 1: 45, x: 3, 9: -2 } } } } } } });
    assert.deepEqual(st.logs.r1["2026-11-01"].exercises.e0.kgs, { 1: 45 });
    app(`state.routines = [{ id: "r1", name: "R", days: [{ id: "d1", name: "D", exercises: [{ id: "e0", name: "Press", kg: 40, unit: "kg", series: [{ min: 8, max: 12 }, { min: 8, max: 12 }, { min: 8, max: 12 }] }] }] }];
         state.logs = ${JSON.stringify(st.logs)};`);
    const vol = ev("daySessions('2026-11-01')[0].volume");
    assert.equal(vol, 40 * 10 + 45 * 10 + 40 * 10, "cada serie con su peso");
});

test("catálogo: la calibración vive en la misma línea del alimento (sin nombres repetidos en otra lista)", () => {
    const withCal = ev("Object.values(FOOD_CATALOG).flat().filter(i => typeof i[i.length - 1] === 'object').length");
    assert.equal(withCal, ev("Object.keys(FOOD_CALIBRATION).length"));
    assert.ok(withCal >= 40);
    const names = ev("Object.values(FOOD_CATALOG).flat().map(i => i[0])");
    assert.equal(new Set(names).size, names.length, "nombres repetidos en el catálogo");
});

test("supermercado: galletas y snacks pedidos están en el catálogo", () => {
    const names = [...ev("FAST_FOOD.filter(c => c.super).flatMap(c => c.items.map(i => i[0]))")].join(" | ");
    for (const want of ["Chiky", "Yipy", "Oreo", "Sponch", "Ranchitas", "Picaritas", "Papiolas", "Pringles"]) assert.match(names, new RegExp(want), want);
    assert.ok(ev("FAST_FOOD.filter(c => !c.super && !c.drink).length") >= 8, "la comida rápida sigue aparte");
});

test("bebidas: refrescos, tés, Arizona, deportivas, energéticas y jugos", () => {
    const names = [...ev("FAST_FOOD.filter(c => c.drink).flatMap(c => c.items.map(i => i[0]))")].join(" | ");
    for (const want of ["Coca-Cola", "Pepsi", "Tropical", "Fuze Tea", "Arizona", "Gatorade", "Powerade", "Red Bull", "Monster", "Del Valle"])
        assert.match(names, new RegExp(want), want);
});

test("bebidas: suman su agua al contador", () => {
    assert.equal(ev("drinkWaterMl('Refrescos · Coca-Cola (lata 355 ml)')"), 330);
    assert.equal(ev("drinkWaterMl('Refrescos · Coca-Cola Sin Azúcar')"), 355);
    assert.equal(ev("drinkWaterMl('Bebidas deportivas · Gatorade')"), 580);
    assert.equal(ev("drinkWaterMl('Pollo Frito · nada')"), 0);
    for (const [key, f] of ev("[...FAST_FOOD_BY_KEY]").filter(([, f]) => f.drink))
        assert.ok(ev(`drinkWaterMl(${JSON.stringify(key)})`) > 100, `${key}: sin ml en la unidad`);
    assert.equal(ev("entryWaterMl({ g: 'agua', p: 2 })"), 500);
    assert.equal(ev("entryWaterMl({ g: FAST_GROUP, n: 'Refrescos · Coca-Cola (lata 355 ml)', q: 2, p: 2 })"), 660);
    assert.equal(ev("entryWaterMl({ g: 'h', p: 1 })"), 0);
});

test("comida rápida: cada pizzería tiene pizza de jamón y queso", () => {
    const pizzerias = ev("FAST_FOOD").filter(c => c.items.some(i => /^Pizza /.test(i[0]) && i[1] === "slice"));
    assert.ok(pizzerias.length >= 5);
    for (const { chain, items } of pizzerias) {
        assert.ok(items.some(i => /jamón y queso/i.test(i[0])), `${chain} no tiene pizza de jamón y queso`);
    }
    const keys = ev("[...FAST_FOOD_BY_KEY.keys()]");
    assert.equal(new Set(keys).size, keys.length, "sin productos repetidos");
});

test("totales: comida rápida suma calorías y macros; volumen sucio solo calorías", () => {
    const t = ev(`foodTotals([
        { g: "rapida", p: 2, k: 300, mc: 34, mp: 12, mf: 13 },
        { g: "libre", p: 1, k: 900 },
        { g: "h", p: 1 }
    ])`);
    const h = ev("groupKcal(FOOD_GROUP.h)");
    assert.equal(Math.round(t.kcal), Math.round(600 + 900 + h));
    assert.equal(Math.round(t.p), Math.round(24 + ev("FOOD_GROUP.h.p")));
    assert.equal(t.portions.h, 1 + 2 * call("fastPortions", 34, 12, 13).h, "la comida rápida reparte porciones en los grupos");
    assert.equal(t.portions.rapida, undefined);
    assert.equal(t.portions.libre, undefined, "el volumen sucio no suma porciones");
});

test("stateFrom conserva y limpia las calorías propias de las entradas", () => {
    const s = call("stateFrom", { food: { log: { "2026-11-08": [
        { id: "a", n: "Pizza Hut · Pizza", g: "rapida", p: 2, k: 220, mc: 25, mp: 9, mf: 9, t: "2 slices" },
        { id: "b", n: "Volumen sucio", g: "libre", p: 1, k: -50, t: "x" },
        { id: "c", n: "Raro", g: "rapida", p: 1, k: "mucho", t: "x" }
    ] } } });
    const [a, b, c] = s.food.log["2026-11-08"];
    assert.equal(a.k, 220); assert.equal(a.mc, 25);
    assert.equal(b.k, 0, "no hay calorías negativas");
    assert.equal(c.k, 0);
});

test("frecuentes incluye comida rápida usada más de 3 veces", () => {
    const log = {};
    const key = ev(`FAST_FOOD[1].chain + " · " + FAST_FOOD[1].items[0][0]`);
    for (const d of [5, 6, 7, 8]) {
        const ts = new Date(2026, 10, d, 20).getTime();
        log[app(`dateKey(new Date(${ts}))`)] = [{ id: "x" + d, n: key, g: "rapida", p: 2, k: 210, ts }];
    }
    app(`state.food = { log: ${JSON.stringify(log)} }`);
    const out = ev(`frequentFoods(${new Date(2026, 10, 8, 21).getTime()})`);
    assert.deepEqual(out, [{ g: "rapida", fk: key }]);
});

test("comida rápida → porciones calibradas: cada producto cuadra con sus calorías", () => {
    const G = ev("Object.fromEntries(FOOD_GROUPS.map(g => [g.k, groupKcal(g)]))");
    const errs = [];
    for (const { chain, items, drink } of ev("FAST_FOOD")) for (const [name, , , kcal, , , , pt] of items) {
        if (kcal < 20) { assert.deepEqual(pt, {}, `${chain} · ${name}: bebida cero sin porciones`); continue; }
        assert.ok(pt && Object.keys(pt).length, `${chain} · ${name} sin calibrar (node tools/calibrar-porciones.mjs)`);
        for (const v of Object.values(pt)) assert.equal(v * 2, Math.round(v * 2), `${name}: porciones de 0,5 en 0,5`);
        const fromPortions = Object.entries(pt).reduce((s, [k, v]) => s + v * G[k], 0);
        const diff = Math.abs(fromPortions - kcal);
        if (kcal >= 60 && !drink) errs.push(diff / kcal);   /* bebidas: solo harinas (de 0,5 en 0,5 ≈ 40 kcal), van aparte */   /* una galleta suelta (< 60 kcal) está por debajo de la resolución de media porción */
        /* el límite es media porción del grupo más pequeño (~20 kcal) o el 6 %, lo que sea mayor */
        assert.ok(diff <= Math.max(0.06 * kcal, 21), `${chain} · ${name}: ${kcal} kcal vs porciones ${fromPortions}`);
    }
    assert.ok(errs.reduce((a, b) => a + b, 0) / errs.length < 0.02, "error medio menor al 2 %");
    assert.deepEqual(ev(`FAST_FOOD_BY_KEY.get("Papa John's · Pizza de queso grande (14\\") original").item[7]`), { h: 2.5, mg: 0.5, g: 1 });
});

test("catálogo normal calibrado: existe en el catálogo y sus porciones cuadran", () => {
    const G = ev("Object.fromEntries(FOOD_GROUPS.map(g => [g.k, groupKcal(g)]))");
    const names = ev("Object.values(FOOD_CATALOG).flat().map(i => i[0])");
    for (const [name, cal] of Object.entries(ev("FOOD_CALIBRATION"))) {
        assert.ok(names.includes(name), `${name} no está en el catálogo`);
        assert.ok(Math.abs(4 * cal.c + 4 * cal.p + 9 * cal.f - cal.k) / cal.k < 0.15, `${name}: kcal ≈ macros (la fibra no aporta igual)`);
        const fromPortions = Object.entries(cal.pt).reduce((s, [k, v]) => s + v * G[k], 0);
        assert.ok(Math.abs(fromPortions - cal.k) <= Math.max(0.15 * cal.k, 21), `${name}: ${cal.k} vs ${fromPortions}`);
    }
});

test("flechas de 1 en 1; las medias se escriben y se respetan", () => {
    assert.equal(call("stepByOne", 1, 1), 2);
    assert.equal(call("stepByOne", 1, -1), 1, "no baja de 1 con las flechas");
    assert.equal(call("stepByOne", 2.5, -1), 1.5);
    assert.equal(call("stepByOne", 1.5, -1), 0.5);
    assert.equal(call("stepByOne", 0.5, 1), 1.5);
    assert.equal(call("stepByOne", 0.5, -1), 0.5);
    assert.equal(call("stepByOne", 1, -1, true), 0, "al corregir algo ya agregado se puede bajar a 0");
    assert.equal(call("stepByOne", 0, 1, true), 1);
});

test("alimento calibrado registrado: calorías reales y porciones en varios grupos", () => {
    const t = ev(`foodTotals([{ g: "mg", n: "Nuggets de pollo Pipasa", p: 2, k: 100, mc: 5.6, mp: 5.6, mf: 6, pt: { h: 0.5, mg: 0.5, g: 0.5 } }])`);
    assert.equal(Math.round(t.kcal), 200);
    assert.deepEqual(t.portions, { h: 1, mg: 1, g: 1 });
});

test("las porciones de la comida rápida suman en los grupos (también lo ya registrado)", () => {
    const t = ev(`foodTotals([
        { g: "rapida", n: "Papa John's · Pizza de queso grande (14\\") original", p: 2, k: 290, mc: 38, mp: 11, mf: 10 },
        { g: "libre", p: 1, k: 500 },
        { g: "h", p: 0.5 }
    ])`);
    assert.deepEqual(t.portions, { h: 5.5, mg: 1, g: 2 });
});

test("el texto de equivalencias nombra todos los grupos (y todo lo calibrado se puede mostrar)", () => {
    for (const k of ev("FOOD_GROUPS.map(g => g.k)")) assert.ok(!call("portionsText", { [k]: 1 }).includes("undefined"), k);
    for (const [name, cal] of Object.entries(ev("FOOD_CALIBRATION"))) {
        assert.ok(!call("portionsText", cal.pt).includes("undefined"), name);
    }
});
