"""Exercise installation and first launch on temporary GitHub-hosted runners."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

if os.environ.get("FOLIO_RUNNER") != "github-hosted":
    raise SystemExit("Install and uninstall tests require a disposable hosted runner.")

VERSION = json.loads(Path("package.json").read_text(encoding="utf-8"))["version"]


def verify_launch(binary, profile):
    env = dict(os.environ, FOLIO_TEST_DIR=str(profile))
    app = subprocess.Popen([binary], env=env)
    try:
        for _ in range(80):
            if app.poll() is not None:
                raise RuntimeError(f"Folio exited early with {app.returncode}")
            # The status request from the renderer records a non-sensitive
            # version marker. First launch must wait for password setup.
            marker = profile / ".folio-version"
            if marker.is_file() and marker.read_text().strip() == VERSION:
                assert not (profile / "folio.sqlite3").exists()
                assert not (profile / "folio.vault").exists()
                print("Packaged Folio reached password setup without writing a library")
                return
            time.sleep(0.5)
        raise RuntimeError("Folio did not reach password setup")
    finally:
        if app.poll() is None:
            app.terminate()
        app.wait(timeout=15)


with tempfile.TemporaryDirectory() as temp:
    work = Path(temp)
    profile = work / "profile"
    if sys.platform == "win32":
        folder = work / "program"
        silent = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]
        subprocess.run(["dist/Folio-Windows-x64-Setup.exe", *silent, f"/DIR={folder}"], check=True)
        verify_launch(folder / "Folio.exe", profile)
        subprocess.run([folder / "unins000.exe", *silent], check=True)
        assert not (folder / "Folio.exe").exists()
        assert (profile / ".folio-version").exists()
    elif sys.platform == "darwin":
        subprocess.run(["ditto", "-x", "-k", "dist/Folio-Mac-Universal.zip", work], check=True)
        executable = work / "Folio.app/Contents/MacOS/Folio"
        subprocess.run(["lipo", executable, "-verify_arch", "x86_64", "arm64"], check=True)
        verify_launch(executable, profile)
    else:
        raise SystemExit("Unsupported host")
