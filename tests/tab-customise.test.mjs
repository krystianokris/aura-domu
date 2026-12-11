import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

const plain = v => JSON.parse(JSON.stringify(v));
const home = () => makeHass({
  areas:[{id:'salon', name:'Salon'}, {id:'sypialnia', name:'Sypialnia'}],
  entities:[
    {id:'light.salon', name:'Lampa salon', area:'salon', state:'on'},
    {id:'climate.salon', name:'Termostat salon', area:'salon', state:'heat', attrs:{current_temperature:21.5, temperature:22}},
    {id:'climate.sypialnia', name:'Termostat sypialnia', area:'sypialnia', state:'heat', attrs:{current_temperature:19.5, temperature:20}},
    {id:'sensor.co2_salon', name:'CO2 salon', area:'salon', state:'620', attrs:{unit_of_measurement:'ppm'}},
    {id:'switch.fontanna', name:'Fontanna', area:'salon', state:'off'},
    {id:'sensor.ogrod_wilg', name:'Wilgotność ogród', state:'58', attrs:{unit_of_measurement:'%'}},
    {id:'calendar.dom', name:'Kalendarz domowy', state:'off'},
  ],
});

const card = (cfg = {}) => {
  const c = cardWith(home(), {
    rooms:[
      {id:'salon', name:'Salon', lights:['light.salon'], climate:['climate.salon']},
      {id:'sypialnia', name:'Sypialnia', climate:['climate.sypialnia']},
    ],
    ...cfg,
  });
  c.queue = () => {};
  return c;
};

test('Dom „Dostosuj”: ukrywanie, przywracanie i kolejność kart zapisane w koncie HA', () => {
  const c = card();
  const k = c.dayKey(Date.now() + 864e5);
  c.calFor = `calendar.dom|${c.calDays()}`;
  c.calEvents = [{summary:'Spotkanie', start:{date:k}, end:{date:k}, cal:{entity:'calendar.dom'}}];
  const m = c.getModel();
  c.tabEdit = 'home';
  const editHtml = c.overview(m.rows, m.rooms);
  assert.match(editHtml, /tile-edit-item/);
  assert.match(editHtml, /data-act="tab-tile-hide" data-tab="home" data-val="lights"/);

  c.editTabTile('home', 'hide', 'lights');
  assert.deepEqual(plain(c.uiPrefs().tab_tiles.home.hide), ['lights']);
  const afterHide = c.overview(m.rows, m.rooms);
  assert.doesNotMatch(afterHide, /data-card="lights"/);
  assert.ok(c.homeHidden.some(x => x.key === 'lights'));

  // ukryta domyślnie karta Kalendarz dostępna do pokazania w „Dostosuj”
  assert.ok(c.homeHidden.some(x => x.key === 'calendar'));
  c.editTabTile('home', 'show', 'calendar');
  assert.match(c.overview(m.rows, m.rooms), /data-card="calendar"/);

  // przesunięcie kart strzałkami w obrębie widocznych pozycji
  const keys = [...c.overview(m.rows, m.rooms).matchAll(/data-act="tab-tile-up"[^>]*data-val="([^"]+)"/g)].map(x => x[1]);
  assert.ok(keys.length >= 3);
  c.editTabTile('home', 'down', keys[0], keys);
  const moved = [...c.overview(m.rows, m.rooms).matchAll(/data-act="tab-tile-up"[^>]*data-val="([^"]+)"/g)].map(x => x[1]);
  assert.equal(moved[0], keys[1]);
  assert.equal(moved[1], keys[0]);

  c.editTabTile('home', 'reset');
  assert.equal(c.uiPrefs().tab_tiles, undefined);
});

test('Dom „Dostosuj”: „+ Dodaj kafelek” z wyszukiwarką dodaje encję i usuwa po kliknięciu Usuń', () => {
  const c = card();
  const pick = c.pickOptions('tab_add', 'home');
  assert.equal(pick.search, true);
  assert.ok(pick.options.some(([id]) => id === 'sensor.co2_salon'));
  assert.ok(pick.options.some(([id]) => id === 'switch.fontanna'));

  c.picking = {kind:'tab_add', id:'home', selected:null};
  c.closePicker = () => {};
  c.choosePicked('sensor.co2_salon');
  c.picking = {kind:'tab_add', id:'home', selected:null};
  c.choosePicked('switch.fontanna');
  assert.deepEqual(plain(c.uiPrefs().tab_tiles.home.add), ['sensor.co2_salon', 'switch.fontanna']);
  // już dodane encje nie dublują się na liście wyboru
  assert.ok(!c.pickOptions('tab_add', 'home').options.some(([id]) => id === 'sensor.co2_salon'));

  const m = c.getModel();
  const out = c.overview(m.rows, m.rooms);
  assert.match(out, /data-entity="sensor\.co2_salon"[\s\S]*CO2 salon[\s\S]*620/);
  assert.match(out, /data-entity="switch\.fontanna"[\s\S]*data-act="toggle"/);

  c.editTabTile('home', 'hide', 'ent:sensor.co2_salon');
  assert.deepEqual(plain(c.uiPrefs().tab_tiles.home.add), ['switch.fontanna']);
});

test('Klimat „Dostosuj”: ukrywanie pokoju i termostatu, kolejność, dodanie własnego czujnika', () => {
  const c = card();
  const html = {};
  c.setHTML = (sel, v) => { html[sel] = v; };
  c.renderPageScene = () => {};
  const m = c.getModel();

  c.tabEdit = 'climate';
  c.renderClimate(m.rooms);
  assert.match(html['#climate-body'], /data-act="tab-add" data-val="climate"/);
  assert.match(html['#climate-body'], /data-act="tab-tile-hide" data-tab="climate" data-val="room:salon"/);
  assert.match(html['#climate-body'], /data-act="tab-tile-hide" data-tab="climate" data-val="clim:climate\.salon"/);

  c.editTabTile('climate', 'hide', 'room:salon');
  c.editTabTile('climate', 'add', 'sensor.ogrod_wilg');
  c.renderClimate(m.rooms);
  assert.doesNotMatch(html['#climate-body'], /data-room="salon"/);
  assert.match(html['#climate-body'], /data-act="tab-tile-show" data-tab="climate" data-val="room:salon"/);
  assert.match(html['#climate-body'], /data-entity="sensor\.ogrod_wilg"[\s\S]*Wilgotność ogród/);

  // kolejność w grupie termostatów/dodanych kafelków działa bez mieszania z pokojami
  const grp = ['clim:climate.salon', 'clim:climate.sypialnia', 'ent:sensor.ogrod_wilg'];
  c.editTabTile('climate', 'up', 'ent:sensor.ogrod_wilg', grp);
  assert.deepEqual(plain(c.uiPrefs().tab_tiles.climate.order), ['clim:climate.salon', 'ent:sensor.ogrod_wilg', 'clim:climate.sypialnia']);
});

test('tryb „Dostosuj” na zakładce blokuje polecenia do urządzeń i kliknięcia kafelka', async () => {
  const c = card();
  const calls = [];
  c._hass.callService = async (...a) => { calls.push(a); };
  c.ui.page = 'home';
  c.tabEdit = 'home';
  assert.equal(await c.call('switch.fontanna', 'switch', 'turn_on', {entity_id:'switch.fontanna'}, 'err'), false);
  assert.equal(calls.length, 0);

  let opened = false;
  c.openGroup = () => { opened = true; };
  const slot = {dataset:{card:'lights'}, closest: sel => sel === '.tile-edit-item' ? slot : sel === '.tile-edit-bar' ? null : null};
  let prevented = false;
  c.click({target:slot, preventDefault(){ prevented = true; }, stopPropagation(){}});
  assert.equal(prevented, true);
  assert.equal(opened, false);
});

test('prefs: czyszczenie tab_tiles odrzuca nieznane zakładki i błędne encje', () => {
  const c = card();
  c.setPrefs(q => {
    q.ui.tab_tiles = {
      home: {hide:['lights'], add:['sensor.ok', 'zly wpis']},
      nieznana: {hide:['x']},
    };
  });
  assert.deepEqual(plain(c.uiPrefs().tab_tiles), {home:{hide:['lights'], add:['sensor.ok']}});
});
