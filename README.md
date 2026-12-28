# Folio

A personal, offline library for how-to articles, equipment records and repeatable checklists on Windows and macOS.

[![Latest release](https://img.shields.io/github/v/release/gavinforsberg/Folio)](https://github.com/gavinforsberg/Folio/releases/latest)
[![Desktop](https://github.com/gavinforsberg/Folio/actions/workflows/build.yml/badge.svg)](https://github.com/gavinforsberg/Folio/actions/workflows/build.yml)
[![Platforms](https://img.shields.io/badge/desktop-Windows%20%7C%20macOS-3167ed)](docs/quickstart.md)

| Folio 1.0.0 | Download | Installation |
| --- | --- | --- |
| Windows 11 x64 | [Windows Setup (.exe)](https://github.com/gavinforsberg/Folio/releases/download/v1.0.0/Folio-Windows-x64-Setup.exe) | Run Setup and open **Folio** from Start. |
| macOS 13+ · Apple silicon and Intel | [Universal Mac app (.zip)](https://github.com/gavinforsberg/Folio/releases/download/v1.0.0/Folio-Mac-Universal.zip) | Open the ZIP, then drag **Folio.app** to **Applications**. |

Both downloads lack a publisher signature. The Mac app is unnotarized. Your operating system may warn or prevent launch. Review the [release notes and checksums](https://github.com/gavinforsberg/Folio/releases/tag/v1.0.0) before installing.

See the [Quick Start](docs/quickstart.md) to create your first linked documents, clear the examples or transfer a library.

## Overview

Start with a piece of equipment, such as your home storage server. Give it fields for its model, location and address. Link it to a network diagram description and a monthly backup checklist. When you need to restore a file, you can open the server record and follow its links to the procedure.

<img src="./docs/preview.png" alt="Folio Library with landscape covers for three favorites, a list of documents and five example collections" width="1000">

- **Articles** support Markdown headings, lists, emphasis, code, quotations, web links and a preview.
- **Assets** hold custom fields alongside your notes. Search can find a device by an address or model number.
- **Checklists** remember completed steps between sessions. Reset a list when you want to use it again.
- **The library** supports collections, tags, favorites, recent documents, list and grid views, filters and a recoverable trash folder.

Folio runs locally without an account. The public repository contains the application and fictional examples. Your own library stays in a separate SQLite database on your computer. Files and backups are unencrypted. Keep credentials in a password manager and store exports outside the repository.

## Status & roadmap

### Folio v1.0.0

The first release includes the three document types, two-way navigation between related records, offline search, JSON backup and restore, and automatic recovery copies.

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

Include the platform, Folio version and steps to reproduce a problem in [an issue](https://github.com/gavinforsberg/Folio/issues). Use fictional examples. Please keep actual backups, screenshots of personal records and device details out of public issues.

## Acknowledgments

Folio follows the offline desktop approach of [Savor](https://github.com/gavinforsberg/Savor). It uses [Electron](https://github.com/electron/electron), [Inter](assets/Inter-LICENSE.txt) and [Lucide](assets/Lucide-LICENSE.txt). The landscape illustrations were generated for Folio.

