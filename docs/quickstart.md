# Folio quick start

Download [Folio for Windows or macOS](https://github.com/gavinforsberg/Folio/releases/latest). The desktop app includes its runtime. You can use it without Node.js, a server or a network connection.

## Protect your library

Create and confirm a unique master password of 12 to 1,024 characters. A long passphrase is easier to remember. Keep a copy somewhere safe outside Folio. **There is no password reset or recovery key.**

**Upgrading from 1.0?** Close the old app before installing. When you create the master password, Folio converts the existing SQLite library and its automatic JSON recovery copies. It verifies the encrypted replacements before removing the old files. Previous manual JSON exports and copies on other devices remain readable without a password. Keep them private.

Choose **Lock** when you step away. Folio also locks after five minutes of inactivity in the app, when you lock the computer or when it sleeps. Enter your master password to return.

To change your master password, open **Settings** and enter your current and new passwords. This updates the local vault and automatic recovery copies. Earlier exports still require the password in use when you made them. Make a fresh export after the change.

## Explore the example library

Open **Home network overview**, then scroll down to **Related documents**. Open **Synology NAS** and follow the link to **Monthly backup routine**. Check off a step, close the document and reopen it. The step stays checked until you clear it or choose **Reset**.

New libraries include 12 examples. To clear them, choose **Settings → Remove examples** and review the confirmation. Saving edits, moving an example to another collection or changing its checklist turns it into your own document. Starring an example alone does not keep it. The five starter collections remain, and you can rename or remove them from their **…** menus.

## Build your own set of records

1. Use **+** beside **Collections** to create a collection such as **Home network**.
2. Open that collection and use the arrow beside **New document** to choose **Asset**. Add a title and field names such as **Model**, **Location** and **IP address**. Select **Save document**.
3. Return to the collection. Choose **New document** to write an article, such as **How to restore a file**. Use **Preview** to check its formatting.
4. Expand **Related documents**, search for your asset and select it. Save the article. Each document now links to the other.
5. Choose **Checklist** from the same menu to make a reusable list. Press Enter in a step to add another. Use the arrow controls to reorder your steps.

Use the star on a document to add it to Favorites. Library shows up to three favorites. **View all** opens the full list. Pick a landscape under **Card cover** in the editor to change a card's artwork.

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

Use **Filter** to narrow the current view by type and tag. Search covers titles, body text, collections, tags, fields and steps. It excludes trash. Restore deleted documents from **Trash → … → Restore**. Emptying the trash permanently removes all trashed documents from the current library, including any hidden by a filter.

## Back up or move a library

1. Choose **Settings → Export backup** to save an encrypted `.folio` file. It includes credentials, collections, documents and trash. Keep a copy on another device.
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

The library size limit is 32 MiB. External web links open in your default browser. Folio has not undergone an independent security audit. Encryption at rest cannot protect credentials on a compromised computer.

[Back to the project](../README.md)
