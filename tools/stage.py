"""Shared release inputs. Both platforms ship exactly the same offline application."""
from hashlib import file_digest
import json
from pathlib import Path
from zipfile import ZipFile
from urllib.request import urlretrieve
import sys

VERSION = "45.8.0"
HASHES = {
    "win32-x64": "5fb3a836730c6252f53240e0ba40d0d4bfad652760e8c2975331f4d3329aa025",
    "darwin-arm64": "1eab22e1101e3e3ef23e8a6972a9cf8c10c8e3b0d20609256ab6e6d96166db31",
    "darwin-x64": "e04599b69bab34a497562412bd193d325c8083a6bd55d59cabfe95426220777f",
}
APP_FILES = (
    "index.html", "main.cjs", "preload.cjs", "storage.cjs", "validation.cjs", "package.json",
    "src/theme.css", "src/theme.js",
    "src/app.js", "src/security.js", "src/security.css", "src/app.css", "src/library.js", "src/icons.js", "src/markdown.js",
    "src/attachments.js", "src/updates.js", "updater.cjs", "installer.cjs", "update-public.pem",
    "assets/InterVariable.woff2", "assets/Inter-LICENSE.txt", "assets/Lucide-LICENSE.txt",
    "assets/landscapes.png", "assets/folio.svg", "assets/icon.png", "assets/icon.ico",
    "assets/icon.icns",
)


def files():
    inputs = list(map(Path, APP_FILES))
    for path in inputs:
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(Path.cwd()):
            raise ValueError(f"Missing or unsafe application input {path}")
    return inputs


def runtime(platform):
    expected = HASHES[platform]
    package = json.loads(Path("package.json").read_text(encoding="utf-8"))
    if package["devDependencies"]["electron"] != VERSION:
        raise ValueError("Update the pinned Electron version and checksums together")
    name = f"electron-v{VERSION}-{platform}.zip"
    path = Path(".cache") / name
    if not path.exists():
        path.parent.mkdir(exist_ok=True)
        url = f"https://github.com/electron/electron/releases/download/v{VERSION}/{name}"
        urlretrieve(url, path)
    with path.open("rb") as archive:
        if file_digest(archive, "sha256").hexdigest() != expected:
            raise ValueError(f"Unexpected SHA-256 for {path}. Remove it before retrying.")
    return ZipFile(path)


if __name__ == "__main__":
    for target in sys.argv[1:]:
        with runtime(target) as source:
            print("Verified", source.filename)
