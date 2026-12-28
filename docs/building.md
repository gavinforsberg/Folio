# Building the desktop apps

Run commands from a clean repository root. Install Node.js 24, npm and Python 3.11 or newer. Windows packaging also needs Inno Setup 6.3 or newer. The Windows build looks for `ISCC.exe` on PATH and in the usual Inno Setup 6 install folders, or accepts an explicit `ISCC` environment variable.

## Test

```sh
npm ci
npm test
npm run test:desktop
```

Set `FOLIO_SCREENSHOT` to `docs/preview.png` to regenerate the Library screenshot from a temporary example profile. For a local development run use `npm start`. Set `FOLIO_TEST_DIR` to an empty absolute path if you want a separate development profile.

## Package

Build Windows Setup on Windows with the following commands.

```sh
python tools/stage.py win32-x64
python tools/windows.py
```

The universal Mac ZIP can be assembled on either operating system.

```sh
python tools/universal.py
python tools/checksums.py
```

Run the checksum command once both files are in `dist/`. [stage.py](../tools/stage.py) lists the only app files allowed into the packages. It downloads missing Electron runtime archives to `.cache/` and checks them against pinned SHA-256 digests. These match the Electron package's `checksums.json` for version 45.8.0. Update the version and digests together when upgrading.

[universal.py](../tools/universal.py) combines the original Intel and Apple silicon Mach-O slices at aligned offsets. It reopens the output and verifies executable permissions, slice hashes, framework symlinks, V8 snapshots, app metadata and staged resources. The ZIP preserves macOS links even on a Windows build machine.

## Release checklist

- Run the tests and inspect the example library on each target platform available.
- Check the installer in a disposable Windows account. Confirm the Start shortcut launches Folio and that removal leaves the data folder intact.
- On a Mac, open the ZIP in Finder and verify the app starts. Inspect the executable with `lipo -archs Folio.app/Contents/MacOS/Folio`.
- Review `dist/SHA256SUMS.txt`, tag the source commit and attach the two packages and checksum file to the corresponding release. Source archives are supplied by GitHub.

The build creates unsigned packages. No code signing identity, notarization credentials or automatic publishing token is included.

[Back to the project](../README.md)

