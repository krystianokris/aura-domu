// Phone Back button with open dialogs, nested dialogs, player, picker, ring, HA transitions, iPhone/WebKit rules
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCard} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function fakeDialog(tag = 'dialog') {
  const listeners = new Map();
  const dlg = {
    tagName: tag.toUpperCase(),
    open: false,
    dataset: {},
    innerHTML: '',
    scrollTop: 0,
    children: [],
    className: '',
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    toggleAttribute(k, v) { if (v) this.attributes[k] = ''; else delete this.attributes[k]; },
    addEventListener(type, fn) { (listeners.get(type) || listeners.set(type, []).get(type)).push(fn); },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (list) listeners.set(type, list.filter(x => x !== fn));
    },
    dispatch(type, extra = {}) {
      const ev = {type, target: dlg, preventDefault() { this.defaultPrevented = true; }, ...extra};
      for (const fn of [...(listeners.get(type) || [])]) fn(ev);
      if (type === 'close' && typeof dlg.onclose === 'function') dlg.onclose(ev);
      return ev;
    },
    showModal() { dlg.open = true; },
    close() {
      if (!dlg.open) return;
      dlg.open = false;
      // Real browsers queue the 'close' event asynchronously on a task.
      setTimeout(() => { if (!dlg.open) dlg.dispatch('close'); }, 0);
    },
    remove() { dlg.removed = true; },
    append(...nodes) { dlg.children.push(...nodes); },
    insertAdjacentHTML() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return dlg;
}

function makeHistory(location, onPopState) {
  const entries = [{state: null, url: `${location.pathname}${location.search || ''}${location.hash || ''}`}];
  let idx = 0;
  let pushDuringPop = 0;
  let inPop = false;
  let goCalls = 0;

  const parseUrl = url => {
    const str = String(url || '');
    if (str.startsWith('#')) return {pathname: location.pathname, search: location.search || '', hash: str};
    const [beforeHash, hashPart] = str.split('#');
    const [pathname, searchPart] = beforeHash.split('?');
    return {
      pathname: pathname || location.pathname,
      search: searchPart ? `?${searchPart}` : '',
      hash: hashPart !== undefined ? `#${hashPart}` : '',
    };
  };
  const applyEntry = () => {
    const p = parseUrl(entries[idx].url);
    location.pathname = p.pathname;
    location.search = p.search;
    location.hash = p.hash;
  };
  const history = {
    get length() { return entries.length; },
    get state() { return entries[idx].state; },
    get index() { return idx; },
    get entries() { return entries.map(e => ({...e})); },
    get pushDuringPop() { return pushDuringPop; },
    get goCalls() { return goCalls; },
    pushState(state, _title, url) {
      if (inPop) pushDuringPop++;
      entries.splice(idx + 1);
      entries.push({state, url: url || `${location.pathname}${location.search || ''}${location.hash || ''}`});
      idx = entries.length - 1;
      applyEntry();
    },
    replaceState(state, _title, url) {
      entries[idx] = {state, url: url || entries[idx].url};
      applyEntry();
    },
    go(delta) {
      goCalls++;
      const next = idx + Number(delta || 0);
      if (next < 0 || next >= entries.length) return;
      idx = next;
      applyEntry();
      const ev = {type: 'popstate', state: entries[idx].state};
      inPop = true;
      try { onPopState(ev); } finally { inPop = false; }
    },
    back() { history.go(-1); },
    forward() { history.go(1); },
  };
  return history;
}

function setup() {
  const k = loadCard();
  k.location.pathname = '/aura-domu/dom';
  k.location.search = '';
  k.location.hash = '';
  const auraDlg = fakeDialog();
  const pickDlg = fakeDialog();
  const ringDlg = fakeDialog();
  const demoDlg = fakeDialog();
  const playerDlgs = [];
  const created = {
    '.aura-dialog': auraDlg,
    '.pick-dialog': pickDlg,
    '.ring-dialog': ringDlg,
    '.demo-dialog': demoDlg,
  };
  const c = new k.AuraDomu();
  const hist = makeHistory(k.location, ev => c.onPop(ev));
  k.run('globalThis.history = undefined');
  Object.assign(k.run('globalThis'), {
    history: hist,
    getComputedStyle: () => ({overflowY: 'visible'}),
    CSS: {escape: s => String(s)},
    dispatchEvent: () => true,
  });
  // Hook document.createElement for dynamic <dialog class="media-player">
  const doc = k.run('document');
  doc.createElement = tag => {
    const el = fakeDialog(tag);
    if (tag === 'dialog') playerDlgs.push(el);
    return el;
  };
  const hass = makeHass({
    areas: [{id: 'salon', name: 'Salon'}, {id: 'kuchnia', name: 'Kuchnia'}],
    entities: [
      {id: 'light.salon_sufit', name: 'Salon sufit', state: 'on', attrs: {brightness: 180}, area: 'salon'},
      {id: 'media_player.salon', name: 'Salon', state: 'playing', attrs: {volume_level: 0.4, supported_features: 1 | 4 | 16 | 128 | 512 | 2048 | 4096 | 131072 | 524288, source_list: ['Radio', 'TV'], source: 'Radio'}, area: 'salon'},
      {id: 'sensor.grid_power', name: 'Sieć moc', state: '320', attrs: {unit_of_measurement: 'W', device_class: 'power'}},
      {id: 'camera.brama', name: 'Brama', state: 'idle', area: 'salon'},
    ],
  });
  c.config = {};
  c._hass = hass;
  c.applyLang();
  c.root = {append() {}, style: {}, scrollIntoView() {}, addEventListener() {}};
  c.shadowRoot = {
    activeElement: null,
    querySelector: sel => created[sel] || null,
    querySelectorAll: () => [],
  };
  c.$ = sel => created[sel] || null;
  c.render = () => {};
  c.queue = () => {};
  c.scrollToCard = () => {};
  c.stopSectionEnter = () => {};
  c.renderEditor = () => {};
  c.renderPlayer = () => {};
  c.renderRing = () => {};
  c.startPrefs = () => {};
  c.startSharedDashboardPrefs = () => {};
  c.popCamFull = () => {};
  c.exitCamFullscreen = () => {};
  c.bellCameraEnd = () => {};
  c.camHoldEnd = () => {};
  c.stopPopPlayer = () => {};
  c.disarm = () => {};
  c.ringAnchor = () => null;
  c.getRootNode = () => null;
  // Mirror the close listeners from mount()
  auraDlg.addEventListener('close', () => {
    if (auraDlg.open) return;
    const pickBack = c.editing?.pickBack;
    c.editing = null;
    c.closePicker();
    c.modalDrop('camfull');
    c.modalDrop('editor-sub');
    c.modalDrop('editor');
    c.pickReturn(pickBack);
  });
  pickDlg.addEventListener('close', () => {
    if (pickDlg.open) return;
    c.picking = null;
    c.modalDrop('picker');
  });
  ringDlg.addEventListener('close', () => {
    if (ringDlg.open) return;
    c.ring = null;
    c.modalDrop('ring');
  });
  demoDlg.addEventListener('close', () => {
    if (!demoDlg.open) c.modalDrop('demo');
  });
  Object.defineProperty(c, 'isConnected', {get: () => true, configurable: true});
  return {c, hist, location: k.location, auraDlg, pickDlg, ringDlg, demoDlg, playerDlgs};
}

test('Back button closes open dialog and keeps current page; second Back leaves page', async () => {
  const {c, hist, auraDlg} = setup();
  c.navigate('rooms');
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);

  c.openEditor({type: 'devpop', id: 'light.salon_sufit'});
  assert.equal(auraDlg.open, true);
  assert.equal(hist.index, 2);

  // First Back closes dialog, page stays on rooms
  hist.back();
  assert.equal(auraDlg.open, false);
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);
  assert.equal(hist.pushDuringPop, 0);

  // Second Back goes back to home
  hist.back();
  assert.equal(c.ui.page, 'home');
  assert.equal(hist.index, 0);
});

test('Closing dialog with X leaves no empty history entry (single Back navigates back)', async () => {
  const {c, hist, auraDlg} = setup();
  c.navigate('rooms');
  assert.equal(hist.index, 1);

  c.openEditor({type: 'devpop', id: 'light.salon_sufit'});
  assert.equal(hist.index, 2);

  c.closeEditor();
  assert.equal(auraDlg.open, false);
  await flushMicrotasks();
  assert.equal(hist.index, 1);
  assert.equal(c.ui.page, 'rooms');

  // Single Back immediately returns to home
  hist.back();
  assert.equal(c.ui.page, 'home');
  assert.equal(hist.index, 0);
});

test('Nested dialogs (editor + picker): Back closes topmost first, then lower, then navigates', async () => {
  const {c, hist, auraDlg, pickDlg} = setup();
  c.navigate('rooms');
  c.openEditor({type: 'entity', id: 'light.salon_sufit'});
  c.openPicker('room', 'light.salon_sufit');
  assert.equal(auraDlg.open, true);
  assert.equal(pickDlg.open, true);
  assert.equal(hist.index, 3);

  // Back #1 closes picker only
  hist.back();
  assert.equal(pickDlg.open, false);
  assert.equal(auraDlg.open, true);
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 2);

  // Back #2 closes editor
  hist.back();
  assert.equal(auraDlg.open, false);
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);

  // Back #3 navigates to home
  hist.back();
  assert.equal(c.ui.page, 'home');
  assert.equal(hist.index, 0);
  assert.equal(hist.pushDuringPop, 0);
});

test('Closing nested dialogs with X cleans both history entries without leaving orphans', async () => {
  const {c, hist, auraDlg, pickDlg} = setup();
  c.navigate('rooms');
  c.openEditor({type: 'entity', id: 'light.salon_sufit'});
  c.openPicker('room', 'light.salon_sufit');
  assert.equal(hist.index, 3);

  // Close picker via X
  c.closePicker();
  await flushMicrotasks();
  assert.equal(pickDlg.open, false);
  assert.equal(auraDlg.open, true);
  assert.equal(hist.index, 2);

  // Close editor via X
  c.closeEditor();
  await flushMicrotasks();
  assert.equal(auraDlg.open, false);
  assert.equal(hist.index, 1);

  // Single Back leaves rooms
  hist.back();
  assert.equal(c.ui.page, 'home');
});

test('Media player + nested picker + library: Back closes top layer first; configure_audio reuses history', async () => {
  const {c, hist, pickDlg} = setup();
  c.navigate('media');
  c.openPlayer('media_player.salon');
  assert.ok(c.player);
  assert.equal(hist.index, 2);

  // Open source picker on top of player
  c.openPicker('player_choice', 'select_source');
  assert.equal(pickDlg.open, true);
  assert.equal(hist.index, 3);

  // Back #1 closes picker, player stays open
  hist.back();
  assert.equal(pickDlg.open, false);
  assert.ok(c.player);
  assert.equal(c.ui.page, 'media');
  assert.equal(hist.index, 2);

  // Open library inside player
  c.player.library = {id: 'media_player.salon', path: [], items: [], mode: 'browse'};
  c.modalPush('player-library');
  assert.equal(hist.index, 3);

  // Back #2 closes library, player stays open
  hist.back();
  assert.equal(c.player.library, null);
  assert.ok(c.player);
  assert.equal(hist.index, 2);

  // Back #3 closes player, page stays on media
  hist.back();
  assert.equal(c.player, null);
  assert.equal(c.ui.page, 'media');
  assert.equal(hist.index, 1);
  assert.equal(hist.pushDuringPop, 0);

  // Reopen player, switch synchronously to audio picker (configure_audio)
  c.openPlayer('media_player.salon');
  assert.equal(hist.index, 2);
  c.closePlayer();
  c.openPicker('lang');
  await flushMicrotasks();
  assert.equal(c.player, null);
  assert.equal(pickDlg.open, true);
  assert.equal(hist.index, 2); // reused slot, no extra entry
  hist.back();
  assert.equal(pickDlg.open, false);
  assert.equal(hist.index, 1);
});

test('Lights sub-window (devpop with back: lights): Back returns to lights list, second Back closes dialog', async () => {
  const {c, hist, auraDlg} = setup();
  c.navigate('rooms');
  c.openEditor({type: 'lights'});
  assert.equal(hist.index, 2);
  c.openEditor({type: 'devpop', id: 'light.salon_sufit', back: 'lights'});
  assert.equal(hist.index, 3);

  hist.back();
  assert.equal(auraDlg.open, true);
  assert.equal(c.editing?.type, 'lights');
  assert.equal(hist.index, 2);

  hist.back();
  assert.equal(auraDlg.open, false);
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);
  assert.equal(hist.pushDuringPop, 0);
});

test('Energy picker -> pencil edit -> Back returns to picker without pushState in popstate (iPhone/WebKit safe)', async () => {
  const {c, hist, auraDlg, pickDlg} = setup();
  c.navigate('settings');
  c.openPicker('energy', 'grid_power');
  assert.equal(pickDlg.open, true);
  assert.equal(hist.index, 2);

  c.pickEdit('sensor.grid_power');
  assert.equal(pickDlg.open, false);
  assert.equal(auraDlg.open, true);
  assert.equal(hist.index, 3);

  // Back #1 closes rename editor and restores energy picker without calling pushState in popstate
  hist.back();
  await flushMicrotasks();
  assert.equal(auraDlg.open, false);
  assert.equal(pickDlg.open, true);
  assert.equal(c.picking?.kind, 'energy');
  assert.equal(hist.index, 2);
  assert.equal(hist.pushDuringPop, 0);

  // Back #2 closes energy picker and stays on settings
  hist.back();
  assert.equal(pickDlg.open, false);
  assert.equal(c.ui.page, 'settings');
  assert.equal(hist.index, 1);
  assert.equal(hist.pushDuringPop, 0);
});

test('Ring menu, demo dialog, camera fullscreen, and mobile bottom menu close on Back', async () => {
  const {c, hist, auraDlg, ringDlg, demoDlg} = setup();
  c.navigate('rooms');

  // Ring menu
  c.roomMenu = () => true;
  c.ringOptions = () => [{key: 'on', cap: 'Włącz', glyph: 'bulb'}];
  c.openRing('light', 'salon');
  assert.equal(ringDlg.open, true);
  hist.back();
  assert.equal(ringDlg.open, false);
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);

  // Demo dialog
  c.config = {demo: true};
  c.devicePopup = () => false;
  c.$ = sel => sel === '.demo-dialog h2' || sel === '.demo-dialog p' ? {textContent: ''} : ({'.aura-dialog': auraDlg, '.demo-dialog': demoDlg}[sel] || null);
  c.details('light.salon_sufit');
  assert.equal(demoDlg.open, true);
  hist.back();
  assert.equal(demoDlg.open, false);
  assert.equal(hist.index, 1);

  // Camera CSS fullscreen (iPhone fallback) inside editor
  auraDlg.querySelector = sel => sel === '[data-part="visual"]' ? {querySelector: () => ({})} : null;
  c.openEditor({type: 'devpop', id: 'camera.brama'});
  c.setCamFull(true);
  assert.equal(c.camFull, true);
  assert.equal(hist.index, 3);
  hist.back();
  assert.equal(c.camFull, false);
  assert.equal(auraDlg.open, true);
  assert.equal(hist.index, 2);
  hist.back();
  assert.equal(auraDlg.open, false);
  assert.equal(hist.index, 1);

  // Mobile bottom nav menu: Back closes menu; selecting a tab replaces menu entry cleanly
  c.setNavOpen(true);
  assert.equal(c.navOpen, true);
  assert.equal(hist.index, 2);
  hist.back();
  assert.equal(c.navOpen, false);
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);

  c.setNavOpen(true);
  assert.equal(hist.index, 2);
  c.setNavOpen(false);
  c.navigate('weather');
  await flushMicrotasks();
  assert.equal(c.ui.page, 'weather');
  assert.equal(hist.index, 2); // replaced nav entry instead of pushing extra one
  hist.back();
  assert.equal(c.ui.page, 'rooms');
  assert.equal(hist.index, 1);
  assert.equal(hist.pushDuringPop, 0);
});

test('HA transitions: ed-ha does not race with HA more-info, openHaPage reuses entry, disconnectedCallback never calls history.go', async () => {
  const {c, hist, auraDlg, location} = setup();
  c.navigate('rooms');

  // 1. ed-ha: closeEditor(true) leaves history alone so HA more-info pushState does not get popped;
  // when HA closes more-info and lands on our stale entry, onPop skips past it cleanly.
  c.openEditor({type: 'devpop', id: 'light.salon_sufit'});
  const goBefore = hist.goCalls;
  c.closeEditor(true);
  // Simulate HA pushing its own more-info history state asynchronously
  hist.pushState({dialog: 'more-info'}, '', '/aura-domu/dom#pokoje');
  await flushMicrotasks();
  assert.equal(hist.goCalls, goBefore, 'ed-ha must not fire history.back() that cancels HA more-info');
  assert.deepEqual(hist.state, {dialog: 'more-info'});
  // User closes HA more-info (Back) -> lands on stale auraModal entry -> onPop skips to #pokoje
  hist.back();
  assert.equal(hist.index, 1);
  assert.equal(c.ui.page, 'rooms');

  // 2. Notices -> openHaPage('/config/updates') reuses closing modal entry
  c.openEditor({type: 'notices'});
  c.closeEditor();
  c.openHaPage('/config/updates');
  await flushMicrotasks();
  assert.equal(location.pathname, '/config/updates');
  assert.equal(hist.index, 2);

  // 3. HA sidebar menu unmounts card while player is open: disconnectedCallback must not touch history
  c.navigate('media');
  c.openPlayer('media_player.salon');
  const goBeforeUnmount = hist.goCalls;
  c.disconnectedCallback();
  await flushMicrotasks();
  assert.equal(hist.goCalls, goBeforeUnmount, 'unmounting via HA menu must not call history.go/back');
});

test('Saving editor is not closed by Back button', () => {
  const {c, hist, auraDlg} = setup();
  c.navigate('calendar');
  c.openEditor({type: 'calevent', saving: true});
  assert.equal(auraDlg.open, true);

  hist.back();
  assert.equal(auraDlg.open, true);
  assert.equal(c.ui.page, 'calendar');
});
