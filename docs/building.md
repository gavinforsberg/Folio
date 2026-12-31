# Building the desktop apps

Run commands from a clean repository root. Install Node.js 24, npm and Python 3.11 or newer. Windows packaging also needs Inno Setup 6.3 or newer. The Windows build looks for `ISCC.exe` on PATH and in the usual Inno Setup 6 install folders, or accepts an explicit `ISCC` environment variable.

## Test

```sh
npm ci
npm test
npm run test:desktop
```

The storage tests use temporary files and synthetic credentials and attachments to exercise migration, password changes, encrypted backups and recovery. The desktop test uses an isolated profile. Set `FOLIO_SCREENSHOT` to `docs/preview.png` to regenerate the Library screenshot. Set `FOLIO_FILES_SCREENSHOT` to `docs/attachments.png` for the attachment view.

For a local development run, set `FOLIO_TEST_DIR` to a new, empty absolute directory before `npm start`. Without that override, the development app uses the installed app's data folder. Creating a master password there can migrate a real 1.0 library. Keep profiles, credentials and exports outside the checkout.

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

## Sign and verify updates

Run the following commands in PowerShell 7 on the Windows release account after building both packages and generating checksums. Sign the final bytes of both files.

```powershell
./tools/sign-update.ps1
node tools/verify-update.cjs
```

The release script signs the repository name, version, asset names, lengths and SHA-256 hashes. Folio verifies this signature using `update-public.pem`, then checks the package against both the signed manifest and the [GitHub release assets](https://docs.github.com/en/rest/releases/assets). The app reads the [latest published release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) only when requested. Development and test profiles skip installation.

The private release key is protected by Windows DPAPI under `%LOCALAPPDATA%\FolioReleaseKeys\update-key.dpapi`. Keep this account and its recovery material safe. A copy of the protected file alone is insufficient to sign from another account. Never commit or upload the private key. Only the public key is included in the app. The CI packaging job does not have the signing key.

The one-time `-Initialize` switch refuses to overwrite an existing key pair. Changing the verification key requires a transition release authorized by the existing key, or a fresh manual installation if the private key is lost. Update signatures are separate from Windows Authenticode and Apple code signing.

## Release checklist

- Run the tests on Windows and macOS. Verify a fresh profile reaches password setup before creating `folio.vault`.
- Use a disposable 1.0 library to check migration, credential links, lock and unlock, and backup import. Verify that a password change updates automatic recovery copies and that an earlier export opens with its original password.
- Attach a PDF, text file and image. Move the original files, reopen the library and verify previews. Export a backup, restore it and compare a saved copy byte for byte. Test lock while the PDF viewer is open.
- Check the installer in a disposable Windows account. Confirm the Start shortcut launches Folio and that removal leaves the data folder intact.
- On a Mac, open the ZIP in Finder and verify the app starts. Inspect the executable with `lipo -archs Folio.app/Contents/MacOS/Folio`.
- Review `dist/SHA256SUMS.txt`, tag the source commit as `vX.Y.Z` and attach both packages, `SHA256SUMS.txt` and `Folio-update.json` to the stable GitHub release. Verify the uploaded digests against the local files before publishing. GitHub supplies source archives.

The build creates unsigned packages. No code signing identity, notarization credentials or automatic publishing token is included.

## Windows signing and SmartScreen

Folio uses an unsigned Windows installer. Vault encryption protects personal data. Windows checks the reputation and publisher of the downloaded program separately.

- **For direct GitHub downloads**, obtain a public-trust code-signing identity such as Azure Artifact Signing. Keep the same publisher identity across releases. Sign and timestamp the app executable before packaging. Configure Inno Setup to sign the uninstaller and installer, then verify the signatures before generating the release checksums. Keep signing access restricted to the release process.
- **For installation without a SmartScreen download prompt**, package the app as MSIX, complete Microsoft Store certification and install it through the Store. Store delivery applies to those installations only.

Microsoft says even newly signed downloads can trigger warnings, including those signed with an EV certificate. See [SmartScreen reputation for app developers](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) and [code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options).

[Back to the project](../README.md)
