/* Wrapped share cards. Drawn on a canvas in the browser; nothing is sent anywhere. */
(function () {
  'use strict';

  var SIZES = { story: { w: 1080, h: 1920 }, wide: { w: 1200, h: 630 } };
  var BG = '#0a0a0f';
  var THEMES = [
    ['#a855f7', '#22d3ee'],
    ['#7c3aed', '#ec4899'],
    ['#22d3ee', '#6366f1'],
    ['#ec4899', '#f59e0b'],
    ['#6366f1', '#22d3ee'],
    ['#a855f7', '#f472b6'],
    ['#06b6d4', '#a855f7'],
    ['#8b5cf6', '#34d399']
  ];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var FONT = 'Inter, system-ui, sans-serif';

  // ------------------------------------------------------------------ formatting
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function hoursValue(min) {
    if (min < 120) return { value: num(min), unit: min === 1 ? 'minute' : 'minutes' };
    var h = min / 60;
    return { value: h < 10 ? h.toFixed(1).replace(/\.0$/, '') : num(h), unit: 'hours' };
  }
  function duration(min) {
    if (min < 60) return min + ' min';
    var h = Math.floor(min / 60), m = min % 60;
    return m ? h + ' h ' + m + ' min' : h + ' h';
  }
  function plural(n, one, many) { return num(n) + ' ' + (n === 1 ? one : many); }
  function parseDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function longDate(s) { var d = parseDate(s); return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function shortDate(s) { var d = parseDate(s); return MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getDate(); }

  // ------------------------------------------------------------------ drawing helpers
  function font(weight, size) { return weight + ' ' + Math.round(size) + 'px ' + FONT; }

  function grad(ctx, x, y, w, h, c1, c2) {
    var g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    return g;
  }

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function ellipsize(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t.replace(/\s+$/, '') + '…';
  }

  // Wraps text into at most maxLines lines, shrinking the size until it fits. Returns { lines, size }.
  function fitLines(ctx, text, weight, size, minSize, maxW, maxLines) {
    for (var s = size; s >= minSize; s -= 2) {
      ctx.font = font(weight, s);
      var words = String(text).split(/\s+/), lines = [], cur = '';
      for (var i = 0; i < words.length; i++) {
        var test = cur ? cur + ' ' + words[i] : words[i];
        if (ctx.measureText(test).width <= maxW || !cur) cur = test;
        else { lines.push(cur); cur = words[i]; }
      }
      if (cur) lines.push(cur);
      var widest = Math.max.apply(null, lines.map(function (l) { return ctx.measureText(l).width; }));
      if (lines.length <= maxLines && widest <= maxW) return { lines: lines, size: s };
    }
    ctx.font = font(weight, minSize);
    var all = fitLinesLoose(ctx, text, maxW);
    var keep = all.slice(0, maxLines);
    if (all.length > maxLines) keep[maxLines - 1] = ellipsize(ctx, keep[maxLines - 1] + ' ' + all.slice(maxLines).join(' '), maxW);
    return { lines: keep.map(function (l) { return ellipsize(ctx, l, maxW); }), size: minSize };
  }
  function fitLinesLoose(ctx, text, maxW) {
    var words = String(text).split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      var test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width <= maxW || !cur) cur = test; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function fitSize(ctx, text, weight, size, maxW) {
    ctx.font = font(weight, size);
    var w = ctx.measureText(text).width;
    return w > maxW ? Math.floor(size * maxW / w) : size;
  }

  // Letter spaced caps label.
  function label(ctx, text, x, y, size, color, align) {
    ctx.font = font(700, size);
    ctx.fillStyle = color;
    var spacing = size * 0.24;
    var chars = String(text).toUpperCase().split('');
    var total = chars.reduce(function (a, c) { return a + ctx.measureText(c).width + spacing; }, -spacing);
    var cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    ctx.textAlign = 'left';
    chars.forEach(function (c) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + spacing; });
    return total;
  }

  // ------------------------------------------------------------------ posters
  var imageCache = {};
  function loadImage(url) {
    if (!url) return Promise.resolve(null);
    if (!imageCache[url]) {
      imageCache[url] = new Promise(function (resolve) {
        var img = new Image();
        img.decoding = 'async';
        img.onload = function () { resolve(img); };
        img.onerror = function () { resolve(null); };
        img.src = url;
      });
    }
    return imageCache[url];
  }

  function drawPoster(ctx, img, x, y, w, h, r, name, theme) {
    ctx.save();
    roundRect(ctx, x, y, w, h, r);
    ctx.clip();
    if (img) {
      var ir = img.width / img.height, br = w / h, sw, sh, sx, sy;
      if (ir > br) { sh = img.height; sw = sh * br; sx = (img.width - sw) / 2; sy = 0; }
      else { sw = img.width; sh = sw / br; sx = 0; sy = (img.height - sh) / 2; }
      ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    } else {
      ctx.fillStyle = grad(ctx, x, y, w, h, rgba(theme[0], 0.85), rgba(theme[1], 0.6));
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = font(900, w * 0.42);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(name || '?').trim().charAt(0).toUpperCase(), x + w / 2, y + h / 2);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
    }
    ctx.restore();
    ctx.save();
    roundRect(ctx, x, y, w, h, r);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, w / 120);
    ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------------ frame
  function background(ctx, W, H, theme, seed) {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    var big = Math.max(W, H);
    var spots = [
      [0.12 + (seed % 3) * 0.05, 0.1, theme[0], 0.55],
      [0.95, 0.78 - (seed % 2) * 0.1, theme[1], 0.42],
      [0.55, 1.05, theme[0], 0.25]
    ];
    spots.forEach(function (s) {
      var g = ctx.createRadialGradient(W * s[0], H * s[1], 0, W * s[0], H * s[1], big * 0.62);
      g.addColorStop(0, rgba(s[2], s[3]));
      g.addColorStop(1, rgba(s[2], 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    });
    // Thin rings in a corner for texture.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = Math.max(1.5, W / 600);
    for (var i = 1; i <= 6; i++) {
      ctx.beginPath();
      ctx.arc(W * 1.02, H * 0.02, big * 0.09 * i, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function header(ctx, x, y, s, year, theme, rightX) {
    var m = 44 * s;
    ctx.save();
    roundRect(ctx, x, y, m, m, 14 * s);
    ctx.fillStyle = grad(ctx, x, y, m, m, theme[0], theme[1]);
    ctx.shadowColor = rgba(theme[0], 0.7);
    ctx.shadowBlur = 30 * s;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x + m / 2, y + m / 2, m * 0.22, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(10,10,15,0.85)';
    ctx.lineWidth = 5 * s;
    ctx.stroke();
    label(ctx, 'Wrapped', x + m + 18 * s, y + m * 0.68, 26 * s, '#ffffff');
    // Year pill
    ctx.font = font(800, 28 * s);
    var yt = String(year), tw = ctx.measureText(yt).width, pw = tw + 40 * s, ph = 50 * s;
    var px = rightX - pw, py = y + m / 2 - ph / 2;
    roundRect(ctx, px, py, pw, ph, ph / 2);
    ctx.strokeStyle = rgba(theme[1], 0.9);
    ctx.lineWidth = 2.5 * s;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(yt, px + 20 * s, py + ph * 0.68);
  }

  function footer(ctx, x, y, s, info, maxW) {
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = font(650, 30 * s);
    ctx.fillText(ellipsize(ctx, info.who, maxW), x, y);
    if (info.footer) {
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = font(500, 24 * s);
      ctx.fillText('made with Wrapped for Jellyfin', x, y + 42 * s);
    }
  }

  // ------------------------------------------------------------------ content blocks
  function bigNumber(ctx, r, value, unit, theme, sub) {
    var size = fitSize(ctx, value, 900, Math.min(r.h * 0.62, 420 * r.s), r.w);
    var y = r.y + size * 0.82;
    ctx.save();
    ctx.font = font(900, size);
    ctx.fillStyle = grad(ctx, r.x, y - size, Math.max(ctx.measureText(value).width, 1), size, theme[0], theme[1]);
    ctx.shadowColor = rgba(theme[0], 0.35);
    ctx.shadowBlur = 60 * r.s;
    ctx.fillText(value, r.x - size * 0.04, y);
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = font(800, 64 * r.s);
    ctx.fillText(unit, r.x, y + 90 * r.s);
    if (sub) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = font(500, 36 * r.s);
      ctx.fillText(ellipsize(ctx, sub, r.w), r.x, y + 150 * r.s);
    }
    return y + (sub ? 170 : 110) * r.s;
  }

  function chips(ctx, r, y, items, theme) {
    var gap = 20 * r.s, h = 150 * r.s;
    var w = (r.w - gap * (items.length - 1)) / items.length;
    items.forEach(function (it, i) {
      var x = r.x + i * (w + gap);
      roundRect(ctx, x, y, w, h, 26 * r.s);
      ctx.fillStyle = 'rgba(18,18,26,0.82)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 2 * r.s;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = font(850, fitSize(ctx, it[0], 850, 60 * r.s, w - 44 * r.s));
      ctx.fillText(it[0], x + 24 * r.s, y + 74 * r.s);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = font(600, 26 * r.s);
      ctx.fillText(ellipsize(ctx, it[1], w - 44 * r.s), x + 24 * r.s, y + 118 * r.s);
    });
  }

  function titleRows(ctx, r, items, imgs, theme, subFn) {
    var n = items.length;
    var gap = 24 * r.s;
    var rowH = Math.min((r.h - gap * (n - 1)) / n, 240 * r.s);
    var pw = rowH / 1.5;
    items.forEach(function (it, i) {
      var y = r.y + i * (rowH + gap);
      var rankW = 92 * r.s;
      ctx.font = font(900, Math.min(rowH * 0.5, 90 * r.s));
      ctx.fillStyle = i === 0 ? grad(ctx, r.x, y, rankW, rowH, theme[0], theme[1]) : 'rgba(255,255,255,0.28)';
      ctx.fillText(String(i + 1), r.x, y + rowH * 0.62);
      drawPoster(ctx, imgs[i], r.x + rankW, y, pw, rowH, 14 * r.s, it.name, theme);
      var tx = r.x + rankW + pw + 30 * r.s, tw = r.x + r.w - tx;
      var t = fitLines(ctx, it.name, 800, Math.min(rowH * 0.24, 52 * r.s), 26 * r.s, tw, 2);
      ctx.fillStyle = '#fff';
      ctx.font = font(800, t.size);
      var lineH = t.size * 1.1;
      var blockH = lineH * t.lines.length + 50 * r.s;
      var ty = y + (rowH - blockH) / 2 + t.size;
      t.lines.forEach(function (l, k) { ctx.fillText(l, tx, ty + k * lineH); });
      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.font = font(500, Math.min(rowH * 0.15, 32 * r.s));
      ctx.fillText(ellipsize(ctx, subFn(it), tw), tx, ty + (t.lines.length - 1) * lineH + 48 * r.s);
    });
  }

  function hbars(ctx, r, items, theme) {
    var n = items.length, gap = 30 * r.s;
    var rowH = Math.min((r.h - gap * (n - 1)) / n, 150 * r.s);
    var max = Math.max.apply(null, items.map(function (g) { return g.share; })) || 1;
    items.forEach(function (g, i) {
      var y = r.y + i * (rowH + gap);
      var barH = rowH * 0.42;
      ctx.fillStyle = '#fff';
      ctx.font = font(800, rowH * 0.3);
      ctx.fillText(ellipsize(ctx, g.name, r.w * 0.7), r.x, y + rowH * 0.34);
      var pct = Math.round(g.share * 100) + '%';
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = font(700, rowH * 0.26);
      ctx.fillText(pct, r.x + r.w, y + rowH * 0.34);
      ctx.textAlign = 'left';
      var by = y + rowH * 0.5;
      roundRect(ctx, r.x, by, r.w, barH, barH / 2);
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fill();
      var bw = Math.max(barH, r.w * g.share / max);
      roundRect(ctx, r.x, by, bw, barH, barH / 2);
      ctx.fillStyle = grad(ctx, r.x, by, bw, 0, i === 0 ? theme[0] : rgba(theme[0], 0.75 - i * 0.08), i === 0 ? theme[1] : rgba(theme[1], 0.65 - i * 0.08));
      ctx.fill();
    });
  }

  function columns(ctx, r, values, labels, hi, theme) {
    var n = values.length, gap = r.w * (n > 8 ? 0.022 : 0.04);
    var cw = (r.w - gap * (n - 1)) / n;
    var labelH = 56 * r.s;
    var maxH = r.h - labelH;
    var max = Math.max.apply(null, values) || 1;
    values.forEach(function (v, i) {
      var x = r.x + i * (cw + gap);
      var h = Math.max(cw * 0.5, maxH * v / max);
      var y = r.y + maxH - h;
      roundRect(ctx, x, y, cw, h, Math.min(cw / 2, 22 * r.s));
      ctx.fillStyle = i === hi ? grad(ctx, x, y, 0, h, theme[1], theme[0]) : (v ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)');
      if (i === hi) { ctx.save(); ctx.shadowColor = rgba(theme[0], 0.6); ctx.shadowBlur = 40 * r.s; ctx.fill(); ctx.restore(); } else ctx.fill();
      ctx.fillStyle = i === hi ? '#fff' : 'rgba(255,255,255,0.45)';
      ctx.font = font(i === hi ? 800 : 600, Math.min(cw * 0.55, 30 * r.s));
      ctx.textAlign = 'center';
      ctx.fillText(labels[i], x + cw / 2, r.y + r.h - 10 * r.s);
      ctx.textAlign = 'left';
    });
  }

  // ------------------------------------------------------------------ card definitions
  function buildCards(st, info) {
    var t = st.totals || {};
    var hasAudio = !!(st.audio && st.audio.minutes > 0);
    var we = info.voice === 'we';
    var I = we ? 'We' : 'I', my = we ? 'Our' : 'My';
    var cards = [];
    if (!t.minutes && !hasAudio) return cards;
    var hv = hoursValue(t.minutes || 0);

    if (t.minutes) {
      cards.push({
        id: 'time', title: 'Time watched',
        kicker: we ? 'Together we watched' : 'This year I watched',
        headline: null,
        images: [],
        content: function (ctx, r, imgs, theme, fmt) {
          var sub = plural(t.titles, 'title', 'titles') + ' across ' + plural(t.daysWatched, 'day', 'days');
          if (st.previousYear && st.previousYear.minutes > 0) {
            var pc = st.previousYear.percentChange;
            sub += ' · ' + (pc === 0 ? 'Same as ' : (pc > 0 ? '+' + pc + '% vs ' : pc + '% vs ')) + st.previousYear.year;
          }
          var counts = [
            [num(t.movies), t.movies === 1 ? 'movie' : 'movies'],
            [num(t.episodes), t.episodes === 1 ? 'episode' : 'episodes'],
            [num(t.plays), t.plays === 1 ? 'play' : 'plays']
          ];
          if (fmt === 'story') {
            var y = bigNumber(ctx, r, hv.value, hv.unit, theme, sub);
            chips(ctx, r, y + 60 * r.s, counts, theme);
            // Month by month strip fills the rest of the card.
            var top = y + 60 * r.s + 150 * r.s + 110 * r.s;
            var months = st.months || [];
            if (months.length === 12 && r.y + r.h - top > 220 * r.s) {
              var hi = months.indexOf(Math.max.apply(null, months));
              label(ctx, 'Month by month', r.x, top, 24 * r.s, 'rgba(255,255,255,0.5)');
              columns(ctx, { x: r.x, y: top + 40 * r.s, w: r.w, h: r.y + r.h - top - 40 * r.s, s: r.s },
                months, MONTHS.map(function (m) { return m.charAt(0); }), hi, theme);
            }
          } else {
            bigNumber(ctx, { x: r.x, y: r.y, w: r.w * 0.5, h: r.h, s: r.s }, hv.value, hv.unit, theme, sub);
            var cx = r.x + r.w * 0.55, cw = r.w * 0.45, gap = 16 * r.s;
            chips(ctx, { x: cx, w: cw, s: r.s }, r.y + 10 * r.s, [[num(t.titles), t.titles === 1 ? 'title' : 'titles'], [num(t.daysWatched), t.daysWatched === 1 ? 'day' : 'days']], theme);
            chips(ctx, { x: cx, w: cw, s: r.s }, r.y + 10 * r.s + 150 * r.s + gap, counts.slice(0, 2), theme);
          }
        }
      });
    }

    if (st.topMovies && st.topMovies.length) {
      var mv = st.topMovies.slice(0, 5);
      cards.push({
        id: 'movies', title: 'Top movies',
        kicker: 'Top movies',
        headline: mv.length > 1 ? mv[0].name + ' was ' + (we ? 'our' : 'my') + ' movie of the year' : (we ? 'Our' : 'My') + ' movie of the year: ' + mv[0].name,
        images: mv.map(function (m) { return m.imageId; }),
        content: function (ctx, r, imgs, theme, fmt) {
          var list = fmt === 'wide' ? mv.slice(0, 3) : mv;
          titleRows(ctx, r, list, imgs, theme, function (m) {
            return m.plays > 1 ? 'Watched ' + m.plays + ' times' + (m.year ? ' · ' + m.year : '') : duration(m.minutes) + (m.year ? ' · ' + m.year : '');
          });
        }
      });
    }

    if (st.topShows && st.topShows.length) {
      var sh = st.topShows.slice(0, 5);
      cards.push({
        id: 'shows', title: 'Top shows',
        kicker: 'Top shows',
        headline: we ? 'The shows we could not stop watching' : 'The shows I could not stop watching',
        images: sh.map(function (m) { return m.imageId; }),
        content: function (ctx, r, imgs, theme, fmt) {
          var list = fmt === 'wide' ? sh.slice(0, 3) : sh;
          titleRows(ctx, r, list, imgs, theme, function (m) {
            return plural(m.episodes || m.plays, 'episode', 'episodes') + ' · ' + duration(m.minutes);
          });
        }
      });
    }

    if (st.topGenres && st.topGenres.length) {
      var gs = st.topGenres.slice(0, 5);
      cards.push({
        id: 'genres', title: 'Top genres',
        kicker: 'Top genres',
        headline: gs.length > 1 ? gs[0].name + ' and ' + gs[1].name + ' led the way' : gs[0].name + ' all year long',
        images: [],
        content: function (ctx, r, imgs, theme, fmt) { hbars(ctx, r, fmt === 'wide' ? gs.slice(0, 4) : gs, theme); }
      });
    }

    if (st.busiestMonth) {
      var bm = st.busiestMonth;
      cards.push({
        id: 'months', title: 'Busiest month',
        kicker: 'Busiest month',
        headline: MONTHS[bm.month - 1] + ' was ' + (we ? 'our' : 'my') + ' biggest month with ' + duration(bm.minutes),
        images: [],
        content: function (ctx, r, imgs, theme) {
          columns(ctx, r, st.months, MONTHS.map(function (m) { return m.charAt(0); }), bm.month - 1, theme);
        }
      });
    }

    if (st.bingeDay && st.bingeDay.minutes >= 60) {
      var bd = st.bingeDay;
      var bh = hoursValue(bd.minutes);
      cards.push({
        id: 'binge', title: 'Longest binge',
        kicker: 'Longest binge',
        headline: longDate(bd.date),
        images: (bd.titles || []).slice(0, 3).map(function (m) { return m.imageId; }),
        content: function (ctx, r, imgs, theme, fmt) {
          var list = (bd.titles || []).slice(0, 3);
          var y = bigNumber(ctx, { x: r.x, y: r.y, w: r.w, h: fmt === 'wide' ? r.h * 0.55 : r.h * 0.42, s: r.s }, bh.value, bh.unit + ' in one day', theme, fmt === 'wide' ? null : plural(bd.plays, 'play', 'plays') + ' back to back');
          if (!list.length) return;
          var top = y + (fmt === 'wide' ? 20 : 70) * r.s;
          var h = r.y + r.h - top;
          var gap = 24 * r.s;
          var pw = Math.min((r.w - gap * 2) / 3, h / 1.5 * (fmt === 'wide' ? 1 : 0.78));
          var ph = pw * 1.5;
          list.forEach(function (m, i) {
            var x = r.x + i * (pw + gap);
            drawPoster(ctx, imgs[i], x, top, pw, ph, 18 * r.s, m.name, theme);
            if (fmt !== 'wide') {
              ctx.fillStyle = '#fff';
              ctx.font = font(700, 30 * r.s);
              ctx.fillText(ellipsize(ctx, m.name, pw), x, top + ph + 46 * r.s);
              ctx.fillStyle = 'rgba(255,255,255,0.55)';
              ctx.font = font(500, 26 * r.s);
              ctx.fillText(m.episodes > 1 ? m.episodes + ' episodes' : duration(m.minutes), x, top + ph + 84 * r.s);
            }
          });
        }
      });
    }

    if (st.first) {
      var first = st.first, last = st.last && (st.last.name !== first.name || st.last.date !== first.date) ? st.last : null;
      cards.push({
        id: 'firstlast', title: last ? 'First and latest' : 'First watch',
        kicker: last ? 'First and latest' : 'First watch',
        headline: last ? 'How ' + (we ? 'our' : 'my') + ' year started and where it is now' : 'Where it all started',
        images: [first.imageId, last && last.imageId],
        content: function (ctx, r, imgs, theme, fmt) {
          var items = last ? [[first, 'First', imgs[0]], [last, 'Latest', imgs[1]]] : [[first, 'First', imgs[0]]];
          var gap = 40 * r.s;
          var textH = (fmt === 'wide' ? 90 : 170) * r.s;
          var pw = Math.min((r.w - gap) / 2, (r.h - textH) / 1.5);
          var ph = pw * 1.5;
          var x0 = r.x + (r.w - (pw * items.length + gap * (items.length - 1))) / 2;
          items.forEach(function (it, i) {
            var m = it[0], x = x0 + i * (pw + gap);
            label(ctx, it[1] + ' · ' + shortDate(m.date), x, r.y + 30 * r.s, 24 * r.s, theme[i ? 1 : 0]);
            drawPoster(ctx, it[2], x, r.y + 56 * r.s, pw, ph, 20 * r.s, m.seriesName || m.name, theme);
            ctx.fillStyle = '#fff';
            ctx.font = font(800, (fmt === 'wide' ? 30 : 40) * r.s);
            ctx.fillText(ellipsize(ctx, m.seriesName || m.name, pw), x, r.y + 56 * r.s + ph + 52 * r.s);
            if (fmt !== 'wide' && m.seriesName) {
              ctx.fillStyle = 'rgba(255,255,255,0.55)';
              ctx.font = font(500, 28 * r.s);
              ctx.fillText(ellipsize(ctx, (m.episodeLabel ? m.episodeLabel + ' · ' : '') + m.name, pw), x, r.y + 56 * r.s + ph + 96 * r.s);
            }
          });
        }
      });
    }

    var wd = st.weekdays || [];
    var bestDay = wd.indexOf(Math.max.apply(null, wd));
    if (t.minutes && bestDay >= 0 && t.daysWatched >= 3) {
      cards.push({
        id: 'week', title: 'Watching week',
        kicker: 'Favorite day',
        headline: DAYS[bestDay] + 's were for watching',
        images: [],
        content: function (ctx, r, imgs, theme, fmt) {
          var chartH = fmt === 'wide' ? r.h * 0.62 : r.h * 0.56;
          columns(ctx, { x: r.x, y: r.y, w: r.w, h: chartH, s: r.s }, wd, DAYS.map(function (d) { return d.slice(0, 3); }), bestDay, theme);
          var streak = t.longestStreakDays || 0;
          var items = [[plural(streak, 'day', 'days'), 'longest streak in a row'], [num(t.daysWatched), 'days with something on']];
          if (fmt === 'wide') items = [[plural(streak, 'day', 'days'), 'longest streak']];
          chips(ctx, r, r.y + chartH + 60 * r.s, items, theme);
        }
      });
    }

    var hrs = st.hours || [];
    if (t.minutes && hrs.length === 24 && Math.max.apply(null, hrs) > 0) {
      var ordered = [];
      var totalHrs = 0;
      for (var h = 0; h < 24; h++) {
        var v = hrs[h] || 0;
        ordered.push(v);
        totalHrs += v;
      }

      // 5 time-of-day windows
      var earlyBird = (hrs[5] || 0) + (hrs[6] || 0) + (hrs[7] || 0) + (hrs[8] || 0) + (hrs[9] || 0);
      var lunchBreaker = (hrs[10] || 0) + (hrs[11] || 0) + (hrs[12] || 0) + (hrs[13] || 0);
      var afternoonUnwinder = (hrs[14] || 0) + (hrs[15] || 0) + (hrs[16] || 0) + (hrs[17] || 0);
      var eveningUnwinder = (hrs[18] || 0) + (hrs[19] || 0) + (hrs[20] || 0) + (hrs[21] || 0) + (hrs[22] || 0);
      var vampire = (hrs[23] || 0) + (hrs[0] || 0) + (hrs[1] || 0) + (hrs[2] || 0) + (hrs[3] || 0) + (hrs[4] || 0);
      var buckets = [
        [earlyBird, 'Early Bird'],
        [lunchBreaker, 'Lunch Breaker'],
        [afternoonUnwinder, 'Afternoon Unwinder'],
        [eveningUnwinder, 'Evening Unwinder'],
        [vampire, 'Vampire']
      ].sort(function (a, b) { return b[0] - a[0]; });

      // Shortest contiguous window (wrapping midnight) covering at least 1/3 of watch time
      var target = totalHrs / 3;
      var bestStart = 0, bestLen = 24, bestSum = totalHrs;
      for (var stIdx = 0; stIdx < 24; stIdx++) {
        var acc = 0;
        for (var len = 1; len <= 24; len++) {
          acc += ordered[(stIdx + len - 1) % 24];
          if (acc >= target) {
            if (len < bestLen || (len === bestLen && acc > bestSum)) {
              bestStart = stIdx;
              bestLen = len;
              bestSum = acc;
            }
            break;
          }
        }
      }
      function fmtHour12(h24) {
        var mod = ((h24 % 24) + 24) % 24;
        var suffix = mod < 12 ? ' AM' : ' PM';
        var h12 = mod % 12 || 12;
        return h12 + suffix;
      }
      var peakRange = fmtHour12(bestStart) + ' – ' + fmtHour12(bestStart + bestLen);
      var peakPct = Math.round((bestSum / totalHrs) * 100) + '% of ' + (we ? 'watch time' : 'your watch time');
      var peakIdx = ordered.indexOf(Math.max.apply(null, ordered));

      cards.push({
        id: 'timeofday', title: 'Time of day',
        kicker: 'Watching rhythm',
        headline: buckets[0][1],
        images: [],
        content: function (ctx, r, imgs, theme, fmt) {
          // Peak range chip at the top, above the graph
          chips(ctx, r, r.y, [[peakRange, peakPct]], theme);
          var chipGap = (fmt === 'wide' ? 28 : 48) * r.s;
          var chartY = r.y + 150 * r.s + chipGap;
          var chartH = r.y + r.h - chartY;
          var labelSize = 60 * r.s;
          var labelH = labelSize + 24 * r.s;
          var maxH = Math.max(40 * r.s, chartH - labelH);
          var n = 24, gap = r.w * 0.018;
          var cw = (r.w - gap * (n - 1)) / n;
          var max = Math.max.apply(null, ordered) || 1;
          ordered.forEach(function (val, i) {
            var x = r.x + i * (cw + gap);
            var bh = Math.max(cw * 0.5, maxH * val / max);
            var by = chartY + maxH - bh;
            roundRect(ctx, x, by, cw, bh, Math.min(cw / 2, 22 * r.s));
            var inPeak = ((i - bestStart + 24) % 24) < bestLen;
            ctx.fillStyle = i === peakIdx
              ? grad(ctx, x, by, 0, bh, theme[1], theme[0])
              : (inPeak ? rgba(theme[1], 0.45) : (val ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)'));
            if (i === peakIdx) {
              ctx.save();
              ctx.shadowColor = rgba(theme[0], 0.6);
              ctx.shadowBlur = 40 * r.s;
              ctx.fill();
              ctx.restore();
            } else {
              ctx.fill();
            }
          });

          // Large 12-hour axis labels starting at 12a (no trailing 12a)
          var ticks = [
            [0, '12a'], [4, '4a'], [8, '8a'], [12, '12p'], [16, '4p'], [20, '8p']
          ];
          ctx.font = font(700, labelSize);
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          var ly = chartY + chartH - 8 * r.s;
          ticks.forEach(function (tk) {
            var idx = tk[0];
            var tx = idx === 0 ? r.x : r.x + idx * (cw + gap) + cw / 2;
            ctx.textAlign = idx === 0 ? 'left' : 'center';
            ctx.fillText(tk[1], tx, ly);
          });
          ctx.textAlign = 'left';
        }
      });
    }

    var users = (st.users || []).filter(function (u) { return u.minutes > 0; });
    if (we && users.length >= 2) {
      var top = users.slice(0, 5);
      cards.push({
        id: 'people', title: 'Top viewers',
        kicker: 'Top viewers',
        headline: 'Who watched the most on ' + (info.server || 'this server'),
        images: top.map(function (u) { return u.topImageId; }),
        content: function (ctx, r, imgs, theme, fmt) {
          var list = fmt === 'wide' ? top.slice(0, 4) : top;
          var max = list[0].minutes || 1;
          var gap = 26 * r.s;
          var rowH = Math.min((r.h - gap * (list.length - 1)) / list.length, 230 * r.s);
          list.forEach(function (u, i) {
            var y = r.y + i * (rowH + gap);
            var pw = rowH / 1.5;
            drawPoster(ctx, imgs[i], r.x, y, pw, rowH, 12 * r.s, u.topTitle || u.name, theme);
            var tx = r.x + pw + 28 * r.s, tw = r.w - pw - 28 * r.s;
            ctx.fillStyle = '#fff';
            ctx.font = font(800, rowH * 0.22);
            ctx.fillText(ellipsize(ctx, (i + 1) + '. ' + u.name, tw * 0.62), tx, y + rowH * 0.3);
            ctx.textAlign = 'right';
            ctx.font = font(800, rowH * 0.2);
            ctx.fillStyle = theme[1];
            ctx.fillText(duration(u.minutes).replace(/ min$/, 'm'), tx + tw, y + rowH * 0.3);
            ctx.textAlign = 'left';
            var by = y + rowH * 0.45, bh = rowH * 0.14;
            roundRect(ctx, tx, by, tw, bh, bh / 2);
            ctx.fillStyle = 'rgba(255,255,255,0.07)';
            ctx.fill();
            roundRect(ctx, tx, by, Math.max(bh, tw * u.minutes / max), bh, bh / 2);
            ctx.fillStyle = grad(ctx, tx, by, tw, 0, theme[0], theme[1]);
            ctx.fill();
            if (u.topTitle) {
              ctx.fillStyle = 'rgba(255,255,255,0.55)';
              ctx.font = font(500, rowH * 0.15);
              ctx.fillText(ellipsize(ctx, 'Most watched: ' + u.topTitle, tw), tx, y + rowH * 0.86);
            }
          });
        }
      });
    }

    if (hasAudio) {
      var au = st.audio;
      var ah = hoursValue(au.minutes);
      var tracks = (au.topTracks || []).slice(0, 5);
      cards.push({
        id: 'audio', title: 'Music',
        kicker: we ? 'Together we listened to' : 'This year I listened to',
        headline: ah.value + ' ' + ah.unit + ' of music',
        images: tracks.map(function (tr) { return tr.imageId; }),
        content: function (ctx, r, imgs, theme, fmt) {
          var list = fmt === 'wide' ? tracks.slice(0, 3) : tracks;
          if (list.length) {
            titleRows(ctx, r, list, imgs, theme, function (tr) {
              return plural(tr.plays, 'play', 'plays') + ' · ' + duration(tr.minutes);
            });
          } else {
            chips(ctx, r, r.y, [[num(au.plays), 'plays'], [num(au.tracks), 'tracks']], theme);
          }
        }
      });

      var artists = (au.topArtists || []).slice(0, 5);
      if (artists.length) {
        cards.push({
          id: 'artists', title: 'Top artists',
          kicker: 'Artists & composers',
          headline: artists.length > 1
            ? artists[0].name + ' topped ' + (we ? 'our' : 'my') + ' playlist'
            : 'Most listened: ' + artists[0].name,
          images: artists.map(function (a) { return a.imageId; }),
          content: function (ctx, r, imgs, theme, fmt) {
            var list = fmt === 'wide' ? artists.slice(0, 3) : artists;
            titleRows(ctx, r, list, imgs, theme, function (a) {
              return plural(a.plays, 'play', 'plays') + ' · ' + duration(a.minutes);
            });
          }
        });
      }

      var albums = (au.topAlbums || []).slice(0, 5);
      if (albums.length) {
        cards.push({
          id: 'albums', title: 'Top albums',
          kicker: 'Top albums',
          headline: albums.length > 1
            ? albums[0].name + ' was on repeat'
            : 'Album of the year: ' + albums[0].name,
          images: albums.map(function (a) { return a.imageId; }),
          content: function (ctx, r, imgs, theme, fmt) {
            var list = fmt === 'wide' ? albums.slice(0, 3) : albums;
            titleRows(ctx, r, list, imgs, theme, function (a) {
              return plural(a.plays, 'play', 'plays') + ' · ' + duration(a.minutes);
            });
          }
        });
      }
    }

    // Summary card: the one people post.
    if (t.minutes) {
      var tm = st.topMovies && st.topMovies[0], ts = st.topShows && st.topShows[0], tg = st.topGenres && st.topGenres[0];
      cards.push({
        id: 'summary', title: 'Summary',
        kicker: (we ? 'Our ' : 'My ') + info.year + ' Wrapped',
        headline: null,
        images: [ts && ts.imageId, tm && tm.imageId],
        content: function (ctx, r, imgs, theme, fmt) {
          var y = r.y;
          var posters = [[ts, imgs[0]], [tm, imgs[1]]].filter(function (p) { return p[0]; });
          var cellH = fmt === 'story' ? 190 * r.s : 170 * r.s;
          var area = fmt === 'story' ? { x: r.x, y: r.y, w: r.w, h: Math.min(620 * r.s, r.h - 80 * r.s - 3 * cellH) } : r.side;
          if (area && posters.length) {
            var gap = 30 * r.s, ph = Math.min(area.h, (area.w - gap) / 2 * 1.5), pw = ph / 1.5;
            var total = posters.length * pw + (posters.length - 1) * gap;
            var py = area.y + (area.h - ph) / 2;
            posters.forEach(function (p, i) {
              var x = area.x + (area.w - total) / 2 + i * (pw + gap);
              ctx.save();
              ctx.translate(x + pw / 2, py + ph / 2);
              ctx.rotate((i ? 1 : -1) * (posters.length > 1 ? 0.045 : 0));
              ctx.shadowColor = 'rgba(0,0,0,0.6)';
              ctx.shadowBlur = 50 * r.s;
              drawPoster(ctx, p[1], -pw / 2, -ph / 2, pw, ph, 22 * r.s, p[0].name, theme);
              ctx.restore();
            });
            if (fmt === 'story') y += ph + 80 * r.s;
          }
          var cells = [
            ['Time watched', hv.value + ' ' + hv.unit],
            ['Titles', num(t.titles)],
            ['Top show', ts ? ts.name : 'None yet'],
            ['Top movie', tm ? tm.name : 'None yet'],
            ['Top genre', tg ? tg.name : 'A bit of everything'],
            ['Busiest month', st.busiestMonth ? MONTHS[st.busiestMonth.month - 1] : 'None yet']
          ];
          var cols = 2, gx = 40 * r.s;
          var cw = (r.w - gx) / cols;
          var rows = Math.ceil(cells.length / cols);
          var ch = Math.min((r.y + r.h - y) / rows, cellH);
          cells.forEach(function (c, i) {
            var cx = r.x + (i % cols) * (cw + gx), cy = y + Math.floor(i / cols) * ch;
            label(ctx, c[0], cx, cy + 30 * r.s, 22 * r.s, i < 2 ? theme[1] : 'rgba(255,255,255,0.5)');
            var big = i < 2;
            var size = fitSize(ctx, c[1], 850, (big ? 62 : 46) * r.s, cw);
            var lines = big ? { lines: [c[1]], size: size } : fitLines(ctx, c[1], 800, 46 * r.s, 30 * r.s, cw, 2);
            ctx.fillStyle = big ? grad(ctx, cx, cy, cw, 0, '#ffffff', theme[1]) : '#fff';
            ctx.font = font(big ? 900 : 800, lines.size);
            lines.lines.forEach(function (l, k) { ctx.fillText(l, cx, cy + 30 * r.s + lines.size * 1.15 * (k + 1)); });
          });
        }
      });
    }

    cards.forEach(function (c, i) { c.theme = THEMES[i % THEMES.length]; c.seed = i; });
    return cards;
  }

  // ------------------------------------------------------------------ render
  function render(card, fmt, scale, info) {
    var size = SIZES[fmt];
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(size.w * scale);
    canvas.height = Math.round(size.h * scale);
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.textBaseline = 'alphabetic';
    var W = size.w, H = size.h, theme = card.theme;

    return Promise.all((card.images || []).map(function (id) { return loadImage(id ? info.imageUrl(id) : null); })).then(function (imgs) {
      background(ctx, W, H, theme, card.seed);
      var r, s;
      if (fmt === 'story') {
        s = 1;
        var pad = 80;
        header(ctx, pad, 96, s, info.year, theme, W - pad);
        var y = 330;
        label(ctx, card.kicker, pad, y, 30, theme[1]);
        y += 40;
        if (card.headline) {
          var hl = fitLines(ctx, card.headline, 900, 92, 58, W - pad * 2, 3);
          ctx.fillStyle = '#fff';
          ctx.font = font(900, hl.size);
          hl.lines.forEach(function (l) { y += hl.size * 1.04; ctx.fillText(l, pad - 3, y); });
          y += 80;
        } else {
          y += 60;
        }
        r = { x: pad, y: y, w: W - pad * 2, h: 1700 - y, s: s };
        card.content(ctx, r, imgs, theme, fmt);
        footer(ctx, pad, 1800, s, info, W - pad * 2);
      } else {
        s = 0.58;
        var lx = 56, lw = 470;
        header(ctx, lx, 52, s, info.year, theme, lx + lw);
        var ly = 160;
        label(ctx, card.kicker, lx, ly, 19, theme[1]);
        ly += 22;
        if (card.headline) {
          var wl = fitLines(ctx, card.headline, 900, 54, 32, lw, 4);
          ctx.fillStyle = '#fff';
          ctx.font = font(900, wl.size);
          wl.lines.forEach(function (l) { ly += wl.size * 1.06; ctx.fillText(l, lx - 2, ly); });
        }
        footer(ctx, lx, 540, s, info, lw);
        r = { x: 590, y: 56, w: 556, h: 518, s: s };
        if (!card.headline) {
          // Big number cards use the whole left side for the number.
          r = { x: lx, y: ly + 40, w: 1200 - lx * 2, h: 520 - ly - 60, s: s };
          if (card.id === 'summary') r = { x: lx, y: ly + 46, w: lw, h: 500 - ly - 46, s: s, side: { x: 590, y: 56, w: 556, h: 518 } };
          if (card.id === 'time') r = { x: lx, y: ly + 30, w: 1200 - lx * 2, h: 470 - ly, s: s * 1.25 };
        }
        card.content(ctx, r, imgs, theme, fmt);
      }
      return canvas;
    });
  }

  var fontReady = null;
  function ready() {
    if (!fontReady) {
      fontReady = (document.fonts && document.fonts.load)
        ? Promise.all([document.fonts.load('900 40px Inter'), document.fonts.load('500 40px Inter')]).catch(function () {})
        : Promise.resolve();
    }
    return fontReady;
  }

  function download(canvas, name) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); resolve(); }, 1500);
      }, 'image/png');
    });
  }

  window.WrappedCards = {
    sizes: SIZES,
    build: buildCards,
    render: function (card, fmt, scale, info) { return ready().then(function () { return render(card, fmt, scale, info); }); },
    download: download,
    hoursValue: hoursValue,
    duration: duration,
    months: MONTHS,
    longDate: longDate,
    shortDate: shortDate
  };
})();
