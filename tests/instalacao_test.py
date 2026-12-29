"""Valida o assistente offline em armazenamento isolado do Chromium, sem pastas reais."""
from pathlib import Path
import base64
import json
import os
import shutil
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "src/manifest.json").read_text(encoding="utf-8"))["version"]
ASSISTANT = ROOT / f"build/instalar-vivver-contador-{VERSION}.html"
PACKAGE = ROOT / f"build/vivver-contador-extensao-{VERSION}.zip"


def main():
    with ZipFile(PACKAGE) as z:
        contents = {name: z.read(name) for name in z.namelist()}
        assert z.testzip() is None
        assert len(contents) == len(z.namelist()) == 8
        assert all((ROOT / "src" / name).read_bytes() == data for name, data in contents.items())
    with sync_playwright() as p:
        chromium = os.environ.get("VIVVER_TEST_CHROMIUM") or shutil.which("chromium")
        browser = p.chromium.launch(executable_path=chromium, headless=True)
        page = browser.new_page(viewport={"width": 960, "height": 910})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", lambda route: route.fulfill(
            content_type="text/html", body=ASSISTANT.read_text(encoding="utf-8")
        ) if route.request.resource_type == "document" else route.abort())
        # O seletor é simulado. A escrita e a leitura usam arquivos reais no armazenamento
        # privado temporário da origem do teste, sem acesso à agenda ou à pasta da pessoa.
        page.add_init_script("""window.showDirectoryPicker = async (o) => {
          if(o.mode!=='readwrite') throw Error('mode');
          return navigator.storage.getDirectory();
        }""")
        page.goto("https://example.org/assistente")
        prep = page.locator("#prep")
        msg = page.locator("#status")
        expect(prep).to_be_enabled()
        page.get_by_role("button", name="Edge", exact=True).click()
        expect(page.locator("#address")).to_have_text("edge://extensions")
        expect(page.locator("#load")).to_have_text("Carregar descompactado")
        page.get_by_role("button", name="Chrome", exact=True).click()
        expect(page.locator("#address")).to_have_text("chrome://extensions")
        page.screenshot(path=str(ROOT / "build/assistente.png"), full_page=True)
        for width in (320,390,640,960):
            page.set_viewport_size({"width":width, "height":840})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        prep.click()
        expect(msg).to_contain_text("Arquivos conferidos")
        writes = page.evaluate("""async () => {
          const root = await navigator.storage.getDirectory();
          const dir = await root.getDirectoryHandle(dest);
          const result = {};
          async function read(d, prefix){
            for await(const [name, file] of d.entries()){
              if(file.kind==='directory') await read(file,prefix+name+'/');
              else result[prefix+name]=btoa(String.fromCharCode(...new Uint8Array(await (await file.getFile()).arrayBuffer())));
            }
          }
          await read(dir, '');
          return result;
        }""")
        assert {k:base64.b64decode(v) for k,v in writes.items()} == contents
        page.reload()
        prep.click()
        expect(msg).to_contain_text("já tem arquivos")
        page.evaluate("() => {window.showDirectoryPicker=async()=>{throw new DOMException('cancel','AbortError')}}")
        prep.click()
        expect(msg).to_contain_text("cancelada")
        page.evaluate("() => {window.showDirectoryPicker=async()=>{throw new DOMException('negado','NotAllowedError')}}")
        prep.click()
        expect(msg).to_contain_text("Baixe o ZIP")
        page.add_init_script("Object.defineProperty(window, 'showDirectoryPicker', {value:undefined, writable:false})")
        page.goto("https://example.org/sem-seletor")
        expect(prep).to_be_disabled()
        expect(msg).to_contain_text("indisponível")
        assert not errors, errors
        browser.close()
        print("OK: ZIP e assistente idênticos, Chrome/Edge, 4 larguras, pasta ocupada, cancelamento, permissão negada e alternativa sem seletor.")


if __name__ == "__main__":
    main()
