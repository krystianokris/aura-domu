// a robot in the error state says why: the reason comes from its own attribute or the error sensor of the same device
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

const robot = 'vacuum.robot', error = 'sensor.robot_error', code = 'sensor.robot_error_code', other = 'sensor.printer_error';
function setup({state = 'error', attrs = {}, reason = 'Clean <water> tank is empty', key} = {}) {
  const hass = makeHass({language:'en', entities:[
    {id:robot, state, attrs:{supported_features:8192 + 16, ...attrs}},
    {id:code, state:'107'}, {id:other, state:'Paper jam'}, {id:error, state:reason},
  ]});
  for (const id of [robot,error,code]) hass.entities[id] = {...hass.entities[id], device_id:'d1'};
  hass.entities[other] = {...hass.entities[other], device_id:'d2'};
  if (key) { hass.entities['sensor.robot_blad'] = {entity_id:'sensor.robot_blad', device_id:'d1', translation_key:key}; hass.states['sensor.robot_blad'] = {...hass.states[error], entity_id:'sensor.robot_blad', state:'Brush stuck'}; delete hass.states[error]; delete hass.entities[error]; }
  const c = cardWith(hass, {rooms:[{id:'hall', name:'Hall', devices:[{type:'vacuum', entity:robot}]}]});
  return {c, row:c.row(robot), tile:c.vacuumCard({type:'vacuum', entity:robot})};
}

test('the tile and the window show the reason of the error, as plain text', () => {
  const {c, row, tile} = setup();
  assert.match(tile, /<small class="warn">Clean &lt;water&gt; tank is empty<\/small>/);
  assert.match(c.vacuumParts(row).info, /Clean &lt;water&gt; tank is empty/);
  assert.doesNotMatch(tile, /107|Paper jam/);
});

test('a robot at work or in its dock keeps an old reason to itself', () => {
  for (const state of ['docked','cleaning']) assert.doesNotMatch(setup({state}).tile, /water|warn/);
});

test('no reason, only a code or "no error": the tile stays as it was', () => {
  for (const reason of ['unknown','unavailable','none','no_error','107','']) {
    const {c, row, tile} = setup({reason});
    assert.equal(c.robotProblem(row), '', reason);
    assert.doesNotMatch(tile, /class="warn"/);
  }
});

test('the own attribute of the robot comes first; a sensor with a translated ID is found by its key', () => {
  assert.match(setup({attrs:{error:'Wheel lifted'}}).tile, /Wheel lifted/);
  const {c, row} = setup({key:'vacuum_error'});
  assert.equal(c.robotProblem(row), 'Brush stuck');
});
