// Custom tab entity tile: "Edytuj" button opens editor, and "Zmień encję" preserves chips on the new entity
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

function setup() {
  const hass = makeHass({
    language: 'pl',
    entities: [
      {id: 'script.restart_router', name: 'Restart Routera', state: 'off'},
      {id: 'sensor.temp_old', name: 'Czujnik stary', state: '21', attrs: {device_class: 'temperature', unit_of_measurement: '°C'}},
      {id: 'sensor.temp_new', name: 'Czujnik nowy', state: '22', attrs: {device_class: 'temperature', unit_of_measurement: '°C'}},
      {id: 'sensor.hum', name: 'Wilgotność', state: '48', attrs: {device_class: 'humidity', unit_of_measurement: '%'}},
      {id: 'sensor.bat', name: 'Bateria', state: '80', attrs: {device_class: 'battery', unit_of_measurement: '%'}},
    ],
  });
  const c = cardWith(hass, {});
  c.queue = c.toast = () => {};
  c.setPrefs(p => {
    p.own.own1 = {name: 'Automatyzacja', icon: 'spark', hero: 'none', tiles: {add: ['script.restart_router', 'sensor.temp_old']}};
    p.entities['sensor.temp_old'] = {chips: [{e: 'sensor.hum'}, {e: 'sensor.bat'}, {e: 'sensor.temp_new'}]};
  });
  return c;
}

test('own tab added entity tile shows "Edytuj" (not "Chipy") in tile tools', () => {
  const c = setup();
  c.tabEdit = 'own1';
  const item = {key: 'ent:script.restart_router', label: 'Restart Routera', html: '<article class="entity"></article>', custom: true};
  const bar = c.tileTools('own1', item, 0, 2, ['ent:script.restart_router', 'ent:sensor.temp_old']);
  assert.match(bar, /data-act="edit" data-id="script\.restart_router" data-tab="own1"[^>]*>[\s\S]*Edytuj/);
  assert.doesNotMatch(bar, /Chipy/);
});

test('swapping an added tile entity copies its chips to the new entity without self-chip', () => {
  const c = setup();
  c.editTabTile('own1', 'swap', 'ent:sensor.temp_old', [], 1, {to: 'sensor.temp_new'});
  assert.deepEqual(JSON.parse(JSON.stringify(c.ownTabs().own1.tiles.add)), ['script.restart_router', 'sensor.temp_new']);
  // Chips are copied to sensor.temp_new, excluding self-reference sensor.temp_new
  assert.deepEqual(JSON.parse(JSON.stringify(c.prefs().entities['sensor.temp_new'].chips)), [{e: 'sensor.hum'}, {e: 'sensor.bat'}]);
});

test('swapping to an entity that already has its own chips keeps its existing chips', () => {
  const c = setup();
  c.setPrefs(p => { p.entities['sensor.temp_new'] = {chips: [{e: 'sensor.bat'}]}; });
  c.editTabTile('own1', 'swap', 'ent:sensor.temp_old', [], 1, {to: 'sensor.temp_new'});
  assert.deepEqual(JSON.parse(JSON.stringify(c.prefs().entities['sensor.temp_new'].chips)), [{e: 'sensor.bat'}]);
});
