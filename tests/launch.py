"""Exercise installation and first launch on temporary GitHub-hosted runners."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time

if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("Install and uninstall tests require a disposable hosted runner.")


def verify_launch(binary, profile):
    env = dict(os.environ, FOLIO_TEST_DIR=str(profile))
    app = subprocess.Popen([binary], env=env)
    try:
        for _ in range(80):
            if app.poll() is not None:
                raise RuntimeError(f"Folio exited early with {app.returncode}")
            db = profile / "folio.sqlite3"
            if db.is_file():
                try:
                    with sqlite3.connect(db) as connection:
                        row = connection.execute("SELECT document FROM library").fetchone()
                except sqlite3.OperationalError:
                    row = None
                if row and len(json.loads(row[0])["items"]) == 12:
                    connection.close()
                    print("Packaged Folio initialized the example library")
                    return
            time.sleep(0.5)
        raise RuntimeError("Folio did not finish initializing the library")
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
        assert (profile / "folio.sqlite3").exists()
    elif sys.platform == "darwin":
        subprocess.run(["ditto", "-x", "-k", "dist/Folio-Mac-Universal.zip", work], check=True)
        executable = work / "Folio.app/Contents/MacOS/Folio"
        subprocess.run(["lipo", "-verify_arch", "x86_64", "arm64", executable], check=True)
        verify_launch(executable, profile)
    else:
        raise SystemExit("Unsupported host")

