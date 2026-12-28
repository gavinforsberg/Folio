# Folio quick start

Download [Folio for Windows or macOS](https://github.com/gavinforsberg/Folio/releases/latest). The desktop app includes its runtime. You can use it without Node.js, a server or a network connection.

## Explore the example library

Open **Home network overview**, then scroll down to **Related documents**. Open **Synology NAS** and follow the link to **Monthly backup routine**. Check off a step, close the document and reopen it. The step stays checked until you clear it or choose **Reset**.

The 12 documents on first launch are examples. To clear them, choose **Settings → Remove examples** and review the confirmation. Saving edits, moving an example to another collection or changing its checklist turns it into your own document. Starring an example alone does not keep it. The five starter collections remain, and you can rename or remove them from their **…** menus.

## Build your own set of records

1. Use **+** beside **Collections** to create a collection such as **Home network**.
2. Open that collection and use the arrow beside **New document** to choose **Asset**. Add a title and field names such as **Model**, **Location** and **IP address**. Select **Save document**.
3. Return to the collection. Choose **New document** to write an article, such as **How to restore a file**. Use **Preview** to check its formatting.
4. Expand **Related documents**, search for your asset and select it. Save the article. Each document now links to the other.
5. Choose **Checklist** from the same menu to make a reusable list. Press Enter in a step to add another. Use the arrow controls to reorder your steps.

Use the star on a document to add it to Favorites. Library shows up to three favorites. **View all** opens the full list. Pick a landscape under **Card cover** in the editor to change a card's artwork.

## Shortcuts

| Command | Windows | Mac |
| --- | --- | --- |
| Search from the library or a document | Ctrl K or / | ⌘ K or / |
| Create an article | Ctrl N | ⌘ N |
| Save the editor | Ctrl S | ⌘ S |
| Bold or italic in the body | Ctrl B or Ctrl I | ⌘ B or ⌘ I |
| Back or cancel | Esc | Esc |

Use **Filter** to narrow the current view by type and tag. Search covers titles, body text, collections, tags, fields and steps. It excludes trash. Restore deleted documents from **Trash → … → Restore**. Emptying the trash permanently removes all trashed documents from the current library, including any hidden by a filter.

## Back up or move a library

Choose **Settings → Export backup** to save a JSON file containing all collections and documents, including trash. Copy that file to your other machine. On the destination, export any library you want to keep first. Choose **Settings → Import backup**, select the file and confirm replacement. Import replaces the entire library. View preferences and recent history stay on the original machine.

**Settings → Show data folder** opens the folder containing `folio.sqlite3` and `Backups`.

| System | Data folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\app.folio.knowledge` |
| macOS | `~/Library/Application Support/app.folio.knowledge` |

Folio keeps up to seven daily copies and seven snapshots from before imports. A changed save starts a daily copy, which refreshes on normal close. To recover, use **Import backup** and select a JSON file in **Backups**. Make a separate export to another device to guard against disk failure.

The library and exports are unencrypted. A backup can contain deleted material. Keep passwords and recovery codes in a dedicated password manager. The JSON library size limit is 32 MiB. External web links open in your default browser when selected.

[Back to the project](../README.md)

