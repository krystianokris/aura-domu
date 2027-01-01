// A tile hidden on the page of a room is left out of the room card and of its buttons for the whole room
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

const light = (id, state) => ({id, name:id, state, attrs:{}});
const home = () => {
  const c = cardWith(makeHass({entities:[light('light.main','off'), light('light.led','on'),
    {id:'cover.a', name:'cover.a', state:'open', attrs:{current_position:100, supported_features:15, device_class:'shutter'}},
    {id:'climate.a', name:'climate.a', state:'heat', attrs:{temperature:21, supported_features:1, hvac_action:'heating'}}]}),
    {rooms:[{id:'salon', name:'Salon', lights:[{entity:'light.main'},{entity:'light.led'}], covers:[{entity:'cover.a'}], climate:[{entity:'climate.a'}]}]});
  c.calls = [];
  c._hass.callService = async (...a) => { c.calls.push(a); };
  return c;
};
const tabs = (c, value) => c.setPrefs(p => { p.ui.tab_tiles = value; });
const room = c => c.getModel().rooms.find(r => r.id === 'salon');
const ids = list => JSON.parse(JSON.stringify(list.map(r => r.id)));

test('a hidden light is not counted, does not light up the card and the bulb leaves it alone', async () => {
  const c = home();
  assert.equal(c.roomStatus(room(c)).on, 1);
  tabs(c, {'room-grid:lights:salon':{hide:['entity:light.led']}});
  assert.deepEqual(ids(c.roomLights(room(c))), ['light.main']);
  assert.match(c.roomStatus(room(c)).text, /^Zgaszone/);
  assert.equal(c.ringOn('light', room(c)), false);
  assert.doesNotMatch(c.roomTile(room(c)), /tile room active/);
  await c.toggleRoom('salon');
  assert.deepEqual(JSON.parse(JSON.stringify(c.calls.map(x => [x[1], x[2].entity_id]))), [['turn_on', ['light.main']]]);
});

test('a light under a hidden header is not counted either', () => {
  const c = home();
  tabs(c, {'room-grid:lights:salon':{sep:[{id:'s1', name:'LED'}], order:['entity:light.main','sep:s1','entity:light.led'], hide:['sep:s1']}});
  assert.deepEqual(ids(c.roomLights(room(c))), ['light.main']);
});

test('hidden blinds and thermostats have no part in the room card', () => {
  const c = home();
  assert.equal(c.ringShades(room(c)).length, 1);
  assert.equal(c.ringClimates(room(c)).length, 1);
  tabs(c, {'room-grid:covers:salon':{hide:['entity:cover.a']}, 'room-grid:climate:salon':{hide:['entity:climate.a']}});
  assert.equal(c.ringShades(room(c)).length, 0);
  assert.equal(c.ringClimates(room(c)).length, 0);
});

test('a room with every tile hidden does not say that there is no reading', () => {
  const c = home();
  tabs(c, {'room-grid:lights:salon':{hide:['entity:light.main','entity:light.led']}, 'room-grid:covers:salon':{hide:['entity:cover.a']}, 'room-grid:climate:salon':{hide:['entity:climate.a']}});
  assert.doesNotMatch(c.roomStatus(room(c)).text, /Brak odczytu|świat|Zgaszone/);
});

test('the lights of the whole home leave it out too: the window with all lights and “Turn all off”', async () => {
  const c = home();
  tabs(c, {'room-grid:lights:salon':{hide:['entity:light.led']}});
  assert.deepEqual(ids(c.homeLights(c.getModel().rows)), ['light.main']);
  assert.doesNotMatch(c.lightsListHTML(), /light\.led/);
  await c.allOff();
  assert.equal(c.calls.length, 0);
});

test('a tile hidden earlier in another section (a socket that is now a light) still counts', () => {
  const c = home();
  tabs(c, {'room-grid:sockets:salon':{hide:['entity:light.led']}});
  assert.equal(c.roomStatus(room(c)).on, 1);
  assert.deepEqual(ids(c.homeLights(c.getModel().rows)).sort(), ['light.led','light.main']);
});
