"""Build a portable offline HTML file with Python's standard library."""
import base64
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def embedded_photo(name):
    data = (ROOT / "assets" / name).read_bytes()
    encoded = base64.b64encode(data).decode("ascii")
    return "data:image/jpeg;base64," + quote(encoded, safe="")


def main():
    worker = "\n".join([
        "/* gifenc 1.0.3\n" + read("vendor/gifenc-LICENSE.md") + "*/",
        "const exports = {};",
        read("vendor/gifenc.cjs").split("//# sourceMappingURL=")[0],
        read("morph.js"),
        read("render.js"),
    ])
    page = (read("page.html")
            .replace("@@SOURCE@@", embedded_photo("astronaut.jpg"))
            .replace("@@TARGET@@", embedded_photo("square-rayla.jpg"))
            .replace("@@WORKER@@", worker)
            .replace("@@APP@@", read("app.js")))
    folder = ROOT / "docs"
    folder.mkdir(exist_ok=True)
    (folder / "index.html").write_bytes(page.encode("utf-8"))


if __name__ == "__main__":
    main()
