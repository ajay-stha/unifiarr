import test from 'node:test';
import assert from 'node:assert/strict';
import { arrClient, mapTitle, isAnime } from './live.mjs';

test('direct adding uses lookup metadata and service-specific monitoring/search options', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init });
    return new Response('{}');
  });
  const raw = { id: 0, path: '/old', tvdbId: 123, title: 'A show', seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }] };
  const options = { profileId: 2, rootFolder: '/tv', monitor: 'all', tags: [5, 7], search: true, seriesType: 'anime' };
  await arrClient('sonarr').add(mapTitle('sonarr', raw), options);
  const series = JSON.parse(calls.at(-1).body);
  assert.equal(calls.at(-1).url, 'api/sonarr/series');
  assert.equal(calls.at(-1).method, 'POST');
  assert.equal(calls.at(-1).headers['x-unifiarr'], '1');
  assert.equal(series.tvdbId, 123);
  assert.equal(series.qualityProfileId, 2);
  assert.equal(series.rootFolderPath, '/tv');
  assert.equal(series.seriesType, 'anime');
  assert.equal(series.seasonFolder, true);
  assert.deepEqual(series.tags, [5, 7]);
  assert.equal(series.monitored, true);
  assert.deepEqual(series.addOptions, { monitor: 'all', searchForMissingEpisodes: true, searchForCutoffUnmetEpisodes: false });
  assert.equal('id' in series || 'path' in series, false, 'new titles must not carry an existing id or path');

  await arrClient('sonarr').add(mapTitle('sonarr', raw), { ...options, monitor: 'none' });
  assert.equal(JSON.parse(calls.at(-1).body).monitored, false);
  assert.deepEqual(JSON.parse(calls.at(-1).body).addOptions, { monitor: 'none', searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false });
  await arrClient('radarr').add(mapTitle('radarr', { tmdbId: 603, title: 'The Matrix' }), { ...options, monitor: 'movieAndCollection', rootFolder: '/movies', search: false });
  const movie = JSON.parse(calls.at(-1).body);
  assert.equal(calls.at(-1).url, 'api/radarr/movie');
  assert.equal(movie.tmdbId, 603);
  assert.equal(movie.minimumAvailability, 'released');
  assert.deepEqual(movie.addOptions, { monitor: 'movieAndCollection', searchForMovie: false });
  assert.equal('seriesType' in movie || 'seasonFolder' in movie, false);

  const title = mapTitle('sonarr', raw);
  assert.throws(() => arrClient('sonarr').add({ ...title, id: 4 }, options), /already in Sonarr/);
  assert.throws(() => arrClient('sonarr').add(title, { ...options, profileId: 0 }), /quality profile/);
  assert.throws(() => arrClient('sonarr').add(title, { ...options, rootFolder: '' }), /root folder/);
  assert.throws(() => arrClient('sonarr').add(title, { ...options, seriesType: 'invalid' }), /series type/);
  assert.throws(() => arrClient('sonarr').add(mapTitle('sonarr', {}), options), /search results/);
  assert.throws(() => arrClient('radarr').add(mapTitle('radarr', { tmdbId: 1 }), options), /monitor option/, 'Sonarr monitor options are not valid for Radarr');
  assert.throws(() => arrClient('sonarr').add(title, { ...options, tags: ['anime'] }), /valid tags/);
  assert.equal(isAnime(mapTitle('sonarr', { genres: ['Drama', 'anime'] })), true);
  assert.equal(isAnime(mapTitle('sonarr', { genres: ['Animation'] })), false);
  assert.equal(calls.length, 3, 'invalid adds never reach the server');
});

test('lookup encodes searches, excludes inaccessible folders, and surfaces upstream add errors', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    urls.push(url);
    if (init.method === 'POST') return new Response('[{"errorMessage":"This movie has already been added"}]', { status: 400 });
    return new Response(JSON.stringify(url.endsWith('rootfolder') ? [{ path: '/movies', accessible: true }, { path: '/offline', accessible: false }] : [{ tmdbId: 603, title: 'The Matrix' }]));
  });
  const client = arrClient('radarr'), [title] = await client.lookup('  A & B  ');
  assert.equal(urls[0], 'api/radarr/movie/lookup?term=A+%26+B');
  assert.equal(title.raw.tmdbId, 603);
  assert.deepEqual((await client.rootFolders()).map(f => f.path), ['/movies']);
  await assert.rejects(client.add(title, { profileId: 1, rootFolder: '/movies', search: true }), /already been added/);
});
