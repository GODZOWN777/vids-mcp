/*
 * Joe's Music Stand
 * Song lyrics, set lists and a performance view for an iPad 2 (iOS 9 Safari).
 * Plain ES5, no libraries. Everything is stored in localStorage on the iPad.
 */
(function () {
  'use strict';

  var APP_NAME = "Joe's Music Stand";
  var DATA_KEY = 'joesMusicStand.data.v1';
  var SESSION_KEY = 'joesMusicStand.session.v1';
  var SEPARATOR = '=====';
  var SEPARATOR_RE = /^[ \t]*={5,}[ \t]*$/m;
  var SPEEDS = [4, 6, 8, 10, 13, 16, 20, 25, 32, 40]; // auto-scroll speeds, pixels per second
  var FONT_MIN = 18, FONT_MAX = 80, FONT_STEP = 4;
  var VIEWS = ['library', 'editor', 'setlist', 'perform', 'backup', 'import'];

  var db = null;
  var state = {
    view: 'library',
    tab: 'songs',          // 'songs' | 'sets'
    search: '',
    perform: null,         // { ids: [], index: 0, label: '', from: 'library'|'sets'|'setlist' }
    performScroll: 0,
    editor: null,          // { songId, title, lyrics, returnTo, dirty }
    set: null,             // { id, name, songIds: [], dirty, search }
    backupFormat: 'json'
  };
  var idCounter = 0;
  var saveFailed = false;

  /* ================= helpers ================= */

  function $(id) { return document.getElementById(id); }
  function now() { return new Date().getTime(); }
  function newId(prefix) {
    idCounter += 1;
    return prefix + now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function lower(s) { return String(s).toLowerCase(); }
  function isArray(a) { return Object.prototype.toString.call(a) === '[object Array]'; }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function setHidden(el, hidden) { if (hidden) { el.classList.add('hidden'); } else { el.classList.remove('hidden'); } }
  function setClass(el, cls, on) { if (on) { el.classList.add(cls); } else { el.classList.remove(cls); } }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  /* Turn any line endings (including the "line separator" characters that Pages
     and Word produce for soft returns) into plain \n. */
  function normalizeText(t) {
    return String(t == null ? '' : t)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u2028\u2029]/g, '\n');
  }
  function trimBlankLines(t) { return t.replace(/^(\s*\n)+/, '').replace(/\s+$/, ''); }
  function firstLine(text) {
    var lines = String(text).split('\n');
    for (var i = 0; i < lines.length; i++) { if (trim(lines[i])) { return trim(lines[i]); } }
    return '';
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(ms) {
    if (!ms) { return 'never'; }
    var d = new Date(ms);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function dateStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }

  var raf = window.requestAnimationFrame || window.webkitRequestAnimationFrame ||
    function (cb) { return setTimeout(cb, 16); };

  var toastTimer = null;
  function toast(msg) {
    $('toast-msg').textContent = msg;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').classList.remove('show'); }, 1900);
  }
  function warn(msg) { var w = $('warn'); w.textContent = msg; setHidden(w, false); }

  /* ================= storage ================= */

  function emptyDb() {
    return {
      version: 1, songs: [], setlists: [],
      prefs: { fontSize: 34, dark: true, speed: 4, lastBackup: 0, lastChange: 0 }
    };
  }

  /* Check and tidy data from storage or from a backup. */
  function cleanDb(d) {
    var out = emptyDb(), seen = {}, i, s;
    if (!d || typeof d !== 'object') { return out; }
    if (isArray(d.songs)) {
      for (i = 0; i < d.songs.length; i++) {
        s = d.songs[i];
        if (!s || typeof s !== 'object') { continue; }
        var id = (typeof s.id === 'string' && s.id && !seen[s.id]) ? s.id : newId('s');
        seen[id] = true;
        out.songs.push({
          id: id,
          title: trim(s.title) || 'Untitled',
          lyrics: normalizeText(s.lyrics),
          created: +s.created || now(),
          updated: +s.updated || now()
        });
      }
    }
    if (isArray(d.setlists)) {
      for (i = 0; i < d.setlists.length; i++) {
        s = d.setlists[i];
        if (!s || typeof s !== 'object') { continue; }
        var ids = [];
        if (isArray(s.songIds)) {
          for (var j = 0; j < s.songIds.length; j++) { if (typeof s.songIds[j] === 'string') { ids.push(s.songIds[j]); } }
        }
        out.setlists.push({
          id: (typeof s.id === 'string' && s.id) ? s.id : newId('l'),
          name: trim(s.name) || 'Untitled set list',
          songIds: ids,
          created: +s.created || now(),
          updated: +s.updated || now()
        });
      }
    }
    var p = d.prefs;
    if (p && typeof p === 'object') {
      if (+p.fontSize) { out.prefs.fontSize = clamp(+p.fontSize, FONT_MIN, FONT_MAX); }
      if (typeof p.dark === 'boolean') { out.prefs.dark = p.dark; }
      if (typeof p.speed === 'number') { out.prefs.speed = clamp(Math.round(p.speed), 0, SPEEDS.length - 1); }
      out.prefs.lastBackup = +p.lastBackup || 0;
      out.prefs.lastChange = +p.lastChange || 0;
    }
    return out;
  }

  function loadDb() {
    var raw = null, parsed = null, works = true;
    try { raw = window.localStorage.getItem(DATA_KEY); } catch (e) { works = false; }
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (e2) {
        parsed = null;
        // Keep the damaged copy rather than overwriting it.
        try { window.localStorage.setItem(DATA_KEY + '.damaged.' + now(), raw); } catch (e3) { /* ignore */ }
      }
    }
    db = cleanDb(parsed);
    try {
      window.localStorage.setItem('joesMusicStand.test', '1');
      window.localStorage.removeItem('joesMusicStand.test');
    } catch (e4) { works = false; }
    if (!works) {
      saveFailed = true;
      warn('This iPad is not letting the app save anything (is Private Browsing on?). New songs will be lost when the app closes.');
    }
  }

  function saveDb(changed) {
    if (changed) { db.prefs.lastChange = now(); }
    try {
      window.localStorage.setItem(DATA_KEY, JSON.stringify(db));
      if (saveFailed) { saveFailed = false; setHidden($('warn'), true); }
      updateBackupBadge();
      return true;
    } catch (e) {
      saveFailed = true;
      warn('Could not save! The storage for this app may be full. Tap here and make a backup now.');
      return false;
    }
  }

  /* The session remembers where you were. iOS restarts home-screen web apps
     whenever you switch away from them, so this puts you back on the same song
     (or the same half-typed edit) when you come back. */
  function saveSession() {
    if (state.view === 'perform') { state.performScroll = $('pf-body').scrollTop; }
    var s = {
      view: state.view, tab: state.tab, search: state.search,
      perform: state.perform, performScroll: state.performScroll,
      editor: state.editor, set: state.set, backupFormat: state.backupFormat
    };
    try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
  }
  var sessionTimer = null;
  function sessionSoon() { clearTimeout(sessionTimer); sessionTimer = setTimeout(saveSession, 400); }

  function loadSession() {
    var s = null;
    try { s = JSON.parse(window.localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') { return; }
    if (VIEWS.indexOf(s.view) >= 0) { state.view = s.view; }
    if (s.tab === 'songs' || s.tab === 'sets') { state.tab = s.tab; }
    if (typeof s.search === 'string') { state.search = s.search; }
    if (s.perform && isArray(s.perform.ids)) { state.perform = s.perform; }
    state.performScroll = +s.performScroll || 0;
    if (s.editor && typeof s.editor === 'object') { state.editor = s.editor; }
    if (s.set && isArray(s.set.songIds)) { state.set = s.set; }
    if (s.backupFormat === 'text') { state.backupFormat = 'text'; }
  }

  /* ================= lookups ================= */

  function findSong(id) {
    for (var i = 0; i < db.songs.length; i++) { if (db.songs[i].id === id) { return db.songs[i]; } }
    return null;
  }
  function findSet(id) {
    for (var i = 0; i < db.setlists.length; i++) { if (db.setlists[i].id === id) { return db.setlists[i]; } }
    return null;
  }
  function byTitle(a, b) {
    var x = lower(a.title), y = lower(b.title);
    return x < y ? -1 : (x > y ? 1 : 0);
  }
  function byName(a, b) {
    var x = lower(a.name), y = lower(b.name);
    return x < y ? -1 : (x > y ? 1 : 0);
  }
  function sortedSongs() { return db.songs.slice().sort(byTitle); }

  /* Search: every word must appear in the title or lyrics. Title matches come first. */
  function searchSongs(query) {
    var all = sortedSongs(), i, j;
    var words = lower(trim(query)).split(/\s+/);
    if (!words[0]) {
      return all.map(function (s) { return { song: s }; });
    }
    var titleHits = [], textHits = [];
    for (i = 0; i < all.length; i++) {
      var s = all[i], t = lower(s.title), body = lower(s.lyrics), inTitle = true, inAll = true;
      for (j = 0; j < words.length; j++) {
        if (t.indexOf(words[j]) < 0) {
          inTitle = false;
          if (body.indexOf(words[j]) < 0) { inAll = false; break; }
        }
      }
      if (inTitle) { titleHits.push({ song: s }); } else if (inAll) { textHits.push({ song: s, snippet: snippetFor(s.lyrics, words) }); }
    }
    return titleHits.concat(textHits);
  }
  function snippetFor(lyrics, words) {
    var lines = lyrics.split('\n');
    for (var w = 0; w < words.length; w++) {
      for (var i = 0; i < lines.length; i++) {
        var at = lower(lines[i]).indexOf(words[w]);
        if (at >= 0) {
          var line = lines[i];
          return esc(line.slice(0, at)) + '<b>' + esc(line.substr(at, words[w].length)) + '</b>' + esc(line.slice(at + words[w].length));
        }
      }
    }
    return '';
  }

  /* ================= navigation ================= */

  function go(view) {
    if (state.view === 'perform' && view !== 'perform') {
      stopScroll();
      state.performScroll = $('pf-body').scrollTop;
    }
    state.view = view;
    for (var i = 0; i < VIEWS.length; i++) { setHidden($('v-' + VIEWS[i]), VIEWS[i] !== view); }
    if (document.activeElement && document.activeElement.blur && view !== 'editor' && view !== 'setlist') {
      document.activeElement.blur();
    }
    if (view === 'library') { renderLibrary(); }
    else if (view === 'editor') { renderEditor(); }
    else if (view === 'setlist') { renderSet(); }
    else if (view === 'perform') { renderPerform(); }
    else if (view === 'backup') { renderBackup(); }
    else if (view === 'import') { renderImport(); }
    saveSession();
  }

  /* ================= library ================= */

  function renderLibrary() {
    setClass($('tab-songs'), 'on', state.tab === 'songs');
    setClass($('tab-sets'), 'on', state.tab === 'sets');
    setHidden($('pane-songs'), state.tab !== 'songs');
    setHidden($('pane-sets'), state.tab !== 'sets');
    if ($('search').value !== state.search) { $('search').value = state.search; }
    setHidden($('search-clear'), !state.search);
    if (state.tab === 'songs') { renderSongList(); } else { renderSetLists(); }
    updateBackupBadge();
  }

  function renderSongList() {
    var results = searchSongs(state.search), html = [], i;
    if (!db.songs.length) {
      html.push('<div class="empty"><p>No songs yet.</p><p>Tap <b>+ New Song</b> to type one in,<br>or <b>Import</b> to bring songs over from your Mac.</p></div>');
    } else if (!results.length) {
      html.push('<div class="empty">No songs match &ldquo;' + esc(state.search) + '&rdquo;.</div>');
    } else {
      html.push('<div class="list-head">' + (state.search ? results.length + ' of ' + plural(db.songs.length, 'song') + ' match' : plural(db.songs.length, 'song')) + '</div>');
      for (i = 0; i < results.length; i++) {
        var s = results[i].song, sub = results[i].snippet || esc(firstLine(s.lyrics)) || '<i>No lyrics yet</i>';
        html.push(
          '<div class="row" data-action="play-song" data-id="' + esc(s.id) + '">' +
            '<div class="row-main"><div class="row-title">' + esc(s.title) + '</div><div class="row-sub">' + sub + '</div></div>' +
            '<button class="btn small" data-action="edit-song" data-id="' + esc(s.id) + '">Edit</button>' +
          '</div>');
      }
    }
    $('song-list').innerHTML = html.join('');
  }

  function renderSetLists() {
    var sets = db.setlists.slice().sort(byName), html = [], i, j;
    if (!sets.length) {
      html.push('<div class="empty"><p>No set lists yet.</p><p>Tap <b>+ New Set List</b> to make one.</p></div>');
    }
    for (i = 0; i < sets.length; i++) {
      var l = sets[i], titles = [];
      for (j = 0; j < l.songIds.length && titles.length < 6; j++) {
        var s = findSong(l.songIds[j]);
        if (s) { titles.push(s.title); }
      }
      var count = countExisting(l.songIds);
      html.push(
        '<div class="row" data-action="open-set" data-id="' + esc(l.id) + '">' +
          '<div class="row-main"><div class="row-title">' + esc(l.name) + '</div>' +
          '<div class="row-sub">' + plural(count, 'song') + (titles.length ? ': ' + esc(titles.join(', ')) + (count > titles.length ? ', ...' : '') : '') + '</div></div>' +
          '<button class="btn small" data-action="perform-set" data-id="' + esc(l.id) + '"' + (count ? '' : ' disabled') + '>Perform</button>' +
        '</div>');
    }
    $('set-list').innerHTML = html.join('');
  }
  function countExisting(ids) {
    var n = 0;
    for (var i = 0; i < ids.length; i++) { if (findSong(ids[i])) { n++; } }
    return n;
  }
  function existingIds(ids) {
    var out = [];
    for (var i = 0; i < ids.length; i++) { if (findSong(ids[i])) { out.push(ids[i]); } }
    return out;
  }

  function updateBackupBadge() {
    var needs = db.songs.length > 0 && db.prefs.lastChange > db.prefs.lastBackup;
    setClass($('backup-btn'), 'needs', needs);
  }

  /* ================= song editor ================= */

  function openEditor(songId, returnTo) {
    var s = songId ? findSong(songId) : null;
    state.editor = {
      songId: s ? s.id : null, title: s ? s.title : '', lyrics: s ? s.lyrics : '',
      returnTo: returnTo || 'library', dirty: false
    };
    go('editor');
    if (!s) { $('ed-title').focus(); }
  }

  function renderEditor() {
    var e = state.editor;
    $('ed-title').value = e.title;
    $('ed-lyrics').value = e.lyrics;
    $('editor-heading').textContent = e.songId ? 'Edit Song' : 'New Song';
    setHidden($('ed-delete'), !e.songId);
    $('ed-lyrics').scrollTop = 0;
  }

  function saveEditor() {
    var e = state.editor;
    var title = trim($('ed-title').value);
    var lyrics = normalizeText($('ed-lyrics').value).replace(/\s+$/, '');
    if (!title && !trim(lyrics)) {
      if (!e.songId) { closeEditor(); return; }
      window.alert('Please give the song a title.');
      return;
    }
    if (!title) { title = firstLine(lyrics); }
    var s = e.songId ? findSong(e.songId) : null;
    var isNew = !s;
    if (!s) {
      s = { id: newId('s'), title: '', lyrics: '', created: now(), updated: now() };
      db.songs.push(s);
    }
    s.title = title;
    s.lyrics = lyrics;
    s.updated = now();
    if (!saveDb(true)) { return; } // keep the editor open so nothing is lost
    toast('Saved \u201C' + title + '\u201D');
    if (isNew) { state.search = ''; }
    closeEditor();
  }

  function closeEditor() {
    var r = state.editor ? state.editor.returnTo : 'library';
    state.editor = null;
    if (document.activeElement && document.activeElement.blur) { document.activeElement.blur(); }
    if (r === 'perform' && state.perform) { go('perform'); } else { state.tab = 'songs'; go('library'); }
  }

  function cancelEditor() {
    if (state.editor && state.editor.dirty && !window.confirm('Throw away your changes to this song?')) { return; }
    closeEditor();
  }

  function deleteSong() {
    var e = state.editor, s = e && e.songId ? findSong(e.songId) : null, i;
    if (!s) { closeEditor(); return; }
    var inSets = 0;
    for (i = 0; i < db.setlists.length; i++) { if (db.setlists[i].songIds.indexOf(s.id) >= 0) { inSets++; } }
    var msg = 'Delete \u201C' + s.title + '\u201D?' +
      (inSets ? '\n\nIt will also be taken out of ' + plural(inSets, 'set list') + '.' : '') +
      '\n\nThis cannot be undone.';
    if (!window.confirm(msg)) { return; }
    db.songs.splice(db.songs.indexOf(s), 1);
    for (i = 0; i < db.setlists.length; i++) { db.setlists[i].songIds = without(db.setlists[i].songIds, s.id); }
    if (state.set) { state.set.songIds = without(state.set.songIds, s.id); }
    saveDb(true);
    toast('Deleted \u201C' + s.title + '\u201D');
    closeEditor();
  }
  function without(list, id) {
    var out = [];
    for (var i = 0; i < list.length; i++) { if (list[i] !== id) { out.push(list[i]); } }
    return out;
  }

  /* ================= set list editor ================= */

  function openSet(id) {
    var l = id ? findSet(id) : null;
    state.set = { id: l ? l.id : null, name: l ? l.name : '', songIds: l ? l.songIds.slice() : [], dirty: false, search: '' };
    go('setlist');
    $('set-songs').scrollTop = 0;
    $('set-picker').scrollTop = 0;
    if (!l) { $('set-name').focus(); }
  }

  function renderSet() {
    var w = state.set;
    if ($('set-name').value !== w.name) { $('set-name').value = w.name; }
    if ($('set-search').value !== w.search) { $('set-search').value = w.search; }
    renderSetSongs();
    renderSetPicker();
    updateSetSave();
  }

  function renderSetSongs() {
    var w = state.set, html = [], n = w.songIds.length;
    for (var i = 0; i < n; i++) {
      var s = findSong(w.songIds[i]);
      html.push(
        '<div class="row setrow">' +
          '<div class="num">' + (i + 1) + '</div>' +
          '<div class="row-main" data-action="set-play-at" data-index="' + i + '"><div class="row-title">' +
            (s ? esc(s.title) : '<i>(deleted song)</i>') + '</div></div>' +
          '<button class="btn icon" data-action="set-up" data-index="' + i + '"' + (i === 0 ? ' disabled' : '') + '>&#9650;</button>' +
          '<button class="btn icon" data-action="set-down" data-index="' + i + '"' + (i === n - 1 ? ' disabled' : '') + '>&#9660;</button>' +
          '<button class="btn icon danger" data-action="set-remove" data-index="' + i + '">&#10005;</button>' +
        '</div>');
    }
    if (!n) { html.push('<div class="empty">Tap songs on the right to add them to this set.</div>'); }
    $('set-songs').innerHTML = html.join('');
    $('set-count').textContent = n ? plural(n, 'song') + ' in this set' : 'No songs in this set yet';
  }

  function renderSetPicker() {
    var w = state.set, results = searchSongs(w.search), inSet = {}, html = [], i;
    for (i = 0; i < w.songIds.length; i++) { inSet[w.songIds[i]] = true; }
    if (!db.songs.length) { html.push('<div class="empty">Your library is empty. Add songs first.</div>'); }
    else if (!results.length) { html.push('<div class="empty">No songs match.</div>'); }
    for (i = 0; i < results.length; i++) {
      var s = results[i].song, has = inSet[s.id];
      html.push(
        '<div class="row pickrow' + (has ? ' inset' : '') + '" data-action="set-add" data-id="' + esc(s.id) + '">' +
          '<div class="row-main"><div class="row-title">' + esc(s.title) + '</div>' +
          (has ? '<div class="row-sub">&#10003; In this set</div>' : '') + '</div>' +
          '<span class="addtag">+ Add</span>' +
        '</div>');
    }
    var list = $('set-picker'), top = list.scrollTop;
    list.innerHTML = html.join('');
    list.scrollTop = top;
  }

  function updateSetSave() {
    var b = $('set-save'), dirty = state.set && (state.set.dirty || !state.set.id);
    b.textContent = dirty ? 'Save' : 'Saved';
    b.disabled = !dirty;
  }

  function setChanged() {
    state.set.dirty = true;
    updateSetSave();
    sessionSoon();
  }

  function moveInSet(i, delta) {
    var ids = state.set.songIds, j = i + delta;
    if (j < 0 || j >= ids.length) { return; }
    var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    setChanged();
    var list = $('set-songs'), top = list.scrollTop;
    renderSetSongs();
    list.scrollTop = top;
  }

  function addToSet(id) {
    var s = findSong(id);
    if (!s) { return; }
    if (state.set.songIds.indexOf(id) >= 0 && !window.confirm('\u201C' + s.title + '\u201D is already in this set. Add it again?')) { return; }
    state.set.songIds.push(id);
    setChanged();
    renderSetSongs();
    renderSetPicker();
    var list = $('set-songs');
    list.scrollTop = list.scrollHeight;
    toast('Added \u201C' + s.title + '\u201D');
  }

  function removeFromSet(i) {
    state.set.songIds.splice(i, 1);
    setChanged();
    var list = $('set-songs'), top = list.scrollTop;
    renderSetSongs();
    renderSetPicker();
    list.scrollTop = top;
  }

  function saveSet(quiet) {
    var w = state.set;
    var name = trim(w.name) || 'Untitled set list';
    w.name = name;
    $('set-name').value = name;
    var l = w.id ? findSet(w.id) : null;
    if (!l) {
      l = { id: newId('l'), name: name, songIds: [], created: now(), updated: now() };
      db.setlists.push(l);
      w.id = l.id;
    }
    l.name = name;
    l.songIds = w.songIds.slice();
    l.updated = now();
    if (saveDb(true)) {
      w.dirty = false;
      updateSetSave();
      if (!quiet) { toast('Set list saved'); }
    }
    saveSession();
  }

  function leaveSet() {
    if (state.set && state.set.dirty && !window.confirm('Leave without saving your changes to this set list?')) { return; }
    state.set = null;
    state.tab = 'sets';
    go('library');
  }

  function deleteSet() {
    var w = state.set, l = w.id ? findSet(w.id) : null;
    if (l) {
      if (!window.confirm('Delete the set list \u201C' + l.name + '\u201D?\n\nYour songs will not be deleted.')) { return; }
      db.setlists.splice(db.setlists.indexOf(l), 1);
      saveDb(true);
      toast('Set list deleted');
    }
    state.set = null;
    state.tab = 'sets';
    go('library');
  }

  function duplicateSet() {
    if (state.set.dirty || !state.set.id) { saveSet(true); }
    var src = findSet(state.set.id);
    if (!src) { return; }
    var copy = { id: newId('l'), name: src.name + ' (copy)', songIds: src.songIds.slice(), created: now(), updated: now() };
    db.setlists.push(copy);
    saveDb(true);
    openSet(copy.id);
    toast('Copy made. You are now editing the copy.');
  }

  /* ================= performance view ================= */

  function startPerform(ids, index, label, from) {
    if (!ids.length) { toast('There are no songs to show.'); return; }
    state.perform = { ids: ids.slice(), index: clamp(index, 0, ids.length - 1), label: label || '', from: from };
    state.performScroll = 0;
    go('perform');
  }

  function renderPerform() {
    var p = state.perform, ids = [], idx = p.index, i;
    // Drop songs that have been deleted since the list was made.
    for (i = 0; i < p.ids.length; i++) {
      if (findSong(p.ids[i])) { ids.push(p.ids[i]); } else if (i < p.index) { idx--; }
    }
    if (!ids.length) { state.perform = null; leavePerformTo(p.from); return; }
    p.ids = ids;
    p.index = clamp(idx, 0, ids.length - 1);

    var song = findSong(ids[p.index]);
    var prev = p.index > 0 ? findSong(ids[p.index - 1]) : null;
    var next = p.index < ids.length - 1 ? findSong(ids[p.index + 1]) : null;

    $('pf-pos').textContent = (p.index + 1) + ' of ' + ids.length + (p.label ? '  \u00B7  ' + p.label : '');
    $('pf-title').textContent = song.title;
    $('pf-lyrics').textContent = song.lyrics || '(No lyrics yet. Tap Edit to add them.)';
    $('pf-prev').innerHTML = '<span class="cap">&lsaquo; Previous</span><span class="t">' + (prev ? esc(prev.title) : '&nbsp;') + '</span>';
    $('pf-next').innerHTML = '<span class="cap">Next &rsaquo;</span><span class="t">' + (next ? esc(next.title) : '&nbsp;') + '</span>';
    $('pf-prev').disabled = !prev;
    $('pf-next').disabled = !next;
    $('pf-end').innerHTML = next ? 'Next: ' + esc(next.title) : (p.from === 'library' ? 'End of list' : 'End of set');

    applyPerformPrefs();
    $('pf-body').scrollTop = state.performScroll || 0;
    updateScrollUi();
  }

  function applyPerformPrefs() {
    var body = $('pf-body');
    body.style.fontSize = db.prefs.fontSize + 'px';
    // Leave room under the last line so it can be scrolled up to eye level.
    $('pf-end').style.paddingBottom = Math.round(body.clientHeight * 0.45) + 'px';
    setClass($('v-perform'), 'dark', db.prefs.dark);
    $('pf-dark').textContent = db.prefs.dark ? 'Light' : 'Dark';
  }

  function navPerform(delta) {
    var p = state.perform;
    if (!p) { return; }
    var j = p.index + delta;
    if (j < 0 || j >= p.ids.length) { return; }
    var wasScrolling = scroller.on;
    stopScroll();
    p.index = j;
    state.performScroll = 0;
    renderPerform();
    if (wasScrolling) { toast('Auto-scroll paused. Tap Auto-scroll to start.'); }
    saveSession();
  }

  function leavePerformTo(from) {
    stopScroll();
    if (from === 'setlist' && state.set) { go('setlist'); return; }
    state.tab = (from === 'sets' || from === 'setlist') ? 'sets' : 'songs';
    go('library');
  }

  function changeFont(delta) {
    var body = $('pf-body');
    var ratio = body.scrollHeight ? body.scrollTop / body.scrollHeight : 0;
    db.prefs.fontSize = clamp(db.prefs.fontSize + delta, FONT_MIN, FONT_MAX);
    saveDb(false);
    applyPerformPrefs();
    body.scrollTop = Math.round(ratio * body.scrollHeight);
    toast('Text size ' + db.prefs.fontSize);
  }

  function pageScroll(dir) {
    var el = $('pf-body'), max = el.scrollHeight - el.clientHeight;
    if (dir > 0 && el.scrollTop >= max - 2) { navPerform(1); return; }
    if (dir < 0 && el.scrollTop <= 0) { navPerform(-1); return; }
    el.scrollTop = clamp(el.scrollTop + dir * Math.round(el.clientHeight * 0.75), 0, max);
  }

  /* ----- auto-scroll ----- */
  var scroller = { on: false, last: 0, acc: 0, hold: false };

  function startScroll() {
    var el = $('pf-body');
    if (el.scrollTop >= el.scrollHeight - el.clientHeight - 2) { el.scrollTop = 0; }
    scroller.on = true;
    scroller.last = 0;
    scroller.acc = 0;
    updateScrollUi();
    raf(scrollTick);
  }
  function stopScroll() {
    scroller.on = false;
    updateScrollUi();
  }
  function scrollTick() {
    if (!scroller.on) { return; }
    var t = now(), el = $('pf-body');
    if (scroller.last && !scroller.hold) {
      var dt = Math.min(0.1, (t - scroller.last) / 1000);
      scroller.acc += SPEEDS[db.prefs.speed] * dt;
      if (scroller.acc >= 1) {
        var px = Math.floor(scroller.acc);
        scroller.acc -= px;
        el.scrollTop = el.scrollTop + px;
      }
      if (el.scrollTop >= el.scrollHeight - el.clientHeight - 1) { stopScroll(); return; }
    }
    scroller.last = t;
    raf(scrollTick);
  }
  function changeSpeed(delta) {
    db.prefs.speed = clamp(db.prefs.speed + delta, 0, SPEEDS.length - 1);
    saveDb(false);
    updateScrollUi();
  }
  function updateScrollUi() {
    var b = $('pf-scroll');
    b.textContent = scroller.on ? 'Stop scroll' : 'Auto-scroll';
    setClass(b, 'on', scroller.on);
    $('pf-speed').textContent = String(db.prefs.speed + 1);
  }

  /* ================= backup ================= */

  function backupJson() {
    var lists = [];
    for (var i = 0; i < db.setlists.length; i++) {
      var l = db.setlists[i], titles = [];
      for (var j = 0; j < l.songIds.length; j++) {
        var s = findSong(l.songIds[j]);
        titles.push(s ? s.title : '(missing)');
      }
      lists.push({ id: l.id, name: l.name, songIds: l.songIds, songTitles: titles, created: l.created, updated: l.updated });
    }
    return JSON.stringify({
      app: APP_NAME, kind: 'joes-music-stand-backup', format: 1,
      exported: new Date().toISOString(),
      songs: sortedSongs(), setlists: lists, prefs: db.prefs
    }, null, 1);
  }

  function songsAsText(songs) {
    var parts = [];
    for (var i = 0; i < songs.length; i++) { parts.push(songs[i].title + '\n\n' + songs[i].lyrics); }
    return parts.join('\n\n' + SEPARATOR + '\n\n') + '\n';
  }

  function canDownload() {
    var a = document.createElement('a');
    return ('download' in a) && window.Blob && window.URL && window.URL.createObjectURL && !window.navigator.standalone;
  }

  function renderBackup() {
    var json = state.backupFormat === 'json';
    $('bk-stats').textContent = plural(db.songs.length, 'song') + ' and ' + plural(db.setlists.length, 'set list') +
      ' on this iPad. Last full backup: ' + fmtDate(db.prefs.lastBackup) + '.';
    setClass($('bk-json'), 'on', json);
    setClass($('bk-text'), 'on', !json);
    $('bk-out').value = json ? backupJson() : songsAsText(sortedSongs());
    setHidden($('bk-download'), !canDownload());
  }

  function markBackedUp() {
    if (state.backupFormat !== 'json') { return; }
    db.prefs.lastBackup = now();
    saveDb(false);
    $('bk-stats').textContent = plural(db.songs.length, 'song') + ' and ' + plural(db.setlists.length, 'set list') +
      ' on this iPad. Last full backup: ' + fmtDate(db.prefs.lastBackup) + '.';
  }

  function emailBackup() {
    var json = state.backupFormat === 'json';
    var subject = APP_NAME + (json ? ' backup ' : ' songs ') + dateStamp();
    markBackedUp();
    window.location.href = 'mailto:?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent($('bk-out').value);
  }

  function selectBackup() {
    var ta = $('bk-out'), copied = false;
    ta.focus();
    ta.setSelectionRange(0, ta.value.length);
    try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
    markBackedUp();
    toast(copied ? 'Copied. Paste it into an email or a note.' : 'Selected. Now tap Copy.');
  }

  function downloadBackup() {
    var json = state.backupFormat === 'json';
    var blob = new Blob([$('bk-out').value], { type: json ? 'application/json' : 'text/plain' });
    var a = document.createElement('a');
    a.href = window.URL.createObjectURL(blob);
    a.download = (json ? 'joes-music-stand-backup-' : 'joes-music-stand-songs-') + dateStamp() + (json ? '.json' : '.txt');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    markBackedUp();
  }

  /* ================= import ================= */

  function renderImport() {
    $('im-result').textContent = '';
    $('im-result').className = 'result';
  }
  function importResult(msg, ok) {
    var r = $('im-result');
    r.textContent = msg;
    r.className = 'result ' + (ok ? 'ok' : 'bad');
  }

  /* Returns cleaned data for a backup, 'bad' for a damaged one, null for plain text. */
  function parseBackup(text) {
    var t = trim(text), d;
    if (t.charAt(0) !== '{') { return null; }
    try { d = JSON.parse(t); } catch (e) { return 'bad'; }
    if (!d || !isArray(d.songs)) { return 'bad'; }
    return cleanDb(d);
  }

  /* Songs separated by ===== lines; the first line of each is the title. */
  function parseSongsText(text) {
    var chunks = normalizeText(text).split(/^[ \t]*={5,}[ \t]*$/m), out = [];
    for (var i = 0; i < chunks.length; i++) {
      var c = trimBlankLines(chunks[i]);
      if (!trim(c)) { continue; }
      var lines = c.split('\n');
      var title = trim(lines.shift());
      var rest = trimBlankLines(lines.join('\n'));
      // Many files repeat the title as the first line of the lyrics; drop the repeat.
      var restLines = rest.split('\n');
      if (lower(trim(restLines[0])) === lower(title)) { rest = trimBlankLines(restLines.slice(1).join('\n')); }
      out.push({ title: title || 'Untitled', lyrics: rest });
    }
    return out;
  }

  function importAdd() {
    var text = $('im-text').value;
    if (!trim(text)) { importResult('Paste some songs or a backup into the box first.', false); return; }
    var b = parseBackup(text), i;
    if (b === 'bad') { importResult('That looks like a backup, but it is damaged or cut off. Make sure you copied all of it.', false); return; }

    if (b) {
      var have = {}, added = 0, updated = 0, setsAdded = 0, setsUpdated = 0;
      for (i = 0; i < db.songs.length; i++) { have[db.songs[i].id] = db.songs[i]; }
      for (i = 0; i < b.songs.length; i++) {
        var s = b.songs[i], cur = have[s.id];
        if (!cur) { db.songs.push(s); have[s.id] = s; added++; }
        else if (s.updated > cur.updated) { cur.title = s.title; cur.lyrics = s.lyrics; cur.updated = s.updated; updated++; }
      }
      for (i = 0; i < b.setlists.length; i++) {
        var l = b.setlists[i], curL = findSet(l.id);
        if (!curL) { db.setlists.push(l); setsAdded++; }
        else if (l.updated > curL.updated) { curL.name = l.name; curL.songIds = l.songIds; curL.updated = l.updated; setsUpdated++; }
      }
      if (!saveDb(true)) { return; }
      $('im-text').value = '';
      importResult('Backup added: ' + plural(added, 'new song') + ', ' + updated + ' updated, ' +
        plural(setsAdded, 'new set list') + ', ' + setsUpdated + ' updated. Songs you already had were kept.', true);
      return;
    }

    var songs = parseSongsText(text), addedN = 0, skipped = 0;
    var existing = {};
    for (i = 0; i < db.songs.length; i++) { existing[lower(db.songs[i].title) + '\n' + trim(db.songs[i].lyrics)] = true; }
    for (i = 0; i < songs.length; i++) {
      var key = lower(songs[i].title) + '\n' + trim(songs[i].lyrics);
      if (existing[key]) { skipped++; continue; }
      existing[key] = true;
      db.songs.push({ id: newId('s'), title: songs[i].title, lyrics: songs[i].lyrics, created: now(), updated: now() });
      addedN++;
    }
    if (!saveDb(true)) { return; }
    $('im-text').value = '';
    importResult('Added ' + plural(addedN, 'song') + '.' + (skipped ? ' Skipped ' + skipped + ' that you already have.' : ''), true);
  }

  function importReplace() {
    var text = $('im-text').value, b = parseBackup(text);
    if (b === 'bad') { importResult('That backup is damaged or cut off. Make sure you copied all of it.', false); return; }
    if (!b) { importResult('Restore needs a full backup (the text that starts with {). To add songs, tap "Add to library" instead.', false); return; }
    var ok = window.confirm('Replace EVERYTHING on this iPad with this backup?\n\n' +
      'Backup: ' + plural(b.songs.length, 'song') + ', ' + plural(b.setlists.length, 'set list') + '.\n' +
      'On this iPad now: ' + plural(db.songs.length, 'song') + ', ' + plural(db.setlists.length, 'set list') + '.\n\n' +
      'This cannot be undone.');
    if (!ok) { return; }
    var prefs = db.prefs;
    db = b;
    db.prefs = prefs;
    state.set = null;
    state.perform = null;
    if (!saveDb(true)) { return; }
    $('im-text').value = '';
    importResult('Restored ' + plural(db.songs.length, 'song') + ' and ' + plural(db.setlists.length, 'set list') + '.', true);
  }

  function loadFromMac() {
    var x = new XMLHttpRequest();
    importResult('Looking for songs on your Mac...', true);
    x.open('GET', 'import/songs.txt?t=' + now(), true);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) { return; }
      if (x.status === 200 && trim(x.responseText)) {
        $('im-text').value = normalizeText(x.responseText);
        importResult('Found ' + plural(parseSongsText(x.responseText).length, 'song') + ' from your Mac. Check them, then tap "Add to library".', true);
      } else {
        importResult('No songs found on the Mac. Run the convert script on the Mac first, and make sure the Music Stand server is running.', false);
      }
    };
    x.send();
  }

  function fileToImportText(name, content) {
    var t = normalizeText(content);
    if (/\.json$/i.test(name) || trim(t).charAt(0) === '{') { return trim(t); }
    if (SEPARATOR_RE.test(t)) { return trimBlankLines(t); }
    return name.replace(/\.[^.]*$/, '') + '\n\n' + trimBlankLines(t);
  }

  function onFilesChosen() {
    var input = $('im-file'), files = input.files, pieces = [], left = files ? files.length : 0;
    if (!left) { return; }
    var finish = function () {
      var hasJson = false, i;
      for (i = 0; i < pieces.length; i++) { if (pieces[i] && pieces[i].charAt(0) === '{') { hasJson = true; } }
      if (hasJson && pieces.length > 1) {
        importResult('Choose a backup file on its own, not together with song files.', false);
      } else {
        $('im-text').value = pieces.join('\n\n' + SEPARATOR + '\n\n');
        importResult('Loaded ' + plural(pieces.length, 'file') + '. Check the text, then tap "Add to library"' + (hasJson ? ' or "Restore backup".' : '.'), true);
      }
      input.value = '';
    };
    var readOne = function (f, i) {
      var r = new FileReader();
      r.onload = function () { pieces[i] = fileToImportText(f.name, r.result); if (--left === 0) { finish(); } };
      r.onerror = function () { pieces[i] = ''; if (--left === 0) { finish(); } };
      r.readAsText(f);
    };
    for (var i = 0; i < files.length; i++) { readOne(files[i], i); }
  }

  /* ================= actions (all buttons) ================= */

  function dataId(el) { return el.getAttribute('data-id'); }
  function dataIndex(el) { return parseInt(el.getAttribute('data-index'), 10); }

  var actions = {
    'tab': function (el) { state.tab = el.getAttribute('data-tab'); renderLibrary(); saveSession(); },
    'clear-search': function () { state.search = ''; renderLibrary(); saveSession(); },
    'new-song': function () { openEditor(null, 'library'); },
    'edit-song': function (el) { openEditor(dataId(el), 'library'); },
    'play-song': function (el) {
      var results = searchSongs(state.search), ids = [], at = 0;
      for (var i = 0; i < results.length; i++) {
        if (results[i].song.id === dataId(el)) { at = i; }
        ids.push(results[i].song.id);
      }
      startPerform(ids, at, state.search ? 'Search \u201C' + trim(state.search) + '\u201D' : 'All songs', 'library');
    },
    'new-set': function () { openSet(null); },
    'open-set': function (el) { openSet(dataId(el)); },
    'perform-set': function (el) {
      var l = findSet(dataId(el));
      if (l) { startPerform(existingIds(l.songIds), 0, l.name, 'sets'); }
    },

    'editor-save': saveEditor,
    'editor-cancel': cancelEditor,
    'editor-delete': deleteSong,

    'set-back': leaveSet,
    'set-save': function () { saveSet(false); },
    'set-delete': deleteSet,
    'set-duplicate': duplicateSet,
    'set-add': function (el) { addToSet(dataId(el)); },
    'set-up': function (el) { moveInSet(dataIndex(el), -1); },
    'set-down': function (el) { moveInSet(dataIndex(el), 1); },
    'set-remove': function (el) { removeFromSet(dataIndex(el)); },
    'set-perform': function () {
      var ids = existingIds(state.set.songIds);
      if (!ids.length) { toast('Add some songs to the set first.'); return; }
      startPerform(ids, 0, trim(state.set.name) || 'Set list', 'setlist');
    },
    'set-play-at': function (el) {
      var i = dataIndex(el), target = state.set.songIds[i];
      if (!findSong(target)) { return; }
      var ids = existingIds(state.set.songIds);
      // Work out where the tapped song sits once deleted songs are skipped.
      var at = existingIds(state.set.songIds.slice(0, i)).length;
      startPerform(ids, at, trim(state.set.name) || 'Set list', 'setlist');
    },

    'perform-back': function () { var from = state.perform ? state.perform.from : 'library'; leavePerformTo(from); },
    'prev': function () { navPerform(-1); },
    'next': function () { navPerform(1); },
    'font-down': function () { changeFont(-FONT_STEP); },
    'font-up': function () { changeFont(FONT_STEP); },
    'toggle-dark': function () { db.prefs.dark = !db.prefs.dark; saveDb(false); applyPerformPrefs(); },
    'toggle-scroll': function () { if (scroller.on) { stopScroll(); } else { startScroll(); } },
    'speed-down': function () { changeSpeed(-1); },
    'speed-up': function () { changeSpeed(1); },
    'perform-edit': function () {
      var p = state.perform;
      if (p) { state.performScroll = $('pf-body').scrollTop; openEditor(p.ids[p.index], 'perform'); }
    },

    'home': function () { go('library'); },
    'go-backup': function () { go('backup'); },
    'go-import': function () { go('import'); },
    'bk-format': function (el) { state.backupFormat = el.getAttribute('data-format'); renderBackup(); saveSession(); },
    'bk-email': emailBackup,
    'bk-select': selectBackup,
    'bk-download': downloadBackup,
    'im-merge': importAdd,
    'im-replace': importReplace,
    'im-load-mac': loadFromMac,
    'reload': function () { saveSession(); window.location.reload(); }
  };

  /* ================= wiring ================= */

  function findActionEl(el) {
    while (el && el !== document.body && el.nodeType === 1) {
      if (el.getAttribute('data-action')) { return el; }
      el = el.parentNode;
    }
    return null;
  }

  function closestScroller(el) {
    while (el && el !== document.body && el.nodeType === 1) {
      if (el.tagName === 'TEXTAREA' || el.classList.contains('scroll')) { return el; }
      el = el.parentNode;
    }
    return null;
  }

  function wire() {
    document.addEventListener('click', function (e) {
      var el = findActionEl(e.target);
      if (!el || el.disabled) { return; }
      var fn = actions[el.getAttribute('data-action')];
      if (fn) { e.preventDefault(); fn(el); }
    }, false);

    // Stop the whole app from rubber-banding when you drag outside a list (iOS).
    document.addEventListener('touchstart', function (e) {
      var el = closestScroller(e.target);
      if (!el) { return; }
      var max = el.scrollHeight - el.clientHeight;
      if (max <= 0) { return; }
      if (el.scrollTop <= 0) { el.scrollTop = 1; } else if (el.scrollTop >= max) { el.scrollTop = max - 1; }
    }, false);
    document.addEventListener('touchmove', function (e) {
      var el = closestScroller(e.target);
      if (!el || el.scrollHeight <= el.clientHeight) { e.preventDefault(); }
    }, false);

    var searchTimer = null;
    $('search').addEventListener('input', function () {
      state.search = $('search').value;
      setHidden($('search-clear'), !state.search);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { renderSongList(); $('song-list').scrollTop = 0; }, 150);
      sessionSoon();
    }, false);

    var pickTimer = null;
    $('set-search').addEventListener('input', function () {
      if (!state.set) { return; }
      state.set.search = $('set-search').value;
      clearTimeout(pickTimer);
      pickTimer = setTimeout(function () { renderSetPicker(); $('set-picker').scrollTop = 0; }, 150);
    }, false);
    $('set-name').addEventListener('input', function () {
      if (!state.set) { return; }
      state.set.name = $('set-name').value;
      setChanged();
    }, false);

    var edInput = function () {
      if (!state.editor) { return; }
      state.editor.title = $('ed-title').value;
      state.editor.lyrics = $('ed-lyrics').value;
      state.editor.dirty = true;
      sessionSoon();
    };
    $('ed-title').addEventListener('input', edInput, false);
    $('ed-lyrics').addEventListener('input', edInput, false);

    // Return key: in the title box jump to the lyrics; in search boxes hide the keyboard.
    var blurOnEnter = function (e) { if (e.keyCode === 13) { e.target.blur(); } };
    $('search').addEventListener('keydown', blurOnEnter, false);
    $('set-search').addEventListener('keydown', blurOnEnter, false);
    $('set-name').addEventListener('keydown', blurOnEnter, false);
    $('ed-title').addEventListener('keydown', function (e) {
      if (e.keyCode === 13) { e.preventDefault(); $('ed-lyrics').focus(); }
    }, false);

    var pf = $('pf-body');
    pf.addEventListener('touchstart', function () { scroller.hold = true; }, false);
    var release = function () { scroller.hold = false; scroller.acc = 0; };
    pf.addEventListener('touchend', release, false);
    pf.addEventListener('touchcancel', release, false);
    pf.addEventListener('scroll', function () {
      if (state.view === 'perform') { state.performScroll = pf.scrollTop; sessionSoon(); }
    }, false);

    // Keyboards and Bluetooth page-turner pedals.
    document.addEventListener('keydown', function (e) {
      if (state.view !== 'perform') { return; }
      var k = e.keyCode, handled = true;
      if (k === 39) { navPerform(1); }
      else if (k === 37) { navPerform(-1); }
      else if (k === 34 || k === 40) { pageScroll(1); }
      else if (k === 33 || k === 38) { pageScroll(-1); }
      else if (k === 32) { actions['toggle-scroll'](); }
      else { handled = false; }
      if (handled) { e.preventDefault(); }
    }, false);

    $('im-file').addEventListener('change', onFilesChosen, false);

    window.addEventListener('pagehide', saveSession, false);
    window.addEventListener('resize', function () { if (state.view === 'perform') { applyPerformPrefs(); } }, false);

    // Offline cache: tell the user when a new version has been downloaded.
    var ac = window.applicationCache;
    if (ac && ac.addEventListener) {
      var ready = function () {
        try { ac.swapCache(); } catch (e) { /* ignore */ }
        setHidden($('update'), false);
      };
      ac.addEventListener('updateready', ready, false);
      if (ac.status === ac.UPDATEREADY) { ready(); }
    }
  }

  function start() {
    loadDb();
    loadSession();
    wire();
    var v = state.view;
    if (v === 'perform' && !(state.perform && state.perform.ids.length)) { v = 'library'; }
    if (v === 'editor' && !state.editor) { v = 'library'; }
    if (v === 'setlist' && !state.set) { v = 'library'; }
    go(v);
  }

  start();
}());
