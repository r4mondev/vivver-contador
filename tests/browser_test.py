"""Browser integration checks against an isolated, synthetic Vivver-like calendar.

Run with: python3 tests/browser_test.py
No Vivver connection, credentials, or personal data are used.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import sys
import time

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = Path(__file__).with_name("fixture.html")
SCRIPTS = (ROOT / "src" / "contador-core.js", ROOT / "src" / "contador.js")
EXPECTED = {"blocked": "0", "available": "163", "used": "125", "holiday": "3", "total": "288"}


def main() -> int:
    (ROOT / "build").mkdir(exist_ok=True)
    for script in SCRIPTS:
        if not script.is_file():
            print(f"Missing implementation file: {script}", file=sys.stderr)
            return 2
    results: list[dict] = []
    with sync_playwright() as p:
        chromium = os.environ.get("VIVVER_TEST_CHROMIUM") or shutil.which("chromium")
        browser = p.chromium.launch(executable_path=chromium, headless=True, args=["--no-sandbox"])
        context = browser.new_context(viewport={"width": 1320, "height": 940}, reduced_motion="reduce")
        page = context.new_page()
        console_errors: list[str] = []
        page.on("pageerror", lambda error: console_errors.append(str(error)))
        # Use the permitted origin, served entirely from this in-memory fixture.
        # Every network request is intercepted; the test cannot contact Vivver.
        page.route("**/*", lambda route: route.fulfill(status=200, content_type="text/html", body=FIXTURE.read_text(encoding="utf-8")) if route.request.resource_type=="document" else route.abort())

        def reset():
            console_errors.clear()
            page.goto("https://www.contagem-mg.vivver.com/desktop", wait_until="domcontentloaded")
            for script in SCRIPTS:
                page.add_script_tag(content=script.read_text(encoding="utf-8"))
            expect(page.locator("#agenda-a vivver-contador")).to_have_count(1, timeout=7000)
            ready()

        def host(agenda="agenda-a"):
            return page.locator(f"#{agenda} vivver-contador")

        def ready(agenda="agenda-a"):
            expect(host(agenda)).to_have_attribute("data-state", "ready", timeout=7000)

        def values(expected=EXPECTED, agenda="agenda-a"):
            ready(agenda)
            for key, value in expected.items():
                expect(host(agenda).locator(f'[data-count="{key}"]')).to_have_text(str(value), timeout=7000)

        def run(name, test):
            start = time.monotonic()
            try:
                reset()
                test()
                if console_errors:
                    raise AssertionError("JavaScript errors: " + "; ".join(console_errors))
                results.append({"name": name, "ok": True, "seconds": round(time.monotonic()-start, 3)})
                print("PASS", name, flush=True)
            except Exception as exc:
                results.append({"name": name, "ok": False, "error": str(exc), "seconds": round(time.monotonic()-start, 3)})
                print("FAIL", name, "\n", str(exc), flush=True)
                page.screenshot(path=str(ROOT / "build" / f"test-failure-{len(results):02}.png"), full_page=True)

        run("Soma do print: 163 disponíveis + 125 utilizadas = 288", lambda: values())

        def blocked_holiday():
            page.evaluate("fixture.addBlocked(1); fixture.addHoliday(1)")
            values({**EXPECTED, "blocked":"1", "holiday":"4"})
        run("Preto e vermelho separados; tooltip não duplica bloqueio", blocked_holiday)

        def adjacent():
            page.evaluate("fixture.addOutsideMonth()")
            values()
        run("Etiquetas de dezembro não entram em novembro", adjacent)

        def dynamic_text():
            page.evaluate("fixture.setBadge(3,'available',11)")
            values({**EXPECTED, "available":"164", "total":"289"})
        run("Alteração de quantidade recalcula automaticamente", dynamic_text)

        def unknown():
            page.evaluate("fixture.addBadge(6,'unknown',7)")
            expect(host()).to_have_attribute("data-state", "error", timeout=7000)
            expect(host().locator('[data-count="total"]')).not_to_have_text("288")
        run("Cor desconhecida sinaliza erro e não publica parcial", unknown)

        def invalid_number():
            page.evaluate("fixture.setBadge(3,'available','8 vagas')")
            expect(host()).to_have_attribute("data-state", "error", timeout=7000)
            expect(host().locator('[data-count="total"]')).not_to_have_text("288")
        run("Texto inválido sinaliza erro e não publica parcial", invalid_number)

        def hidden():
            page.evaluate("fixture.second(true)")
            values()
            expect(page.locator("#agenda-hidden vivver-contador")).to_have_count(0)
        run("Calendário oculto não recebe nem interfere no resumo", hidden)

        def multiple():
            page.evaluate("fixture.second(false)")
            expect(page.locator("#agenda-b vivver-contador")).to_have_count(1, timeout=7000)
            values()
            values({"blocked":"0","available":"5","used":"7","holiday":"0","total":"12"},"agenda-b")
        run("Duas agendas visíveis têm totais independentes", multiple)

        def duplicate():
            page.evaluate("fixture.duplicateDay(3)")
            expect(host()).to_have_attribute("data-state", "error", timeout=7000)
        run("Dia duplicado não resulta em soma dobrada silenciosa", duplicate)

        def idempotent():
            page.add_script_tag(content=SCRIPTS[1].read_text(encoding="utf-8"))
            expect(host()).to_have_count(1)
            values()
            page.evaluate("fixture.setBadge(3,'used',9)")
            values({**EXPECTED,"used":"126","total":"289"})
        run("Inicialização repetida não duplica o painel", idempotent)

        def zero():
            page.evaluate("fixture.clear()")
            values({k:"0" for k in EXPECTED})
        run("Calendário carregado sem etiquetas exibe zeros", zero)

        def new_table():
            page.evaluate("fixture.replaceCalendar()")
            values({"blocked":"0","available":"4","used":"6","holiday":"0","total":"10"})
            expect(host()).to_have_count(1)
        run("Substituição do calendário atualiza sem painel duplicado", new_table)

        def navigation():
            page.locator('#agenda-a [data-calendar-nav="next"]').click()
            expect(host()).to_have_attribute("data-state", "loading", timeout=500)
            expect(host().locator('[data-count="total"]')).not_to_have_text("288")
            values({"blocked":"0","available":"5","used":"7","holiday":"0","total":"12"})
        run("Navegação limpa totais antigos durante carregamento", navigation)

        def busy():
            page.evaluate("fixture.markBusy(true)")
            expect(host()).to_have_attribute("data-state","loading",timeout=1500)
            expect(host().locator('[data-count="total"]')).not_to_have_text("288")
            page.evaluate("fixture.markBusy(false)")
            values()
        run("Indicador de carregamento impede resultado antigo", busy)

        def narrow():
            page.set_viewport_size({"width":500,"height":1000})
            values()
            box=host().bounding_box()
            if not box or box["x"]<0 or box["x"]+box["width"]>502:
                raise AssertionError(f"Painel extrapola largura: {box}")
            page.screenshot(path=str(ROOT/"build"/"preview-narrow.png"), full_page=True)
            page.set_viewport_size({"width":1320,"height":940})
        run("Painel cabe no calendário estreito", narrow)

        reset()
        page.evaluate("fixture.addBlocked(1)")
        values({**EXPECTED,"blocked":"1"})
        page.screenshot(path=str(ROOT/"build"/"preview-desktop.png"), full_page=True)
        context.close()
        browser.close()

    result = {"passed":sum(r["ok"] for r in results),"failed":sum(not r["ok"] for r in results),"tests":results,"environment":"Chromium headless; synthetic DOM fixture; no external requests"}
    (ROOT/"build"/"browser-test-results.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({"passed":result["passed"],"failed":result["failed"]},ensure_ascii=False))
    return 0 if result["failed"]==0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
