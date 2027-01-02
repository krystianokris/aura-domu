// Room tile status with garden watering: never shows the card title "Podlewanie" when idle;
// shows the active zone/program when watering and normal room status when idle.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

function garden({on = [], unavailable = false, extraEntities = [], programOn = false, queued = false} = {}) {
  const P = 'rainbird';
  const onSet = new Set(Array.isArray(on) ? on : [on]);
  const entities = [
    ...[1, 2, 3].map(n => ({
      id: `switch.rain_bird_sprinkler_${n}`,
      name: `Rain Bird Sprinkler ${n}`,
      device: `z${n}`,
      platform: P,
      state: unavailable ? 'unavailable' : onSet.has(n) ? 'on' : 'off',
      attrs: {zone: n},
    })),
    {
      id: 'switch.rain_bird_controller_run_pgm_a',
      name: 'Rain Bird Controller Run PGM A',
      device: 'ctl',
      platform: P,
      state: unavailable ? 'unavailable' : programOn ? 'on' : 'off',
    },
    {id: 'binary_sensor.rain_bird_controller_rainsensor', name: 'Rain Bird Controller Rainsensor', device: 'ctl', platform: P, state: 'off'},
    {id: 'number.rain_bird_controller_rain_delay', name: 'Rain Bird Controller Rain delay', device: 'ctl', platform: P, state: '0', attrs: {min: 0, max: 14, step: 1, unit_of_measurement: 'd'}},
    ...extraEntities,
  ];
  if (queued) {
    entities.push({id: 'script.aura_domu_watering_d_ctl', name: 'Aura watering queue', state: 'on', noRegistry: true});
  }
  const hass = makeHass({
    language: 'pl',
    areas: [{id: 'o', name: 'Ogród'}],
    devices: [
      {id: 'ctl', area: 'o', name: 'Rain Bird Controller'},
      ...[1, 2, 3].map(n => ({id: `z${n}`, area: 'o', name: `Rain Bird Sprinkler ${n}`})),
    ],
    entities,
  });
  for (const n of [1, 2, 3]) hass.devices[`z${n}`].via_device_id = 'ctl';
  hass.services = {rainbird: {start_irrigation: {}}};
  return hass;
}

const roomOf = c => c.getModel().rooms.find(r => r.id === 'o');

test('idle watering room does not show the card title "Podlewanie"; shows "Nie podlewa"', () => {
  const c = cardWith(garden());
  const st = c.roomStatus(roomOf(c));
  assert.equal(st.text, 'Nie podlewa');
  assert.doesNotMatch(c.roomTile(roomOf(c)), />Podlewanie</);
});

test('running zone shows its name on the room tile (default and custom name)', () => {
  const c = cardWith(garden({on: [2]}));
  assert.equal(c.roomStatus(roomOf(c)).text, 'Podlewa: Sekcja 2');
  assert.match(c.roomTile(roomOf(c)), /Podlewa: Sekcja 2/);

  const custom = cardWith(garden({on: [1]}));
  custom.setPrefs(p => { p.entities['switch.rain_bird_sprinkler_1'] = {name: 'Trawnik'}; });
  assert.equal(custom.roomStatus(roomOf(custom)).text, 'Podlewa: Trawnik');

  const two = cardWith(garden({on: [1, 2]}));
  assert.equal(two.roomStatus(roomOf(two)).text, 'Podlewa: Sekcja 1 i Sekcja 2');
});

test('running program or queued transition shows watering state; unavailable shows no reading', () => {
  const prog = cardWith(garden({programOn: true}));
  prog.setPrefs(p => { p.ui.watering = {'d:ctl': {programs: ['switch.rain_bird_controller_run_pgm_a'], zones: ['switch.rain_bird_sprinkler_1', 'switch.rain_bird_sprinkler_2', 'switch.rain_bird_sprinkler_3']}}; });
  assert.equal(prog.roomStatus(roomOf(prog)).text, 'Podlewa: Program A');

  const q = cardWith(garden({queued: true}));
  assert.equal(q.roomStatus(roomOf(q)).text, 'Następna sekcja za chwilę');

  const off = cardWith(garden({unavailable: true}));
  assert.equal(off.roomStatus(roomOf(off)).text, 'Brak odczytu');
});

test('room with lights and temperature keeps normal status when idle and appends active watering', () => {
  const extras = [
    {id: 'light.ogrod_sciezka', name: 'Ścieżka', area: 'o', state: 'off'},
    {id: 'sensor.ogrod_temp', name: 'Temperatura ogród', area: 'o', state: '19', attrs: {device_class: 'temperature', unit_of_measurement: '°C'}},
  ];
  const idle = cardWith(garden({extraEntities: extras}));
  assert.equal(idle.roomStatus(roomOf(idle)).text, 'Zgaszone · 19 °C');

  const active = cardWith(garden({on: [1], extraEntities: extras}));
  active.setPrefs(p => { p.entities['switch.rain_bird_sprinkler_1'] = {name: 'Trawnik'}; });
  assert.equal(active.roomStatus(roomOf(active)).text, 'Zgaszone · 19 °C · Podlewa: Trawnik');
});

test('room with watering and another device shows the other device when watering is idle', () => {
  const hass = garden({
    extraEntities: [
      {id: 'lawn_mower.kosiarka', name: 'Kosiarka', area: 'o', state: 'docked'},
    ],
  });
  const c = cardWith(hass);
  const text = c.roomStatus(roomOf(c)).text;
  assert.doesNotMatch(text, /Podlewanie|Nie podlewa/);
  assert.match(text, /Kosiarka/);
});

test('hidden watering controller is left out of the room card status', () => {
  const c = cardWith(garden({on: [1]}));
  c.setPrefs(p => { p.ui.watering = {'d:ctl': {hidden: true}}; });
  assert.doesNotMatch(c.roomStatus(roomOf(c)).text, /Podlewa/);
});
