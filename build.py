"""Build a portable offline HTML file with Python's standard library."""
import base64
from pathlib import Path
from urllib.parse import quote
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def embedded_photo(name):
    """Encode a bundled example so the downloaded page can open it offline."""
    data = (ROOT / "assets" / name).read_bytes()
    encoded = base64.b64encode(data).decode("ascii")
    return "data:image/jpeg;base64," + quote(encoded, safe="")


def main():
    """Embed the worker, controls and notices in the HTML, then package that same file."""
    worker = "\n".join([
        "/* gifenc 1.0.3\n" + read("vendor/gifenc-LICENSE.md") + "*/",
        "const exports = {};",
        read("vendor/gifenc.cjs").split("//# sourceMappingURL=")[0],
        read("morph.js"),
        read("render.js"),
    ])
    page = (read("page.html")
            .replace("@@CODE_LICENSE@@", read("LICENSE").rstrip())
            .replace("@@SOURCE@@", embedded_photo("astronaut.jpg"))
            .replace("@@TARGET@@", embedded_photo("square-rayla.jpg"))
            .replace("@@WORKER@@", worker)
            .replace("@@APP@@", read("app.js")))
    folder = ROOT / "docs"
    folder.mkdir(exist_ok=True)
    html = page.encode("utf-8")
    (folder / "index.html").write_bytes(html)

    # GitHub delivers ZIP files as downloads. Fix timestamps and permissions
    # so different machines produce the same archive from the same HTML.
    downloads = ROOT / "downloads"
    downloads.mkdir(exist_ok=True)
    entry = ZipInfo("pixel-arrange.html", date_time=(1980, 1, 1, 0, 0, 0))
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    with ZipFile(downloads / "pixel-arrange.zip", "w") as archive:
        archive.writestr(entry, html)


if __name__ == "__main__":
    main()
