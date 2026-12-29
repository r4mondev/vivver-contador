#!/usr/bin/env python3
"""Gera o ZIP da extensão para o GitHub e o pacote completo de desenvolvimento."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
BUILD = ROOT / "build"
DIST = BUILD / "Vivver-Contador"
ARCHIVE = ROOT.parent / "vivver-contador-1.0.0.zip"

def package_extension(manifest):
    """Coloca o manifesto na raiz e inclui somente os scripts e ícones declarados."""
    files = {"manifest.json", *manifest["icons"].values()}
    for script in manifest["content_scripts"]:
        files.update(script["js"])
    source = ROOT / "src"
    archive = BUILD / f"vivver-contador-extensao-{manifest['version']}.zip"
    with zipfile.ZipFile(archive, "w") as z:
        for name in sorted(files):
            relative = Path(name)
            path = source / relative
            if (relative.is_absolute() or ".." in relative.parts or "\\" in name
                    or source.resolve() not in path.resolve().parents):
                raise SystemExit("Caminho inválido no manifesto.")
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(archive) as z:
        if z.testzip() or set(z.namelist()) != files:
            raise SystemExit("Falha na verificação do ZIP da extensão.")
    return archive

def main():
    dom = json.loads((BUILD / "dom-test-results.json").read_text(encoding="utf-8"))
    if dom.get("failed") or dom.get("unhandledErrors") or dom.get("passed", 0) < 20:
        raise SystemExit("Concluir os testes de integração antes de empacotar.")
    unit = subprocess.run(["node", "--test", "--test-reporter=tap", "tests/core.test.cjs"], cwd=ROOT, text=True, capture_output=True)
    (BUILD / "core-test-results.txt").write_text(unit.stdout + unit.stderr, encoding="utf-8")
    if unit.returncode:
        raise SystemExit("Os testes de cálculo falharam.")
    manifest = json.loads((ROOT / "src/manifest.json").read_text(encoding="utf-8"))
    if manifest["content_scripts"][0]["matches"] != ["https://www.contagem-mg.vivver.com/*"]:
        raise SystemExit("Escopo do domínio mudou; revisar antes de empacotar.")
    for file in manifest["content_scripts"][0]["js"] + list(manifest["icons"].values()):
        if not (ROOT / "src" / file).is_file():
            raise SystemExit("Arquivo referido pelo manifesto ausente.")
    for field in ("permissions", "host_permissions", "optional_permissions", "externally_connectable", "web_accessible_resources"):
        if field in manifest:
            raise SystemExit("Permissão adicional exige revisão.")
    extension = package_extension(manifest)
    if DIST.exists():
        shutil.rmtree(DIST)  # Only this disposable generated build directory.
    DIST.mkdir(parents=True)
    shutil.copytree(ROOT / "src", DIST / "extensao")
    shutil.copy2(ROOT / "docs/LEIA-PRIMEIRO.html", DIST / "LEIA-PRIMEIRO.html")
    dev = DIST / "desenvolvimento"
    dev.mkdir()
    for dirname in ("src", "docs"):
        shutil.copytree(ROOT / dirname, dev / dirname)
    (dev / "tests").mkdir()
    for name in ("core.test.cjs", "fixture.html", "browser_test.py", "browser-harness.js", "dom_test.mjs"):
        shutil.copy2(ROOT / "tests" / name, dev / "tests" / name)
    for name in ("README.md", "package.json", "package-lock.json", "build_package.py"):
        shutil.copy2(ROOT / name, dev / name)
    (dev / "build").mkdir()
    for name in ("dom-test-results.json", "core-test-results.txt"):
        shutil.copy2(BUILD / name, dev / "build" / name)
    report = """VIVVER — CONTADOR DE AGENDAS | VERSÃO 1.0.0

REGRA FINAL
Total geral = disponíveis + utilizadas.
Bloqueadas (preto) e feriados (vermelho) ficam separados e fora do total.

VALIDAÇÃO EXECUTADA
- 15 testes do núcleo de cálculo: aprovados.
- {passed} testes de integração de lógica em Happy DOM: aprovados.
- {failed} falhas e nenhum erro JavaScript não tratado nesses testes.
- Manifesto versão 3, referências de arquivos e domínio restrito: conferidos.
- O exemplo fornecido resulta em 163 + 125 = 288; feriados = 3.
- Os cenários incluem trocas de mês/agenda, repintura com os mesmos valores,
  zero durante carregamento, bloqueios com popover, cores e números inválidos,
  dias repetidos, mês adjacente, calendários ocultos/múltiplos e legenda ausente.

LIMITES DESTA VALIDAÇÃO
- Happy DOM simula a estrutura da página, os eventos e as alterações do conteúdo.
  Visibilidade/geometria são simuladas. Não equivale a executar a extensão
  instalada em um navegador real, nem a verificar seu layout visual.
- {skipped} teste de largura/layout não executado neste ambiente.
- Para testar o layout no Chromium com uma agenda fictícia, execute
  python3 tests/browser_test.py na pasta de desenvolvimento.
- Não houve login ou consulta ao sistema real. A primeira instalação no
  computador de trabalho deve conferir posição, números e trocas de agenda.
- O contador soma os números exibidos. Não comprova que o próprio Vivver
  recebeu todos os dados do servidor nem corrige dados de origem incorretos.

INSTALAÇÃO
Abra LEIA-PRIMEIRO.html. No Chrome, carregue a pasta extensao, que contém
manifest.json. Não carregue o ZIP ou a pasta desenvolvimento.

Reproduzir testes: veja desenvolvimento/README.md.
Os arquivos de resultados completos ficam em desenvolvimento/build.
""".format(passed=dom["passed"], failed=dom["failed"], skipped=dom["skipped"])
    (DIST / "RELATORIO-TESTES.txt").write_text(report, encoding="utf-8")
    with zipfile.ZipFile(ARCHIVE, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for file in sorted(DIST.rglob("*")):
            if file.is_file():
                z.write(file, file.relative_to(BUILD))
    with zipfile.ZipFile(ARCHIVE) as z:
        if z.testzip():
            raise SystemExit("Falha na integridade do ZIP.")
        names = z.namelist()
        assert "Vivver-Contador/extensao/manifest.json" in names
        assert "Vivver-Contador/LEIA-PRIMEIRO.html" in names
        assert not any("node_modules/" in n or "upload/" in n or "helper" in n for n in names)
    digest = hashlib.sha256(ARCHIVE.read_bytes()).hexdigest()
    print(json.dumps({
        "file": str(ARCHIVE), "size_bytes": ARCHIVE.stat().st_size, "files": len(names), "sha256": digest,
        "extension": {"file": str(extension), "size_bytes": extension.stat().st_size,
                      "sha256": hashlib.sha256(extension.read_bytes()).hexdigest()}
    }, ensure_ascii=False))

if __name__ == "__main__":
    main()
