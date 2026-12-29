# Folio

An encrypted, offline library for personal documentation, equipment records, credentials and checklists on Windows and macOS.

[![Latest release](https://img.shields.io/github/v/release/gavinforsberg/Folio)](https://github.com/gavinforsberg/Folio/releases/latest)
[![Desktop](https://github.com/gavinforsberg/Folio/actions/workflows/build.yml/badge.svg)](https://github.com/gavinforsberg/Folio/actions/workflows/build.yml)
[![Platforms](https://img.shields.io/badge/desktop-Windows%20%7C%20macOS-3167ed)](docs/quickstart.md)

| Folio 1.1.0 | Download | Installation |
| --- | --- | --- |
| Windows 11 x64 | [Windows Setup (.exe)](https://github.com/gavinforsberg/Folio/releases/download/v1.1.0/Folio-Windows-x64-Setup.exe) | Run Setup and open **Folio** from Start. |
| macOS 13+ · Apple silicon and Intel | [Universal Mac app (.zip)](https://github.com/gavinforsberg/Folio/releases/download/v1.1.0/Folio-Mac-Universal.zip) | Open the ZIP, then drag **Folio.app** to **Applications**. |

Both downloads lack a publisher signature. The Mac app is unnotarized. Your operating system may warn or prevent launch. Review the [release notes and checksums](https://github.com/gavinforsberg/Folio/releases/tag/v1.1.0) before installing.

See the [Quick Start](docs/quickstart.md) to set up your master password, upgrade from 1.0 or transfer a library. **Folio cannot reset a forgotten master password.** Keep a copy somewhere safe outside Folio.

## Overview

Start with a home storage server. Record its model, location and address, then link its login, network guide and monthly backup checklist. When you need to restore a file, you can find the procedure and sign-in details from the server record.

<img src="./docs/preview.png" alt="Folio Library with landscape covers for three favorites, a list of documents and five example collections" width="1000">

- **Articles** support Markdown headings, lists, emphasis, code, quotations, web links and a preview.
- **Assets** hold custom fields alongside your notes. Search can find a device by an address or model number.
- **Credentials** store a username, password, login URL and notes. Link a credential to multiple assets and update the password in one place.
- **Checklists** remember completed steps between sessions. Reset a list when you want to use it again.
- **The library** supports collections, tags, favorites, recent documents, list and grid views, filters and a recoverable trash folder.

Folio works without an account. Your library and backups stay on your devices. Folio uses scrypt to derive a key from your master password and AES-256-GCM to encrypt and authenticate the vault and backups. The repository contains the application and fictional examples.

Folio has not received an independent security audit. Encryption protects saved data at rest. Someone with access to an unlocked session or a compromised device may still be able to read your records.

## Status & roadmap

### New in Folio v1.1.0

- Lock manually or let Folio lock after five minutes of inactivity, when the computer locks or when it sleeps.
- Generate passwords, reveal them briefly or copy them from a linked credential.
- Convert the 1.0 database and automatic recovery copies to encrypted files. Previously exported JSON files remain unencrypted.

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
