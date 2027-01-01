# Remote Markdown App

A lightweight phone app, mainly for reading Obsidian notes and also for making small changes to them, without keeping copies of them on the phone.

## Language

**Notes repo**:
The GitHub repository holding the **Notes** and **Attachments** the app shows, as ordinary folders. The app gives Obsidian's vaults no special meaning.
_Avoid_: Vault, library

**Note**:
A single Markdown file written in Obsidian's flavour of Markdown.
_Avoid_: Document, page, capture

**Attachment**:
A non-Markdown file that a **Note** displays or links to, such as an image or PDF.
_Avoid_: Asset, media

**Basic edit**:
A change to one **Note**'s text, a ticked or unticked checkbox, or the creation of a new **Note**. Renaming, moving and deleting are not basic edits.

**Draft**:
The text of a **Basic edit** that has not been saved to the **Notes repo** yet. It is the only note text kept on the phone.
_Avoid_: Offline note, local copy

**Conflict**:
A **Draft** and a newer version of the same **Note** that both changed the same part, so a person has to choose.
