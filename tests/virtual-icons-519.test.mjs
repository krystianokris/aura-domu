// #519: virtual devices accept built-in Aura icons, OWN_MDI suggestions, and any typed mdi: icon
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCard} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

function setup() {
  const {AuraDomu, run} = loadCard();
  run('globalThis.CSS = {escape: s => String(s)}');
  const c = new AuraDomu();
  const hass = makeHass({
    language: 'en',
    areas: [{id: 'office', name: 'Office'}],
    entities: [{id: 'sensor.office_temp', name: 'Office temp', state: '22', attrs: {device_class: 'temperature', unit_of_measurement: '°C'}, area: 'office'}],
  });
  hass.connection = {};
  c.config = {};
  c._hass = hass;
  c.applyLang();
  c.prefsConn = hass.connection;
  c.virtualStorageKey = c.virtualDashboardKey();
  c.virtualStorageStatus = 'ready';
  c.virtualRecords = {};
  c.virtualDefinitions = {};
  c.queue = c.toast = () => {};
  const html = {};
  c.setHTML = (sel, val) => { html[sel] = val; };
  c.$ = () => null;
  return {c, html, run, virtual: run('VIRTUAL_DEVICE')};
}

test('#519: virtualIconOk and cleanVirtualDevice accept valid mdi: icons and reject unsafe values', () => {
  const {run} = setup();
  const ok = run('virtualIconOk');
  const clean = run('cleanVirtualDevice');
  assert.equal(ok('device'), true);
  assert.equal(ok('thermo'), true);
  assert.equal(ok('mdi:router-wireless'), true);
  assert.equal(ok('mdi:custom-icon-123'), true);
  assert.equal(ok('mdi:Bad_Upper'), false);
  assert.equal(ok('javascript:alert(1)'), false);
  assert.equal(ok('/local/icon.png'), false);

  const valid = clean({name: 'Router', room: 'office', icon: 'mdi:router-wireless', status: '', rows: [{entity: 'sensor.office_temp', label: ''}]});
  assert.equal(valid?.icon, 'mdi:router-wireless');
  const bad = clean({name: 'Router', room: 'office', icon: 'mdi:bad space', status: '', rows: [{entity: 'sensor.office_temp', label: ''}]});
  assert.equal(bad, null);
});

test('#519: virtual icon picker offers mdi: icons, accepts any typed mdi: name, and renders ha-icon everywhere', () => {
  const {c, html, virtual} = setup();
  const vid = `virtual:${'a'.repeat(32)}`;
  c.editing = {
    type: 'virtual-device',
    scope: c.virtualEditorScope(),
    id: vid,
    draft: {name: 'Router', room: 'office', icon: 'device', status: '', rows: [{entity: 'sensor.office_temp', label: ''}]},
  };
  const pick = c.pickOptions('virtual-device', 'icon');
  assert.ok(pick.options.some(([v]) => v === 'mdi:router-wireless'), 'picker includes OWN_MDI icons');

  // Typing a custom mdi: icon not in OWN_MDI is accepted via choosePicked
  c.picking = {kind: 'virtual-device', id: 'icon', selected: null};
  c.renderEditor = () => {};
  c.choosePicked('mdi:zigbee');
  assert.equal(c.editing.draft.icon, 'mdi:zigbee');

  // Virtual card, editor button, and Settings list all render <ha-icon icon="mdi:zigbee">
  const cardHtml = c.deviceCard({...c.editing.draft, [virtual]: vid});
  assert.match(cardHtml, /<ha-icon icon="mdi:zigbee"><\/ha-icon>/);

  c.virtualDefinitions = {[vid]: c.editing.draft};
  assert.match(c.virtualSettings(), /<ha-icon icon="mdi:zigbee"><\/ha-icon>/);

  c.renderVirtualEditor(c.editing, () => '');
  assert.match(html['.aura-dialog'], /<ha-icon icon="mdi:zigbee"><\/ha-icon>mdi:zigbee/);

  // Re-opening picker shows the currently selected custom mdi: icon in options
  const reopened = c.pickOptions('virtual-device', 'icon');
  assert.ok(reopened.options.some(([v]) => v === 'mdi:zigbee'));
});
