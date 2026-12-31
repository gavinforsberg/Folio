# Folio quick start

Download [Folio for Windows or macOS](https://github.com/gavinforsberg/Folio/releases/latest). The desktop app includes its runtime. You can use it without Node.js, a server or a network connection.

## Protect your library

Create and confirm a unique master password of 12 to 1,024 characters. A long passphrase is easier to remember. Keep a copy somewhere safe outside Folio. **There is no password reset or recovery key.**

**Upgrading from 1.1 or 1.2?** Choose **Settings → Export backup**, close Folio and [install 1.3 or later](https://github.com/gavinforsberg/Folio/releases/latest) manually once. Open your existing library with the same master password. Use **Check for Updates** for future releases.

**Upgrading from 1.0?** Close the old app before installing. When you create the master password, Folio converts the existing SQLite library and its automatic JSON recovery copies. It verifies the encrypted replacements before removing the old files. Previous manual JSON exports and copies on other devices remain readable without a password. Keep them private.

Choose **Lock** when you step away. Folio also locks after five minutes of inactivity in the app, when you lock the computer or when it sleeps. Enter your master password to return.

To change your master password, open **Settings** and enter your current and new passwords. This updates the local vault and automatic recovery copies. Earlier exports still require the password in use when you made them. Make a fresh export after the change.

## Update Folio

1. Save your edits and open **Settings**. Your installed version appears above the backup controls.
2. Choose **Check for Updates** when you are ready to restart. Folio asks GitHub for the newest stable release. If you already have it, Folio stays open.
3. If a newer version is available, Folio downloads it automatically. You can cancel before installation. Folio verifies the signed release information and the package hash, installs the update and restarts. Enter your current master password to continue.

Windows Setup uses the current installation folder. On macOS, keep **Folio.app** in a writable Applications folder. If Folio cannot replace the app there, it shows the verified ZIP in Finder so you can install it manually. Your operating system may ask you to approve installation or launch.

Update checks run only when requested. GitHub receives normal network requests for the release and files. Folio sends no library data, passwords or account tokens. Locking the library cancels a pending check or download. If verification fails, Folio stops before installation. Try again later or review the [release page](https://github.com/gavinforsberg/Folio/releases/latest).

## Choose an appearance

Open **Settings → Appearance**. **System** follows your computer as it changes between light and dark. Choose **Light** or **Dark** to keep one look on this device, including on the lock screen.

## Browse by folder

**Library** shows your favorites and one row per folder. Existing collections appear as folders automatically. Select a folder name to see everything in it, or choose a count to open one category. Use the tabs to switch categories within the folder. **Unfiled** holds records without a folder. Choose **All documents** in the sidebar to browse across folders.

## Explore the example library

Open **Home network overview**, then scroll down to **Related documents**. Open **Synology NAS** and follow the link to **Monthly backup routine**. Check off a step, close the document and reopen it. The step stays checked until you clear it or choose **Reset**.

New libraries include 12 examples. To clear them, choose **Settings → Remove examples** and review the confirmation. Saving edits, moving an example to another folder or changing its checklist turns it into your own document. Starring an example alone does not keep it. The five starter folders remain, and you can rename or remove them from their **…** menus.

## Build your own set of records

1. Use **+** beside **Folders** to create a folder such as **Home network**.
2. Open that folder, choose **Assets**, then **New asset**. Add a title. Select a device type or type your own. Fill in any IP address, manufacturer, model, serial number, MAC address, hostname or location you want to track. Choose **Add field** for custom details. Select **Save document**.
3. Return to the folder. Choose **Articles → New article** to write an article, such as **How to restore a file**. Use **Preview** to check its formatting.
4. Expand **Related documents**, search for your asset and select it. Save the article. Each document now links to the other.
5. Choose **Checklists → New checklist** in the folder to make a reusable list. Press Enter in a step to add another. Use the arrow controls to reorder your steps.

Use the star on a document to add it to Favorites. Library shows up to three favorites. **View all** opens the full list. Pick a landscape under **Card cover** in the editor to change a card's artwork.

![Editing a network asset in dark mode](asset.png)

## Attach documents and images

Before attaching a network config, update Folio to **1.4 or later** on every device that will open the library or restore a backup. Older versions can reject records with newer file extensions. Configs can contain passwords or keys. Folio encrypts them with your other attachments and keeps them in encrypted backups. Keep the original and any exported copies secure.

1. Open an article, asset, checklist or credential. Choose **Attach files** and select one or more files. Folio saves them immediately on an existing record. When creating or editing a record, choose **Save document** or **Save credential** to commit the attachments with your other edits.
2. Find the record later by searching for a filename. The paperclip count shows how many files are attached. Search looks at filenames and record text. It does not index the contents of files.
3. Choose the eye or filename to preview a PDF, supported image or text file. PDFs open in a separate window. Close it with **Esc**. Text previews show up to the first 256 KiB as plain text. Locking Folio closes previews.
4. Choose **Save a copy** to use a file in another app. **The saved copy is unencrypted.** Choose a private folder and only open files you trust.
5. Choose **×** to remove an attachment. Removing it in the editor takes effect when you save. A trashed record keeps its attachments. Restore it before opening or exporting them.

Folio stores independent copies. You can move the originals afterward. Changes made to an original or exported copy do not update Folio. To replace a file, attach the new version and remove the older one. Earlier backups can still contain removed files.

| File type | Supported extensions | Preview |
| --- | --- | --- |
| Network configs | unifi, unf, ubk, cfg, conf, config, ini, yaml, yml, toml, properties, ovpn, rsc | Save a copy |
| Backups and archives | backup, bak, bin, zip, tar, gz, tgz | Save a copy |
| PDF | pdf | In Folio |
| Text and data | txt, md, csv, tsv, log, json, xml | Plain text |
| Images | png, jpg, jpeg, gif, webp, bmp | In Folio |
| Other images | heic, tif, tiff | Save a copy |
| Documents and books | doc, docx, rtf, odt, pages, epub | Save a copy |
| Spreadsheets | xls, xlsx, ods, numbers | Save a copy |
| Presentations | ppt, pptx, odp, key | Save a copy |

Choose regular files with filenames valid on both Windows and macOS. Each attachment can be up to **25 MiB**. The library holds **100 MiB** of attachments, including trash. Check usage in **Settings**. Duplicating a record keeps the same files without counting them twice. Removing a file from one copy leaves the other intact.

## Link a credential to equipment

1. Open an asset and choose **Add credential**. The asset is already selected. You can also start from **Credentials → New credential**.
2. Give the login a title, enter a username and optional login URL, then type a password or choose **Generate**. Keep passwords in the dedicated password field. Titles, notes and custom fields are searchable.
3. Select any additional equipment under **Linked assets & documents** and save. To use a login you already saved, open another asset, choose **Link existing**, select the credential and save the asset.
4. Open the linked credential to copy its username or password. The eye button reveals the password for up to 15 seconds. When editing, leave the password blank to keep the existing one.

Folio clears a copied credential from the clipboard after 30 seconds if its contents are unchanged. Clipboard managers, operating system history and synced devices can retain separate copies.

## Shortcuts

| Command | Windows | Mac |
| --- | --- | --- |
| Lock Folio | Ctrl Shift L | ⌘ Shift L |
| Search from the library or a document | Ctrl K or / | ⌘ K or / |
| Create an article | Ctrl N | ⌘ N |
| Save the editor | Ctrl S | ⌘ S |
| Bold or italic in the body | Ctrl B or Ctrl I | ⌘ B or ⌘ I |
| Back or cancel | Esc | Esc |

Use **Filter** to narrow the current view by type and tag. Search covers titles, body text, folders, tags, fields, steps and filenames. It excludes trash. Restore deleted documents from **Trash → … → Restore**. Emptying the trash permanently removes all trashed documents from the current library, including any hidden by a filter.

## Back up or move a library

1. Choose **Settings → Export backup** to save an encrypted `.folio` file. It includes credentials, folders, documents, attachments and trash. Keep a copy on another device.
2. On the destination, unlock Folio or set up a new master password. Export the current library first if you want to keep it.
3. Choose **Settings → Import backup**. Supply the backup's original master password when needed, then review the confirmation. **Import replaces the entire destination library.** The destination keeps its own master password.

You can also import a legacy Folio JSON backup. Its original file stays unencrypted.

**Settings → Show data folder** opens the folder containing `folio.vault` and `Backups`.

| System | Data folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\app.folio.knowledge` |
| macOS | `~/Library/Application Support/app.folio.knowledge` |

Folio keeps up to seven encrypted daily copies and seven snapshots from before imports. To recover an earlier version, use **Import backup** and select a `.folio` file in **Backups**. Recovery copies may still contain deleted credentials or documents.

If the vault is missing when you set up a new library, Folio preserves existing encrypted recovery files under a `Previous-` folder in `Backups`. Import the desired copy with its original password.

**Forgot your master password?** If you have an earlier export and know its password, use a fresh Folio profile on a different computer or operating system account and import that backup. Leave the original profile intact. Only records present in that backup can be restored this way.

Library text and metadata have a separate 32 MiB limit. Each backup includes the attached files, so leave space for automatic copies. External web links open in your default browser. Folio has not undergone an independent security audit. Encryption at rest cannot protect credentials on a compromised computer.

[Back to the project](../README.md)
