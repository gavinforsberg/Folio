# Folio

An encrypted, offline library for personal documentation, equipment records, attachments, credentials and checklists on Windows and macOS.

[![Latest release](https://img.shields.io/github/v/release/gavinforsberg/Folio)](https://github.com/gavinforsberg/Folio/releases/latest)
[![Build and tests](https://github.com/gavinforsberg/Folio/actions/workflows/build.yml/badge.svg)](https://github.com/gavinforsberg/Folio/actions/workflows/build.yml)
[![License](https://img.shields.io/badge/license-MIT-037c61)](LICENSE)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-3167ed)](#install)

## Install

| Folio 1.4.0 | Download | Installation |
| --- | --- | --- |
| Windows 11 x64 | [Windows Setup (.exe)](https://github.com/gavinforsberg/Folio/releases/download/v1.4.0/Folio-Windows-x64-Setup.exe) | Run Setup and open **Folio** from Start. |
| macOS 13+ · Apple silicon and Intel | [Universal Mac app (.zip)](https://github.com/gavinforsberg/Folio/releases/download/v1.4.0/Folio-Mac-Universal.zip) | Open the ZIP, then drag **Folio.app** to **Applications**. |

Both downloads lack a publisher signature. The Mac app is unnotarized. Your operating system may warn or prevent launch. Review the [release notes and checksums](https://github.com/gavinforsberg/Folio/releases/tag/v1.4.0) before installing.

**Already using 1.3 or later?** Choose **Settings → Check for Updates**. Folio checks GitHub, verifies the newer release, installs it and restarts. [How updates work](docs/quickstart.md#update-folio)

See the [Quick Start](docs/quickstart.md) to set up your master password, upgrade an older library or transfer a library. **Folio cannot reset a forgotten master password.** Keep a copy somewhere safe outside Folio.

## Overview

Start with a home storage server. Record its model, location and address, attach the manual, then link its login, network guide and monthly backup checklist. When you need to restore a file, you can find the procedure and sign-in details from the server record.

<img src="./docs/preview.png" alt="Folio Library with favorites and a folder directory showing the number of articles, assets, credentials and checklists in each folder" width="1000">

- **Articles** support Markdown headings, lists, emphasis, code, quotations, web links and a preview.
- **Attachments** keep manuals, receipts, photos and other files with a record. Search by filename and preview PDFs, images and text locally.
- **Assets** include optional device details and custom fields. Search by serial number, address, model or attached config filename.
- **Credentials** store a username, password, login URL and notes. Link a credential to multiple assets and update the password in one place.
- **Checklists** remember completed steps between sessions. Reset a list when you want to use it again.
- **The library** supports folders, tags, favorites, recent documents, list and grid views, filters and a recoverable trash folder.

Folio works without an account. Your library and backups stay on your devices. Folio uses scrypt to derive a key from your master password and AES-256-GCM to encrypt and authenticate the vault and backups. The repository contains the application and fictional examples.

Folio has not received an independent security audit. Encryption protects saved data at rest. Someone with access to an unlocked session or a compromised device may still be able to read your records.

## Status & roadmap

### New in Folio v1.4.0

- Choose **System**, **Light** or **Dark** in **Settings → Appearance**. The lock screen follows your selection too.
- Browse the Library by folder. Open a count to see just the articles, assets, credentials or checklists for that folder. **All documents** keeps the combined list available.
- Record device details and attach network configs such as `.unifi`, `.unf`, `.cfg` and `.conf`. [See the full list of supported files and size limits](docs/quickstart.md#attach-documents-and-images).

### Updates in v1.3.0

- Check for updates when you choose. Folio makes no scheduled update requests. Your vault, credentials and attachments stay local.
- Follow download progress, cancel a download or retry after going offline. Folio verifies the signed update manifest and the downloaded file before installation.

### Attachments in v1.2.0

- Choose **Attach files** on an article, asset, checklist or credential. Folio saves an encrypted copy and includes it in backups.
- Select a PDF, text file or supported image to preview it without exporting. Use **Save a copy** for an unencrypted file you can open in another app.
- Attach up to 25 MiB per file and 100 MiB across the library. [See supported formats and upgrade notes](docs/quickstart.md#attach-documents-and-images).

<img src="./docs/attachments.png" alt="A home network article with an equipment manual, maintenance notes and a network diagram attached" width="1000">

### Possible next steps

- Import a folder of Markdown files.
- Save a custom asset layout as a reusable template.

These ideas are unscheduled. The current version supports one local library per operating system account. Use a backup to move between machines. There is no automatic sync.

## Development

Install Node.js 24 with npm, then run the following from a clean checkout.

```sh
npm ci
npm test
npm run test:desktop
npm start
```

The desktop test uses a throwaway profile and replaces native file dialogs in the test process. See [Building the desktop apps](docs/building.md) for package creation and validation. [GitHub Actions](.github/workflows/build.yml) runs the tests on Windows and macOS.

## Contributing

Include the platform, Folio version and steps to reproduce a problem in [an issue](https://github.com/gavinforsberg/Folio/issues). Use fictional examples. Keep real credentials, vaults, backups and screenshots of personal records out of public issues.

## Acknowledgments

Folio follows the offline desktop approach of [Savor](https://github.com/gavinforsberg/Savor). It uses [Electron](https://github.com/electron/electron), [Inter](assets/Inter-LICENSE.txt) and [Lucide](assets/Lucide-LICENSE.txt). The landscape illustrations were generated for Folio.

## License

Folio is available under the [MIT License](LICENSE).
