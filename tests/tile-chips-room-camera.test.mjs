// Ikony chipów z device_class / własnej ikony, ukrycie nazwy tego samego pokoju na dodanym kafelku, podgląd kamery w customEntityTile
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith, loadCard} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

const makeCard = () => {
  const hass = makeHass({
    areas: [
      {id: 'tosia', name: 'Sypialnia Tosia'},
      {id: 'salon', name: 'Salon'},
    ],
    entities: [
      {id: 'sensor.temp_tosia', name: 'Termometr Ślimak', state: '23', area: 'tosia', attrs: {device_class: 'temperature', unit_of_measurement: '°C'}},
      {id: 'sensor.hum_tosia', name: 'Wilgotność', state: '74.5', area: 'tosia', attrs: {device_class: 'humidity', unit_of_measurement: '%'}},
      {id: 'sensor.bat_tosia', name: 'Bateria', state: '44', area: 'tosia', attrs: {device_class: 'battery', unit_of_measurement: '%'}},
      {id: 'sensor.temp_salon', name: 'Termometr Salon', state: '21', area: 'salon', attrs: {device_class: 'temperature', unit_of_measurement: '°C'}},
      {id: 'camera.tosia', name: 'Kamera', state: 'idle', area: 'tosia', attrs: {entity_picture: '/api/camera_proxy/camera.tosia?token=abc'}},
    ],
  });
  const k = loadCard();
  const c = new k.AuraDomu();
  c.config = {};
  c._hass = hass;
  c.applyLang();
  c.queue = () => {};
  return {c, run: k.run};
};

test('chipy czujników używają ikon z device_class i własnej ikony encji zamiast jednej ogólnej ikony', () => {
  const {c, run} = makeCard();
  const waterSvg = run(`icon('water')`);
  const batterySvg = run(`icon('battery')`);
  const sensorSvg = run(`icon('sensor')`);
  assert.notEqual(waterSvg, batterySvg);
  assert.notEqual(waterSvg, sensorSvg);

  c.editEntity('sensor.temp_tosia', o => {
    o.chips = [{e: 'sensor.hum_tosia'}, {e: 'sensor.bat_tosia'}];
  });
  const html = c.customEntityTile('sensor.temp_tosia');
  assert.ok(html.includes(waterSvg), 'chip wilgotności ma ikonę kropli');
  assert.ok(html.includes(batterySvg), 'chip baterii ma ikonę baterii');

  // własna ikona na encji chipa wygrywa z domyślną
  c.editEntity('sensor.bat_tosia', o => { o.icon = 'mdi:router-wireless'; });
  const customHtml = c.customEntityTile('sensor.temp_tosia');
  assert.match(customHtml, /ha-icon icon="mdi:router-wireless"/);
  clearTimeout(c.prefsTimer);
});

test('kafelek dodany w pokoju ukrywa nazwę tego samego pokoju, ale zachowuje nazwę innego pokoju', () => {
  const {c} = makeCard();
  c.editTabTile('room:tosia', 'add', 'sensor.temp_tosia');
  c.editTabTile('room:tosia', 'add', 'sensor.temp_salon');
  const {visible} = c.resolveTabGroup('room:tosia', [], {includeAdd: true});
  const same = visible.find(x => x.key === 'ent:sensor.temp_tosia');
  const other = visible.find(x => x.key === 'ent:sensor.temp_salon');
  assert.ok(same && other);
  assert.doesNotMatch(same.html, /<small>Sypialnia Tosia<\/small>/);
  assert.match(other.html, /<small>Salon<\/small>/);

  // na innej zakładce (np. Dom) nazwa pokoju nadal się pokazuje
  c.editTabTile('home', 'add', 'sensor.temp_tosia');
  const homeItem = c.resolveTabGroup('home', [], {includeAdd: true}).visible.find(x => x.key === 'ent:sensor.temp_tosia');
  assert.match(homeItem.html, /<small>Sypialnia Tosia<\/small>/);
  clearTimeout(c.prefsTimer);
});

test('kamera dodana przez „+ Dodaj kafelek” poza Domem renderuje kafelek kamery z podglądem', () => {
  const {c} = makeCard();
  c.editTabTile('room:tosia', 'add', 'camera.tosia');
  const item = c.resolveTabGroup('room:tosia', [], {includeAdd: true}).visible.find(x => x.key === 'ent:camera.tosia');
  assert.ok(item);
  assert.match(item.html, /class="tile cam"/);
  assert.match(item.html, /<img src="\/api\/camera_proxy\/camera\.tosia\?token=abc/);
  clearTimeout(c.prefsTimer);
});
