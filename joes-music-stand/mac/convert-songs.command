#!/bin/bash
# Joe's Music Stand: convert song files on the Mac to plain text.
#
#   Pages files (.pages)                    -> exported by Pages itself, via AppleScript
#   Word and RTF (.doc .docx .rtf .rtfd .odt) -> converted with macOS's built-in textutil
#
# Double-click this file to choose a folder, or run it in Terminal:
#   bash convert-songs.command [folder with songs] [output folder]
#
# You get one .txt file per song, plus "_ALL SONGS for the iPad.txt" that holds
# every song with a line of ===== between them. Paste that file's text into the
# app's Import screen, or, if the Music Stand server is running from this folder,
# tap "Load songs from my Mac" on the iPad.
#
# Works with the bash that ships with macOS (3.2). Subfolders are included.

set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC="${1:-}"
OUT="${2:-}"

if [ -z "$SRC" ]; then
  SRC=$(osascript -e 'POSIX path of (choose folder with prompt "Choose the folder that holds your song files (Pages, Word, RTF):")' 2>/dev/null) || {
    echo "No folder chosen. Nothing done."
    exit 1
  }
fi
SRC="${SRC%/}"
if [ ! -d "$SRC" ]; then
  echo "Not a folder: $SRC"
  exit 1
fi
if [ -z "$OUT" ]; then
  OUT="$HOME/Desktop/Joe's Music Stand - Text"
fi
OUT="${OUT%/}"
mkdir -p "$OUT" || { echo "Could not create $OUT"; exit 1; }
OUT="$(cd "$OUT" && pwd)"

COMBINED="$OUT/_ALL SONGS for the iPad.txt"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/jms.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
DONE_LIST="$WORK/done.txt"     # output files made in this run
FAILED_LIST="$WORK/failed.txt"
: > "$DONE_LIST"
: > "$FAILED_LIST"

# Export one Pages document as unformatted text.
convert_pages() {
  osascript - "$1" "$2" <<'APPLESCRIPT'
on run argv
	set inFile to POSIX file (item 1 of argv)
	set outFile to POSIX file (item 2 of argv)
	tell application "Pages"
		set theDoc to open inFile
		try
			export theDoc to outFile as unformatted text
		on error errMsg number errNum
			close theDoc saving no
			error errMsg number errNum
		end try
		close theDoc saving no
	end tell
end run
APPLESCRIPT
}

# Make line endings plain: Windows/old-Mac returns and Pages/Word "soft returns"
# (Unicode line separators) all become ordinary new lines. Removes a leading BOM.
tidy_text() {
  perl -CSD -i -pe 's/\r\n?/\n/g; s/[\x{2028}\x{2029}]/\n/g; s/^\x{FEFF}//' "$1"
}

# Pick an output name that this run has not used yet ("Song.txt", "Song (2).txt", ...).
unique_out() {
  local name="$1" candidate n=2
  candidate="$OUT/$name.txt"
  while grep -Fxq "$candidate" "$DONE_LIST"; do
    candidate="$OUT/$name ($n).txt"
    n=$((n + 1))
  done
  echo "$candidate"
}

echo "Converting songs in: $SRC"
echo "Saving text files to: $OUT"
echo

count=0
while IFS= read -r -d '' f; do
  # Skip anything already inside the output folder, Word lock files and hidden files.
  case "$f" in
    "$OUT"/*) continue ;;
  esac
  base="$(basename "$f")"
  case "$base" in
    '~$'*|.*) continue ;;
  esac

  name="${base%.*}"
  ext="$(echo "${base##*.}" | tr '[:upper:]' '[:lower:]')"
  out="$(unique_out "$name")"

  printf '%s ... ' "$base"
  ok=0
  if [ "$ext" = "pages" ]; then
    if convert_pages "$f" "$out" >/dev/null 2>"$WORK/err.txt" && [ -s "$out" ]; then ok=1; fi
  else
    if textutil -convert txt -encoding UTF-8 -output "$out" "$f" >/dev/null 2>"$WORK/err.txt" && [ -f "$out" ]; then ok=1; fi
  fi

  if [ "$ok" = 1 ]; then
    tidy_text "$out"
    echo "$out" >> "$DONE_LIST"
    count=$((count + 1))
    echo "ok"
  else
    echo "FAILED"
    sed 's/^/      /' "$WORK/err.txt"
    echo "$f" >> "$FAILED_LIST"
  fi
done < <(find "$SRC" \( -iname '*.pages' -o -iname '*.docx' -o -iname '*.doc' -o -iname '*.rtf' -o -iname '*.rtfd' -o -iname '*.odt' \) -prune -print0)

# Build the combined file: title (from the file name), a blank line, the lyrics,
# then a line of ===== before the next song.
: > "$COMBINED"
first=1
while IFS= read -r txt; do
  [ -n "$txt" ] || continue
  title="$(basename "$txt" .txt)"
  if [ "$first" = 1 ]; then first=0; else printf '\n=====\n\n' >> "$COMBINED"; fi
  printf '%s\n\n' "$title" >> "$COMBINED"
  cat "$txt" >> "$COMBINED"
  printf '\n' >> "$COMBINED"
done < <(sort -f "$DONE_LIST")

# If this script sits next to the web app, also put the songs where the iPad's
# "Load songs from my Mac" button looks for them.
APP_DIR="$SCRIPT_DIR/../app"
if [ -d "$APP_DIR" ] && [ "$count" -gt 0 ]; then
  mkdir -p "$APP_DIR/import" && cp "$COMBINED" "$APP_DIR/import/songs.txt" && \
    echo && echo "Also copied for the iPad's \"Load songs from my Mac\" button."
fi

failed=$(grep -c . "$FAILED_LIST" || true)
echo
echo "Done: $count converted, $failed failed."
echo "All songs in one file: $COMBINED"
if [ "$failed" -gt 0 ]; then
  echo
  echo "These could not be converted:"
  sed 's/^/  /' "$FAILED_LIST"
  echo "For Pages files: allow Terminal to control Pages in System Settings >"
  echo "Privacy & Security > Automation, then run this again."
fi

if [ "$count" -gt 0 ] && command -v open >/dev/null 2>&1; then
  open "$OUT"
fi
