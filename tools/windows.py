"""Build the offline Windows installer with Inno Setup 6, from the repo root."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from stage import files, runtime


def compiler():
    """Allow an explicit path, PATH, and per-user or machine-wide installs."""
    configured = os.environ.get("ISCC") or shutil.which("ISCC.exe")
    if configured:
        return Path(configured)
    for env, parent in (("LOCALAPPDATA", "Programs"), ("ProgramFiles(x86)", ""),
                        ("ProgramFiles", "")):
        if env in os.environ:
            exe = Path(os.environ[env]) / parent / "Inno Setup 6" / "ISCC.exe"
            if exe.is_file():
                return exe
    raise SystemExit("Install Inno Setup 6 or set ISCC to the full path of ISCC.exe")


def main():
    iscc = compiler()
    version = json.loads(Path("package.json").read_text(encoding="utf-8"))["version"]
    output = Path("dist").resolve()
    output.mkdir(exist_ok=True)
    # Use a fresh directory every time. Neither the checkout nor an existing
    # runtime or test profile should be recursively added to an installer.
    with tempfile.TemporaryDirectory(dir=".cache", prefix="windows-") as temp:
        package = Path(temp).resolve()
        with runtime("win32-x64") as archive:
            archive.extractall(package)
        (package / "electron.exe").rename(package / "Folio.exe")
        (package / "resources/default_app.asar").unlink()
        for path in files():
            dest = package / "resources/app" / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, dest)
        subprocess.run([
            str(iscc), "/Qp", f"/DPayload={package}", f"/DAppVersion={version}",
            f"/O{output}", "tools/setup.iss"
        ], check=True)
    target = output / "Folio-Windows-x64-Setup.exe"
    print(target, target.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
