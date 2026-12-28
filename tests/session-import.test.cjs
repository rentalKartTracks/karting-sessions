'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const S = require('../js/session-import.js');
const tracks = require('../sessions/tracks-list.json');
const { sessions } = require('../sessions/sessions-list.json');
const october = require('../sessions/625addf4-c73f-41c7-981d-99fe2cd5c054.json');
const winter = require('../sessions/22e9dca9-9b7a-4d26-94d8-85d18752bb23.json');
const title = '☀️ Plytinės kartodromas - Povilas L. "00:44.849\' (2026-10-04) Full session';
const description = [
  'Driver -  Povilas L.',
  'Fastest lap - "‎00‎:44.849"',
  'Plytinės Kartodromas - https://maps.app.goo.gl/b5yEtkvAZFK9j...',
  'Session date - 2026-10-04',
  '00:00 Intro',
  '00:21 Lap 1 - 00‎:50.196',
  '01:11 Lap 2 - 00‎:45.609',
  '01:57 Lap 3 - 00‎:45.315',
  '02:42 Lap 4 - 00‎:45.724',
  '03:28 Lap 5 - 00‎:46.165',
  '04:14 Lap 6 - 00‎:45.369',
  '04:59 Lap 7 - 00‎:45.252',
  '05:45 Lap 8 - 00‎:48.701',
  '06:33 Lap 9 - 00‎:46.781',
  '07:20 Lap 10 - 00‎:45.869',
  '08:06 Lap 11 - 00‎:47.287',
  '08:53 Lap 12 - 00‎:44.849  🏆'
].join('\n');

test('October onboard chapters reproduce the archived session exactly', () => {
  const result = S.metadata(title, description, tracks, sessions);
  assert.equal(result.driver, october.driver);
  assert.equal(result.session_date, october.session_date);
  assert.equal(result.track_name, october.track.name);
  assert.deepEqual(result.laps, october.laps);
  assert.equal(result.start, october.video_start_time);
  assert.equal(result.maps_link, '');
  assert.deepEqual(S.fastest(result.laps), { lap: 12, time: october.fastest_lap });
});

test('winter title works without a description and never guesses laps, start or layout', () => {
  const result = S.metadata('❄️🌧️ Plytines kartodromas - Kestas C. "01:01.589\' (2026-12-13) Full session', 'Social links', tracks, sessions);
  assert.equal(result.driver, 'Kęstas Č.');
  assert.equal(result.session_date, '2026-12-13');
  assert.equal(result.track_name, winter.track.name);
  assert.equal(result.start, '');
  assert.deepEqual(result.laps, []);
  assert.equal(result.track_config, undefined);
});

test('catalog names round trip, including accents, punctuation and emoji', () => {
  for (const track of tracks) {
    assert.equal(S.metadata('🏁 ' + track.name.toUpperCase() + ' - Povilas L.', '', tracks, sessions).track_name, track.name);
    if (track.mapsLink) assert.equal(S.suggestions(track.name, '', tracks, sessions).maps_link, track.mapsLink);
  }
  for (const ambiguous of ['Kartlandas', 'Speedway vs PITSTOP', 'New Track']) {
    assert.equal(S.metadata(ambiguous, '', tracks, sessions).track_name, '');
  }
});

test('matches labelled drivers, avoids conflicting assignments and rejects impossible dates', () => {
  const parsed = S.metadata('Onboard (2026-02-31)', '𝐃𝐫𝐢𝐯𝐞𝐫: Justas Z.\nTrack: PITSTOP', tracks, sessions);
  assert.equal(parsed.driver, 'Justas Ž.');
  assert.equal(parsed.track_name, 'PITSTOP');
  assert.equal(parsed.session_date, '');
  assert.equal(S.metadata(title, 'Driver - Vaidas R.', tracks, sessions).driver, '');
  assert.equal(S.metadata('New track - Tomas Š. (2026-02-01)', '', tracks, sessions).driver, 'Tomas Š.');
});

test('only suggests previous engine sizes at the same track and reuses a complete Google Maps URL', () => {
  const catalog = [{ name: 'Test' }];
  const history = ['47', '13 Ag', '9 Ag'].map((kart, i) => ({
    kart, driver: i === 1 ? 'A' : 'B', track: { name: 'Test', maps_link: i ? 'https://maps.app.goo.gl/test' : 'https://example.org' }
  }));
  assert.equal(S.suggestions('Test', 'B', catalog, history).kart, '9 Ag');
  assert.equal(S.suggestions('Test', 'C', catalog, history).kart, '13 Ag');
  assert.equal(S.suggestions('Test', 'C', catalog, history).maps_link, history[1].track.maps_link);
  assert.equal(S.suggestions('Test', '', catalog, history.slice(0, 1)).kart, undefined);
  assert.deepEqual(S.suggestions('Unknown', '', catalog, history), {});
});

test('validates numbered chapters as a unit and never takes the intro or best time as a lap', () => {
  const result = S.bulk('00:00 Intro\n*00:00:21 Lap 1 – 50,1\n1:11 Lap 2 - 00: 45.345s 🏆');
  assert.deepEqual(result.laps.map(l => l.time), ['00:50.100', '00:45.345']);
  assert.equal(result.start, '00:21');
  assert.equal(S.bulk('Lap 1 - 51.123\n01:15 Lap 2 - 49.456').start, '');
  for (const text of ['Lap 1 - 42\nLap 1 - 40', 'Lap 2 - 44', 'Lap 1 - 45\nLap 2 - ?', '00:45 Lap 1 - 41\n00:35 Lap 2 - 45', '00:45.12\nbad', '00:00.000', '00:61.111']) {
    assert.equal(S.bulk(text).invalid, true, text);
  }
  assert.deepEqual(S.bulk('1. 60,555\n2 42.1\n00:51.811').laps.map(l => l.time), ['01:00.555','00:42.100','00:51.811']);
});

test('YouTube variants and every indexed session match the same video key as the generator', async () => {
  const id = 'aBC_123-xY0';
  for (const suffix of ['youtu.be/' + id + '?si=test', 'www.youtube.com/watch?list=x&v=' + id + '&t=45', 'studio.youtube.com/video/' + id + '/edit', 'youtube.com/shorts/' + id, 'youtube-nocookie.com/embed/' + id, 'm.youtube.com/live/' + id]) {
    assert.equal(S.videoId('https://' + suffix), id);
  }
  for (const suffix of ['notyoutube.com/watch?v=' + id, 'youtu.be/' + id + 'x', 'youtu.be/123', 'youtube.com@evil.example/watch?v=' + id]) {
    assert.equal(S.videoId('https://' + suffix), '');
  }
  for (const s of sessions) {
    const raw = require('../sessions/' + s.id + '.json');
    const video = S.videoId(raw.video_url);
    assert.equal(!!video, s.has_video, s.id);
    assert.equal(video ? await S.videoKey(video) : null, s.video_key, s.id);
  }
});

// Run the actual admin handlers with isolated controls and simulated network responses.
function form() {
  const fields = {};
  const field = id => fields[id] ||= {
    value: '', textContent: '', handlers: {}, classList: { toggle() {}, add() {}, remove() {} },
    addEventListener(event, cb) { this.handlers[event] = cb; },
    append() {}, appendChild() {}, replaceChildren() {}, reset() { for (const f of Object.values(fields)) f.value = ''; }
  };
  const ctx = vm.createContext({
    SessionImport: S, crypto, URL, AbortSignal, setTimeout, clearTimeout, Option: class {},
    document: { addEventListener() {}, getElementById: field, createElement: () => field('element') },
    window: { addEventListener() {}, scrollTo() {} }, localStorage: { getItem: () => 'test' },
    alert: assert.fail, confirm: () => false,
    fetch: async path => ({ ok: true, json: async () => path.includes('tracks-list') ? tracks : { sessions: [...sessions] } })
  });
  const run = text => vm.runInContext(text, ctx);
  run(fs.readFileSync(require.resolve('../js/admin.js'), 'utf8'));
  const ready = run('setupImport(); archiveReady = loadAllSessions()');
  function input(id, value) { field(id).value = value; field(id).handlers.input(); }
  return { ctx, run, field, ready, input };
}

test('a late response cannot replace a different video or a manual override', async () => {
  const { ctx, field, ready, input } = form();
  await ready;
  let finish;
  ctx.fetch = () => new Promise(resolve => { finish = resolve; });
  input('video_url', winter.video_url);
  const old = ctx.importYouTube();
  const response = snippet => ({ ok: true, json: async () => ({ items: [{ snippet }] }) });
  ctx.fetch = async () => response({ title, description });
  input('video_url', october.video_url);
  const current = ctx.importYouTube();
  input('driver', 'Kęstas Č.');
  field('track_config').value = 'Manual';
  await current;
  finish(response({ title: 'PITSTOP (2025-01-01)' }));
  await old;
  assert.equal(field('session_date').value, october.session_date);
  assert.equal(field('driver').value, 'Kęstas Č.');
  assert.equal(field('kart').value, '9 Ag');
  assert.equal(field('track_config').value, 'Manual');
  assert.equal(field('track_name').value, october.track.name);
  assert.match(field('fastest-lap').textContent, /00:44\.849/);
  ctx.updateLapTime(0, '42.125');
  await ctx.importYouTube();
  assert.match(field('fastest-lap').textContent, /Check video title/);
  assert.equal(ctx.buildSessionData().fastest_lap, '00:42.125');
});

test('duplicates exclude the edited session and cancelling publish sends no request', async () => {
  const { ctx, ready, input, field, run } = form();
  await ready;
  const id = S.videoId(winter.video_url);
  assert.equal((await ctx.duplicateInfo(id, winter.session_id)).matches.length, 0);
  assert.equal((await ctx.duplicateInfo(id, 'new')).matches[0].id, winter.session_id);
  input('video_url', winter.video_url);
  ctx.cancelImport();
  ctx.addLap();
  ctx.updateLapTime(0, '50.0');
  let prompts = 0, requests = 0;
  ctx.confirm = () => { prompts++; return false; };
  ctx.fetch = async () => { requests++; return { ok: false }; };
  await ctx.handlePublish({ preventDefault() {} });
  assert.equal(prompts, 1);
  assert.equal(requests, 0);
  assert.equal(field('publish-btn').disabled, false);
  run('indexReady = false');
  assert.equal((await ctx.duplicateInfo('abcdefghijk', 'new')).incomplete, true);
});

test('title only, paste fallback, edit protection and reset', async () => {
  const { ctx, ready, input, field } = form();
  await ready;
  ctx.localStorage.getItem = () => '';
  ctx.fetch = async () => ({ ok: true, json: async () => ({ title }) });
  input('video_url', october.video_url);
  await ctx.importYouTube();
  assert.equal(field('video_start_time').value, '');
  assert.match(field('import-status').textContent, /Title only/);
  field('desc-text').value = description;
  await ctx.processDescImport();
  assert.equal(ctx.buildSessionData().video_start_time, october.video_start_time);
  assert.equal(ctx.buildSessionData().laps.length, 12);
  ctx.loadIntoForm(winter);
  await ctx.importYouTube();
  assert.equal(ctx.buildSessionData().driver, winter.driver);
  assert.equal(ctx.buildSessionData().fastest_lap, winter.fastest_lap);
  assert.equal(field('track_config').value, 'Winter');
  ctx.clearForm();
  assert.equal(field('fastest-lap').textContent, '');
  assert.equal(field('video-warning').textContent, '');
});

test('pasting details before the URL preserves the timing sheet even if YouTube is unavailable', async () => {
  const { ctx, ready, input, field } = form();
  await ready;
  field('desc-text').value = title + '\n' + description;
  await ctx.processDescImport();
  ctx.fetch = async () => ({ ok: false });
  input('video_url', october.video_url);
  await ctx.importYouTube();
  const data = ctx.buildSessionData();
  assert.equal(data.laps.length, 12);
  assert.equal(data.session_date, october.session_date);
  assert.equal(data.video_start_time, october.video_start_time);
  assert.match(field('import-status').textContent, /Paste details/);
});
