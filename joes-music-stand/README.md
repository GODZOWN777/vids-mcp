# Joe's Music Stand

A song-lyrics app for an iPad 2 (iOS 9.3.6). It keeps a library of songs, set lists,
and a large-text performance view. It runs as a full-screen app from the iPad's home
screen and works without Wi-Fi once installed.

```
joes-music-stand/
  app/                              the web app (index.html, style.css, app.js, icons)
  serve.py                          serves the app from the Mac to the iPad
  Start Music Stand Server.command  double-click version of serve.py
  mac/convert-songs.command         turns Pages, Word and RTF files into plain text
```

## 1. Put the app on the iPad

1. Copy the `joes-music-stand` folder to the Mac.
2. Double-click **Start Music Stand Server.command**. (If macOS blocks it, right-click it
   and choose Open. If it asks to install Python's command line tools, say yes.) It shows
   an address like `http://Joes-iMac.local:8000/`.
3. On the iPad, with the iPad and Mac on the same Wi-Fi, open **Safari** at that address.
4. Tap the **Share** button, then **Add to Home Screen**, then **Add**. The music-stand icon
   appears on the home screen. iOS shortens long names under icons, so the label may
   show as "Joe's Music…".
5. Open it from the home screen. It runs full screen with no Safari bars. After the
   first launch it works without the Mac or Wi-Fi.

Always open it from the same address. The iPad stores songs under the address the app
came from, so a different address shows an empty library. The `.local` name keeps
working when the Mac's IP address changes.

Any ordinary web host works too: upload the contents of `app/`.

## 2. Using it

- **Songs**: search covers titles and lyrics. Tap a song to perform it, or tap **Edit** to change it.
  **+ New Song** opens the editor (a title box and a lyrics box).
- **Set Lists**: name a set, tap songs on the right to add them, use ▲ ▼ to reorder and ✕ to remove,
  then tap **Save**. **Duplicate** copies a set, for example as the starting point for next week's gig.
- **Performance view**: large text. **A− / A+** change the text size and **Light / Dark** switches the
  colours. **Previous / Next** move through the set. **Auto-scroll** starts a slow scroll, and
  **− / +** change its speed (1 to 10). Touching the lyrics pauses the scroll while your finger is down.
  **Edit** opens the current song and returns you to the same place.
- **Bluetooth page-turner pedals and keyboards**: ← → change song, ↑ ↓ and Page Up/Down scroll
  a page (at the end of a song they move to the next song), and Space starts and stops auto-scroll.
- If iOS closes the app, it reopens on the same song or the same half-finished edit.
- Set **Settings > General > Auto-Lock** to **Never** before a gig. A web app can't keep the
  screen awake by itself.

## 3. Backups (important)

Songs are stored only inside the app on this iPad. Deleting the home-screen icon or clearing
Safari's website data erases them. An orange dot on **Backup** means you have changes that aren't backed up.

- **Backup > Email it** opens Mail with the full backup (songs and set lists) in the message. Send it to yourself.
- If the email is empty (very large libraries), tap **Select all**, then **Copy**, and paste it into an email or a note.
- **Songs as plain text** gives readable lyrics with `=====` between songs.
- To restore, go to **Import**, paste the full backup (it starts with `{`) and tap **Restore backup**.
  **Add to library** merges a backup into what's already there instead of replacing it.

## 4. Bringing songs over from Pages, Word and RTF

On the Mac, double-click **mac/convert-songs.command** and choose the folder with your
song files. Subfolders are included. It makes:

- one `.txt` file per song in **Desktop/Joe's Music Stand - Text**. Pages files are exported
  by Pages through AppleScript. `.doc`, `.docx`, `.rtf`, `.rtfd` and `.odt` files go
  through macOS's `textutil`.
- `_ALL SONGS for the iPad.txt`, which holds every song with `=====` between them. The
  file name becomes the song title.

The first time, macOS asks whether Terminal may control Pages. Click **OK**. If you
clicked "Don't Allow", turn it on in **System Settings > Privacy & Security >
Automation**.

To get the songs onto the iPad, use either method:

- **With the server running**: the script also copies the songs to `app/import/songs.txt`.
  On the iPad, go to **Import > Load songs from my Mac**, then **Add to library**.
- **Without the server**: open `_ALL SONGS for the iPad.txt`, copy everything, and paste it into
  a note or an email to yourself. On the iPad, copy it from there into **Import**, then
  tap **Add to library**.

When you import the same songs again, any that haven't changed are skipped.

In Terminal you can also give the folders directly:
`bash mac/convert-songs.command ~/Documents/Songs ~/Desktop/SongText`

## Updating the app

If you change any file in `app/`, also change the version line in `app/manifest.appcache`.
Otherwise the iPad keeps using its saved copy. The next time the app opens with the Mac
server running, it downloads the update and shows a bar you can tap to reload.
