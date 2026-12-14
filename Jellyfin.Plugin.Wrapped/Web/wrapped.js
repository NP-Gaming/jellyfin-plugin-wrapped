/* Wrapped page. Talks only to this Jellyfin server, with the viewer's own sign in. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var C = window.WrappedCards;
  var BASE = (function () {
    var p = location.pathname, i = p.toLowerCase().indexOf('/wrapped/web');
    return location.origin + (i > 0 ? p.slice(0, i) : '');
  })();

  var state = { me: null, year: null, who: 'me', stats: null, cards: [], fmt: 'story', viewing: -1, info: null, token: null, load: 0 };

  // ------------------------------------------------------------------ sign in
  function credentials() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem('jellyfin_credentials') || 'null'); } catch (e) { raw = null; }
    var servers = (raw && raw.Servers) || [];
    var withToken = servers.filter(function (s) { return s.AccessToken && s.UserId; });
    var here = withToken.filter(function (s) {
      return [s.ManualAddress, s.LocalAddress, s.RemoteAddress].some(function (a) { return a && BASE.indexOf(String(a).replace(/\/$/, '')) === 0; });
    });
    var pick = here[0] || withToken.sort(function (a, b) { return (b.DateLastAccessed || 0) - (a.DateLastAccessed || 0); })[0];
    return pick ? { token: pick.AccessToken, userId: pick.UserId } : null;
  }

  function deviceId() {
    var id = null;
    try { id = localStorage.getItem('_deviceId2') || localStorage.getItem('wrapped_device'); } catch (e) { /* storage blocked */ }
    if (!id) {
      id = 'wrapped-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem('wrapped_device', id); } catch (e) { /* ignore */ }
    }
    return id;
  }

  function api(path) {
    var auth = 'MediaBrowser Client="Wrapped", Device="Browser", DeviceId="' + deviceId() + '", Version="1.1.0.0", Token="' + state.token + '"';
    return fetch(BASE + path, { headers: { Authorization: auth, Accept: 'application/json' }, credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }

  // ------------------------------------------------------------------ helpers
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function imageUrl(id, w) { return BASE + '/Items/' + encodeURIComponent(id) + '/Images/Primary?fillWidth=' + (w || 400) + '&quality=90'; }
  function num(n) { return Math.round(n || 0).toLocaleString('en-US'); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  function setHash() {
    var h = '#year=' + state.year + (state.who !== 'me' ? '&who=' + encodeURIComponent(state.who) : '');
    if (location.hash !== h) history.replaceState(null, '', h);
  }
  function readHash() {
    var out = {};
    location.hash.replace(/^#/, '').split('&').forEach(function (kv) { var p = kv.split('='); if (p[0]) out[p[0]] = decodeURIComponent(p[1] || ''); });
    return out;
  }

  // ------------------------------------------------------------------ controls
  function drawControls() {
    var me = state.me;
    var years = me.years.slice();
    if (years.indexOf(state.year) < 0) years.push(state.year);
    years.sort(function (a, b) { return b - a; });
    $('years').innerHTML = years.map(function (y) {
      return '<button type="button" role="tab" data-year="' + y + '" class="' + (y === state.year ? 'on' : '') + '" aria-selected="' + (y === state.year) + '">' + y + '</button>';
    }).join('');

    var opts = [];
    if (me.canSeeServer || me.isAdmin) {
      opts.push(['me', 'My year']);
      opts.push(['server', 'Whole server']);
    }
    if (me.isAdmin && me.users && me.users.length) {
      me.users.forEach(function (u) { if (u.id !== me.userId) opts.push([u.id, u.name]); });
    }
    $('whoWrap').hidden = opts.length < 2;
    $('who').innerHTML = opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === state.who ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
    $('controls').hidden = false;
  }

  $('years').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-year]');
    if (!b) return;
    state.year = +b.getAttribute('data-year');
    drawControls();
    loadStats();
  });
  $('who').addEventListener('change', function () { state.who = this.value; loadStats(); });
  document.querySelector('.seg').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-fmt]');
    if (!b) return;
    state.fmt = b.getAttribute('data-fmt');
    [].forEach.call(this.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
    drawCards();
  });

  // ------------------------------------------------------------------ hero
  function whoName(st) {
    if (st.scope === 'server') return st.serverName || 'this server';
    return st.userName || 'You';
  }

  function drawHero(st) {
    var t = st.totals;
    var hasAudio = !!(st.audio && st.audio.minutes > 0);
    var server = st.scope === 'server';
    var self = !server && st.userId === state.me.userId;
    var hero = $('hero');

    if (!t.minutes && !hasAudio) {
      var other = state.me.years.filter(function (y) { return y !== st.year; });
      var tip = server
        ? 'Nobody has finished anything here in ' + st.year + ' yet. Once people start watching, this page fills itself in.'
        : (self ? 'Nothing watched in ' + st.year + ' yet. Start something good tonight and come back: your year builds itself as you watch.'
                : esc(st.userName) + ' has not watched anything in ' + st.year + ' yet.');
      hero.innerHTML = '<div class="empty"><div class="orb"></div>' +
        '<h1>' + (self ? 'Your ' + st.year + ' is a blank page' : 'A quiet ' + st.year) + '</h1>' +
        '<p>' + tip + '</p>' +
        (other.length ? '<button class="btn" type="button" data-jump="' + other[0] + '">See ' + other[0] + ' instead</button>' : '') +
        '</div>';
      var jb = hero.querySelector('[data-jump]');
      if (jb) jb.addEventListener('click', function () { state.year = +jb.getAttribute('data-jump'); drawControls(); loadStats(); });
      return;
    }

    var hv = C.hoursValue(t.minutes || (hasAudio ? st.audio.minutes : 0));
    var title = server
      ? esc(st.serverName || 'This server') + '<br><span class="grad">' + st.year + ' Wrapped</span>'
      : (self ? 'Your <span class="grad">' + st.year + '</span> on ' + esc(st.serverName || 'Jellyfin')
              : esc(st.userName) + '’s <span class="grad">' + st.year + '</span>');
    var stats = [];
    if (t.minutes) {
      stats.push(
        [num(t.titles), t.titles === 1 ? 'title' : 'titles'],
        [num(t.movies), t.movies === 1 ? 'movie' : 'movies'],
        [num(t.episodes), t.episodes === 1 ? 'episode' : 'episodes'],
        [num(t.daysWatched), t.daysWatched === 1 ? 'day with something on' : 'days with something on']
      );
      if (server) stats.push([num(t.viewers), t.viewers === 1 ? 'viewer' : 'viewers']);
      else if (t.longestStreakDays > 1) stats.push([num(t.longestStreakDays), 'day streak']);
    }
    if (hasAudio) {
      stats.push(
        [num(st.audio.tracks), st.audio.tracks === 1 ? 'track' : 'tracks'],
        [num(st.audio.plays), st.audio.plays === 1 ? 'song play' : 'song plays']
      );
    }

    var hl = [];
    var tm = st.topMovies[0], ts = st.topShows[0], tg = st.topGenres[0];
    if (ts) hl.push(['Top show', ts.name, C.duration(ts.minutes) + ' · ' + ts.episodes + (ts.episodes === 1 ? ' episode' : ' episodes'), ts.imageId]);
    if (tm) hl.push(['Top movie', tm.name, tm.plays > 1 ? 'Watched ' + tm.plays + ' times' : C.duration(tm.minutes), tm.imageId]);
    if (tg) hl.push(['Top genre', tg.name, Math.round(tg.share * 100) + '% of the time', null]);
    if (st.busiestMonth) hl.push(['Busiest month', C.months[st.busiestMonth.month - 1], C.duration(st.busiestMonth.minutes), null]);
    if (st.bingeDay) hl.push(['Longest binge', C.longDate(st.bingeDay.date), C.duration(st.bingeDay.minutes) + ' in one day', st.bingeDay.titles[0] && st.bingeDay.titles[0].imageId]);
    if (st.first) hl.push(['First watch', st.first.seriesName || st.first.name, C.shortDate(st.first.date), st.first.imageId]);
    if (server && st.users && st.users[0] && st.users[0].minutes) hl.push(['Top viewer', st.users[0].name, C.duration(st.users[0].minutes), st.users[0].topImageId]);
    if (hasAudio) {
      var topTrack = st.audio.topTracks && st.audio.topTracks[0];
      var topArtist = st.audio.topArtists && st.audio.topArtists[0];
      hl.push(['Music', C.duration(st.audio.minutes), topTrack ? 'Top track: ' + topTrack.name : num(st.audio.plays) + ' plays', topTrack && topTrack.imageId]);
      if (topArtist) hl.push(['Top artist', topArtist.name, C.duration(topArtist.minutes) + ' · ' + topArtist.plays + (topArtist.plays === 1 ? ' play' : ' plays'), topArtist.imageId]);
    }

    var bigUnit = t.minutes
      ? hv.unit + ' watched' + (server ? ' together' : '')
      : hv.unit + ' listened' + (server ? ' together' : '');

    hero.innerHTML =
      '<p class="kicker">' + (server ? 'Everyone together' : 'Year in review') + '</p>' +
      '<h1>' + title + '</h1>' +
      '<div class="bigrow"><div class="big grad">' + esc(hv.value) + '</div><div class="big-unit">' + bigUnit + '</div></div>' +
      '<div class="stats">' + stats.map(function (s) { return '<div class="stat"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>'; }).join('') + '</div>' +
      '<div class="highlights">' + hl.map(function (h) {
        var pic = h[3] ? '<img loading="lazy" alt="" src="' + esc(imageUrl(h[3], 160)) + '">' : '<div class="ph">' + esc(String(h[1]).charAt(0)) + '</div>';
        return '<div class="hl">' + pic + '<div><small>' + h[0] + '</small><strong title="' + esc(h[1]) + '">' + esc(h[1]) + '</strong><em>' + esc(h[2]) + '</em></div></div>';
      }).join('') + '</div>';
    [].forEach.call(hero.querySelectorAll('.hl img'), function (img) {
      img.addEventListener('error', function () { var d = document.createElement('div'); d.className = 'ph'; d.textContent = '★'; img.replaceWith(d); });
    });
  }

  // ------------------------------------------------------------------ cards
  function cardInfo(st) {
    var server = st.scope === 'server';
    return {
      voice: server ? 'we' : 'me',
      year: st.year,
      server: st.serverName,
      who: server ? (st.serverName || 'Jellyfin') : (st.userName || 'Me') + ' on ' + (st.serverName || 'Jellyfin'),
      footer: state.me.showCardFooter,
      imageUrl: function (id) { return imageUrl(id, 500); }
    };
  }

  function drawCards() {
    var grid = $('cards');
    var cards = state.cards;
    $('cardsHead').hidden = !cards.length;
    grid.className = 'cards' + (state.fmt === 'wide' ? ' wide' : '');
    grid.innerHTML = cards.map(function (c, i) {
      return '<div class="tile" data-card="' + c.id + '">' +
        '<div class="frame" data-i="' + i + '" role="button" tabindex="0" aria-label="View ' + esc(c.title) + ' card"><div class="shimmer"></div></div>' +
        '<div class="row"><span>' + esc(c.title) + '</span><button type="button" class="btn" data-dl="' + i + '">Download</button></div>' +
        '</div>';
    }).join('');
    var load = state.load;
    var scale = state.fmt === 'story' ? 0.5 : 0.75;
    cards.reduce(function (p, c, i) {
      return p.then(function () {
        if (load !== state.load) return null;
        return C.render(c, state.fmt, scale, state.info).then(function (cv) {
          if (load !== state.load) return;
          var frame = grid.querySelector('.frame[data-i="' + i + '"]');
          if (frame) { frame.innerHTML = ''; frame.appendChild(cv); }
        });
      });
    }, Promise.resolve()).then(function () { document.body.setAttribute('data-cards-ready', String(state.load)); });
  }

  function fileName(card, fmt) {
    var st = state.stats;
    var who = st.scope === 'server' ? 'server' : slug(st.userName || 'me');
    return 'wrapped-' + st.year + '-' + who + '-' + card.id + '-' + fmt + '.png';
  }

  function downloadCard(i, fmt, btn) {
    var card = state.cards[i];
    if (!card) return Promise.resolve();
    if (btn) btn.disabled = true;
    return C.render(card, fmt, 1, state.info).then(function (cv) { return C.download(cv, fileName(card, fmt)); })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  var dlAllBtn = $('dlAll');
  if (dlAllBtn) {
    dlAllBtn.addEventListener('click', function () {
      if (!state.cards.length) return;
      var total = state.cards.length;
      dlAllBtn.disabled = true;
      var orig = dlAllBtn.textContent;
      state.cards.reduce(function (p, c, i) {
        return p.then(function () {
          dlAllBtn.textContent = 'Downloading ' + (i + 1) + '/' + total + '…';
          return downloadCard(i, state.fmt, null).then(function () {
            return new Promise(function (res) { setTimeout(res, 250); });
          });
        });
      }, Promise.resolve()).finally(function () {
        dlAllBtn.textContent = orig;
        dlAllBtn.disabled = false;
      });
    });
  }

  $('cards').addEventListener('click', function (e) {
    var dl = e.target.closest('[data-dl]');
    if (dl) { downloadCard(+dl.getAttribute('data-dl'), state.fmt, dl); return; }
    var fr = e.target.closest('.frame');
    if (fr) openViewer(+fr.getAttribute('data-i'));
  });
  $('cards').addEventListener('keydown', function (e) {
    var fr = e.target.closest('.frame');
    if (fr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openViewer(+fr.getAttribute('data-i')); }
  });

  // ------------------------------------------------------------------ full size viewer
  function openViewer(i) {
    if (i < 0 || i >= state.cards.length) return;
    state.viewing = i;
    $('viewer').hidden = false;
    document.body.style.overflow = 'hidden';
    var fig = $('vFigure');
    fig.innerHTML = '<div class="loading"><span></span><span></span><span></span></div>';
    C.render(state.cards[i], state.fmt, state.fmt === 'story' ? 0.75 : 1, state.info).then(function (cv) {
      if (state.viewing !== i) return;
      fig.innerHTML = '';
      fig.appendChild(cv);
    });
  }
  function closeViewer() { state.viewing = -1; $('viewer').hidden = true; document.body.style.overflow = ''; }
  $('vClose').addEventListener('click', closeViewer);
  $('vPrev').addEventListener('click', function () { openViewer((state.viewing - 1 + state.cards.length) % state.cards.length); });
  $('vNext').addEventListener('click', function () { openViewer((state.viewing + 1) % state.cards.length); });
  $('vStory').addEventListener('click', function () { downloadCard(state.viewing, 'story', this); });
  $('vWide').addEventListener('click', function () { downloadCard(state.viewing, 'wide', this); });
  $('viewer').addEventListener('click', function (e) { if (e.target === this) closeViewer(); });
  document.addEventListener('keydown', function (e) {
    if (state.viewing < 0) return;
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowLeft') $('vPrev').click();
    if (e.key === 'ArrowRight') $('vNext').click();
  });

  // ------------------------------------------------------------------ loading
  function showError(title, text, link) {
    $('hero').innerHTML = '<div class="empty"><div class="orb"></div><h1>' + title + '</h1><p>' + text + '</p>' +
      (link ? '<a class="btn" href="' + esc(link[0]) + '">' + esc(link[1]) + '</a>' : '') + '</div>';
    $('cards').innerHTML = '';
    $('cardsHead').hidden = true;
    $('note').hidden = true;
  }

  function loadStats() {
    var load = ++state.load;
    setHash();
    closeViewer();
    $('hero').innerHTML = '<div class="loading"><span></span><span></span><span></span></div>';
    $('cards').innerHTML = '';
    $('cardsHead').hidden = true;
    $('note').hidden = true;
    var q = '/Wrapped/Stats?year=' + state.year + (state.who !== 'me' ? '&userId=' + encodeURIComponent(state.who) : '');
    return api(q).then(function (st) {
      if (load !== state.load) return;
      state.stats = st;
      state.info = cardInfo(st);
      state.cards = C.build(st, state.info);
      document.title = 'Wrapped ' + st.year + ' · ' + whoName(st);
      drawHero(st);
      drawCards();
      var notes = [];
      if (st.estimated) notes.push('Some times are estimated from what was marked as played, because there is no full playback history for those titles. Watching from now on is counted exactly.');
      if (st.sources && st.sources.indexOf('playbackReporting') >= 0) notes.push('Includes history from the Playback Reporting plugin.');
      $('note').textContent = notes.join(' ');
      $('note').hidden = !notes.length || (!st.totals.minutes && !(st.audio && st.audio.minutes));
      document.body.setAttribute('data-ready', String(load));
    }).catch(function (e) {
      if (load !== state.load) return;
      if (e.status === 401) return signInNeeded();
      if (e.status === 403) return showError('Not yours to see', 'Only an administrator can open someone else’s year.', null);
      showError('Something went wrong', 'Wrapped could not load the numbers right now. Try again in a moment.', null);
    });
  }

  function signInNeeded() {
    showError('Sign in first', 'Wrapped uses your Jellyfin sign in. Open Jellyfin in this browser, sign in, then come back to this page.', [BASE + '/web/', 'Open Jellyfin']);
  }

  function start() {
    $('homeLink').href = BASE + '/web/';
    var cred = credentials();
    if (!cred) return signInNeeded();
    state.token = cred.token;
    api('/Wrapped/Me').then(function (me) {
      state.me = me;
      var h = readHash();
      state.year = +h.year || me.currentYear;
      // Early in January, last year is the interesting one if this year is still empty.
      if (!h.year && new Date().getMonth() === 0 && me.years.indexOf(me.currentYear - 1) >= 0) state.year = me.currentYear - 1;
      if (h.who && (h.who === 'me' || me.isAdmin || (h.who === 'server' && me.canSeeServer))) state.who = h.who;
      drawControls();
      return loadStats();
    }).catch(function (e) {
      if (e.status === 401) return signInNeeded();
      showError('Wrapped is not ready', 'The Wrapped plugin did not answer. Check that it is installed and enabled, then restart Jellyfin.', null);
    });
  }

  start();
})();
