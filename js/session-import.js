'use strict';

// Parse YouTube metadata without touching the form, network or credentials.
const SessionImport = (() => {
  const clean = text => String(text ?? '').normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ufe0f]/g, '').trim();
  const fold = text => clean(text).toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  function videoId(url) {
    let u;
    try { u = new URL(url); } catch { return ''; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return '';
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname.replace(/\/$/, '');
    let id;
    if (host === 'youtu.be') id = path.slice(1);
    else if (/^(?:(?:m|music|studio)\.)?youtube\.com$|^youtube-nocookie\.com$/.test(host)) {
      id = path === '/watch' ? u.searchParams.get('v')
        : path.match(/^\/(?:embed|shorts|live|v|video)\/([^/]+)(?:\/edit)?$/)?.[1];
    }
    return /^[\w-]{11}$/.test(id || '') ? id : '';
  }

  // Keep the public list small and avoid putting raw unlisted IDs in the index.
  async function videoKey(id) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
    return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
  }

  function mapsUrl(value) {
    if (!value || /\.{3}|…/.test(value)) return '';
    try {
      const u = new URL(value);
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      if (u.hostname === 'maps.app.goo.gl' && u.pathname.length > 1 ||
          u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/') ||
          u.hostname === 'maps.google.com' ||
          /^(www\.)?google\.com$/.test(u.hostname) && /^\/maps(\/|$)/.test(u.pathname)) return value;
    } catch {}
    return '';
  }

  // Fixed-width times sort chronologically and preserve millisecond precision.
  const pad = n => String(n).padStart(2, '0');
  function lapTime(input) {
    const parts = clean(input).replace(/:\s+/, ':').replace(/\s*s$/i, '').match(/^(?:(\d{1,2}):([0-5]\d)|(\d{1,4}))(?:[.,](\d{1,3}))?$/);
    if (!parts) return '';
    const secs = parts[3] ? +parts[3] : +parts[1] * 60 + +parts[2];
    const ms = (parts[4] || '').padEnd(3, '0');
    if (secs >= 6000 || (!secs && !+ms)) return '';
    return pad(Math.floor(secs / 60)) + ':' + pad(secs % 60) + '.' + ms;
  }

  function fastest(laps) {
    let best;
    for (const { lap, time } of laps) {
      const value = lapTime(time);
      if (value && (!best || value < best.time)) best = { lap, time: value };
    }
    return best;
  }

  function chapters(raw) {
    const laps = [];
    let start = '', previous = -1;
    for (const line of clean(raw).split('\n')) {
      const text = line.replace(/[*_🏆]/gu, '').trim();
      if (!/^(?:[\d:]+\s+)?lap\s*#?\s*\d/i.test(text)) continue;
      const m = text.match(/^(?:(?:(\d+):)?(\d{1,2}):([0-5]\d)\s+)?lap\s*#?\s*(\d+)\s*[-–—:]\s*((?:\d{1,2}:\s*)?\d+(?:[.,]\d{1,3})?s?)(?:\s+.*)?$/i);
      if (!m || Number(m[4]) !== laps.length + 1 || !lapTime(m[5])) return { invalid: true, laps: [] };
      if (m[2]) {
        const minutes = Number(m[1] || 0) * 60 + Number(m[2]);
        const seconds = minutes * 60 + Number(m[3]);
        if ((m[1] && +m[2] >= 60) || minutes > 99 || seconds <= previous) return { invalid: true, laps: [] };
        previous = seconds;
        if (!laps.length) start = pad(minutes) + ':' + m[3];
      }
      laps.push({ lap: +m[4], time: lapTime(m[5]) });
    }
    return { laps, start };
  }

  function bulk(raw) {
    const result = chapters(raw);
    if (result.invalid || result.laps.length) return result;
    const times = clean(raw).split('\n').map(s => s.trim()).filter(Boolean)
      .map(s => lapTime(s.replace(/^#?\d+[.)]?\s+/, '')));
    if (!times.length || times.some(t => !t)) return { invalid: true, laps: [] };
    return { laps: times.map((time, i) => ({ lap: i + 1, time })) };
  }

  function matchName(text, names) {
    const haystack = ' ' + fold(text) + ' ';
    const hits = [...new Set(names.filter(Boolean))].filter(name => haystack.includes(' ' + fold(name) + ' '));
    return hits.length === 1 ? hits[0] : '';
  }

  function metadata(title, description, tracks, sessions) {
    title = clean(title);
    const lines = clean(description).split('\n').map(s => s.replace(/\*/g, '').trim());
    const date = title.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
    const validDate = date && !isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
    const named = lines.map(s => s.match(/^driver\s*[:–—-]\s*(.+)$/i)?.[1]).filter(Boolean);
    const drivers = sessions.map(s => s.driver);
    const titleDriver = matchName(title, drivers);
    // Allow a new driver in the channel's "Track - Driver [time] (date)" format.
    const byline = title.split(/\s+[-–—|]\s+/)[1]?.split(/["'“”(\d]/)[0].trim();
    const candidate = named[0] || titleDriver || (date && /^[\p{L}-]+ [\p{L}]\.?$/u.test(byline || '') ? byline : '');
    const driver = matchName(candidate, drivers) || candidate;
    const conflict = named.length > 1 || (titleDriver && fold(titleDriver) !== fold(driver));
    const mapLine = lines.map(s => s.match(/^(.+?)\s+[-–—:]\s+(https?:\/\/\S+)/i))
      .find(m => m && mapsUrl(m[2]));
    const names = tracks.map(t => t.name);
    const inTitle = matchName(title, names);
    const trackLines = lines.filter(s => /^(?:track|circuit)\s*[-:–—]/i.test(s) || /\s[-–—]\s+https:\/\/maps\./i.test(s));
    const inDescription = matchName(trackLines.map(s => s.split('https://')[0]).join(' '), names);
    const track = inTitle && inDescription && inTitle !== inDescription ? '' : inTitle || inDescription;
    const stated = title.match(/\b\d{1,2}:[0-5]\d[.,]\d{1,3}\b/)?.[0];
    return {
      driver: conflict ? '' : driver, session_date: validDate ? date : '', track_name: track,
      maps_link: mapLine && (!inTitle || inTitle === inDescription) ? mapLine[2] : '',
      stated: lapTime(stated), ...chapters(description)
    };
  }

  // Sessions are newest first. A rental kart number is never an engine suggestion.
  function suggestions(name, driver, tracks, sessions) {
    const track = tracks.find(t => fold(t.name) === fold(name));
    if (!track) return {};
    const history = sessions.filter(s => s.track?.name === track.name);
    const engines = history.filter(s => /^\d+(?:[.,]\d+)?\s*(?:ag|hp|kw|cc)$/i.test(s.kart));
    const recent = engines.find(s => s.driver === driver) || engines[0];
    return {
      maps_link: mapsUrl(track.mapsLink) || history.map(s => mapsUrl(s.track.maps_link)).find(Boolean),
      kart: recent?.kart, configs: track.configs
    };
  }

  return { videoId, videoKey, lapTime, fastest, bulk, metadata, suggestions };
})();
if (typeof module !== 'undefined') module.exports = SessionImport;
