"""Ver un día anterior desde el calendario: toda la app queda en ese día hasta tocar "Hoy".

Uso:  python3 tests/e2e/test_dia_pasado.py     (desde la raíz del repositorio)
Variables opcionales: CHROME=/ruta/a/chrome  PORT=8806  SHOTS=carpeta
"""
import json, os, re, subprocess, sys, time
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import navegador

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PORT = os.environ.get("PORT", "8806")
URL = f"http://localhost:{PORT}/index.html"
SHOTS = os.environ.get("SHOTS")
VER = re.search(r'APP_VERSION = "([^"]+)"', open(os.path.join(ROOT, "scripts/core/version.js")).read()).group(1)

# Un miércoles con nombre largo para probar que el título cabe
past = date.today() - timedelta(days=1)
while past.weekday() != 2 or past.month not in (9, 11, 12, 10, 1, 2):
    past -= timedelta(days=1)
PK = past.isoformat()
OFF = f"historyOffset = ({past.year} * 12 + {past.month - 1}) - (new Date().getFullYear() * 12 + new Date().getMonth()); "
ex = {"id": "e1", "name": "Press banca", "kg": 40, "unit": "kg", "series": [{"min": 8, "max": 12}] * 3}
STATE = {"routines": [{"id": "r1", "name": "Torso-Pierna", "days": [{"id": "d1", "name": "Torso", "exercises": [ex]}]}],
         "activeRoutineId": "r1", "logs": {"r1": {PK: {"dayId": "d1", "exercises": {"e1": {"kg": 40, "reps": [10, 9, 8], "extra": 0}}}}},
         "food": {"log": {PK: [{"id": "f1", "n": "Arroz blanco", "g": "h", "p": 2, "t": "2 porciones"}]}}, "achievements": [],
         "nutrition": {"profile": {"sex": "m", "age": 30, "height": 180, "weight": 80, "activity": 1.55, "bf": None}, "goal": "bulk", "diet": "high"},
         "settings": {"theme": "light", "glow": "verde", "bright": "mid", "speed": "mid"}}


def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", PORT, "-d", ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    r, errors = {}, []
    try:
        with sync_playwright() as p:
            # BROWSER=webkit prueba con el motor de Safari (iPhone); por defecto Chromium
            engine = os.environ.get("BROWSER", "chromium")
            opts = {"args": ["--no-sandbox", "--no-proxy-server"]} if engine == "chromium" else {}
            if os.environ.get("CHROME") and engine == "chromium": opts["executable_path"] = os.environ["CHROME"]
            b = getattr(p, engine).launch(**opts)
            ctx = b.new_context(viewport={"width": 360, "height": 780}, service_workers="block", bypass_csp=True)  # wait_for_function evalúa texto
            ctx.add_init_script("localStorage.setItem('qpeeg_consent',JSON.stringify({v:1,share:false}));localStorage.setItem('qpeeg_install_seen','1');" "localStorage.setItem('qpeeg_seen_version','%s');"
                                "if(!localStorage.getItem('qpeeg_state_v1'))localStorage.setItem('qpeeg_state_v1',%s)" % (VER, json.dumps(json.dumps(STATE))))
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(URL); navegador.quieto(pg)
            pg.evaluate("enterApp(false)"); navegador.quieto(pg)
            title = lambda: pg.locator("#weekDate").inner_text()
            fits = lambda: pg.evaluate("(() => { const e = document.getElementById('weekDate'); return e.scrollWidth <= e.clientWidth + 1; })()")
            today_btn = lambda: pg.locator("#todayBtn").is_visible()
            r["hoy_sin_boton"] = not today_btn()

            # Desde el calendario de calorías
            pg.evaluate("showSection('history'); historyMode = 'food'; renderHistory()"); navegador.quieto(pg)
            pg.evaluate(f"historyOffset = ({past.year} * 12 + {past.month - 1}) - (new Date().getFullYear() * 12 + new Date().getMonth()); renderHistory()"); navegador.quieto(pg)
            pg.locator(f".history-grid [data-key='{PK}']").click(); navegador.quieto(pg)
            r["abre_comida_del_dia"] = pg.evaluate("document.querySelector('.section.active').id") == "food" and pg.evaluate("foodKey()") == PK
            r["titulo_cabe"] = fits() and "←" not in title()
            r["boton_hoy"] = today_btn()
            if SHOTS: pg.screenshot(path=f"{SHOTS}/dia_pasado_comida.png")

            # Editando un día anterior no se cambia de pestaña (deslizar no hace nada); la flecha vuelve al calendario
            sec = lambda: pg.evaluate("document.querySelector('.section.active').id")
            pg.evaluate("shiftWeekTab(1)"); navegador.quieto(pg)
            pg.evaluate("shiftWeekTab(-1)"); navegador.quieto(pg)
            r["pestanas_bloqueadas"] = sec() == "food" and pg.evaluate("foodKey()") == PK
            # arrastrar de lado no mueve la pantalla (ni rebote)
            pg.mouse.move(300, 60); pg.mouse.down(); pg.mouse.move(200, 61, steps=6)
            r["arrastre_estatico"] = pg.evaluate("!document.querySelector('main').style.transform && !document.querySelector('main').getAnimations().length")
            pg.mouse.move(80, 62, steps=6); pg.mouse.up(); navegador.quieto(pg)
            r["arrastre_no_cambia"] = sec() == "food"
            r["flecha_en_comida"] = pg.evaluate("document.getElementById('homeBtn').dataset.mode") == "back"
            pg.click("#homeBtn"); navegador.quieto(pg)
            r["flecha_vuelve_al_calendario"] = sec() == "history" and pg.evaluate("viewDate()") is None
            # Entreno con registro ese día: directo a su entreno, sin "Hoy", bloqueado; la flecha va al selector y luego al calendario
            pg.evaluate("historyMode = 'workout'; renderHistory()"); navegador.quieto(pg)
            pg.locator(f".history-grid [data-key='{PK}']").click(); navegador.quieto(pg)
            r["entreno_del_dia"] = sec() == "workout" and pg.evaluate("getWorkoutDateKey()") == PK and not today_btn()
            pg.evaluate("shiftWeekTab(1)"); navegador.quieto(pg)
            r["entreno_bloqueado"] = sec() == "workout"
            pg.click("#homeBtn"); navegador.quieto(pg)
            r["flecha_al_selector"] = sec() == "week" and pg.evaluate("getWorkoutDateKey()") == PK and not today_btn()
            if SHOTS: pg.screenshot(path=f"{SHOTS}/dia_pasado_semana.png")
            pg.click("#homeBtn"); navegador.quieto(pg)
            r["selector_vuelve"] = sec() == "history" and pg.evaluate("viewDate()") is None
            # Entreno sin registro (otro día anterior): al selector de días
            other = (past - timedelta(days=2)).isoformat()
            pg.evaluate(f"openHistoryDay('{other}')"); navegador.quieto(pg)
            r["sin_registro_al_selector"] = sec() == "week" and pg.evaluate("getWorkoutDateKey()") == other
            pg.click("#homeBtn"); navegador.quieto(pg)
            # Deportes: la ventana de deportes de ese día, sin salir del calendario
            pg.evaluate(f"historyMode = 'sport'; {OFF}renderHistory()"); navegador.quieto(pg)   # el mes de ese día (el otro día pudo caer en el mes anterior)
            pg.locator(f".history-grid [data-key='{PK}']").click(); navegador.quieto(pg)
            r["deportes_ventana"] = sec() == "history" and pg.locator(".picker-overlay").count() > 0
            pg.locator(".picker-item", has_text="Correr").click(); navegador.quieto(pg)
            r["deportes_solo_confirmar"] = pg.locator(".sport-form .dialog-btn").count() == 1
            pg.locator(".sport-form .dialog-btn.accept").click(); navegador.quieto(pg)
            r["deportes_guardado_ese_dia"] = pg.evaluate(f"(state.sports['{PK}'] || []).some(s => s.k === 'run')")
            # de vuelta a Comida de ese día para probar "Hoy"
            pg.evaluate(f"historyMode = 'food'; {OFF}renderHistory()"); navegador.quieto(pg)
            pg.locator(f".history-grid [data-key='{PK}']").click(); navegador.quieto(pg)

            # "Hoy" vuelve a hoy en todas
            diag = lambda: pg.evaluate("({ vis: document.visibilityState, navFading, busy: SWIPE.busy, view: viewDate(), food: foodKey(), btnHidden: document.getElementById('todayBtn').hidden, sec: document.querySelector('.section.active').id, anims: document.getAnimations().length })")
            r_diag = {"antes_de_hoy": diag()}
            pg.locator("#todayBtn").click()
            # polling por intervalo (no por cuadro): si el motor pausa los cuadros, igual se revisa
            try: pg.wait_for_function("foodKey() === dateKey() && getWorkoutDateKey() === dateKey()", timeout=4000, polling=100); navegador.quieto(pg)
            except Exception: pass
            r["hoy_vuelve"] = pg.evaluate("foodKey() === dateKey() && getWorkoutDateKey() === dateKey()") and not today_btn()
            if not r["hoy_vuelve"]: r_diag["despues_de_hoy"] = diag(); print("DIAGNÓSTICO", json.dumps(r_diag, ensure_ascii=False))

            ctx.close(); b.close()
    finally:
        srv.terminate()
    r["errores"] = errors
    print(json.dumps(r, ensure_ascii=False, indent=1))
    sys.exit(0 if all(v for k, v in r.items() if k != "errores") and not errors else 1)


if __name__ == "__main__":
    main()
