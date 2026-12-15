// Etap 5: ustawienia Aura w danych użytkownika HA (wszystkie urządzenia) + kopia w przeglądarce
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCard} from './harness.mjs';
import {makeHass} from './fixtures.mjs';
const plain = x => JSON.parse(JSON.stringify(x));
const tick = ms => new Promise(r=>setTimeout(r, ms));

function setup({fail = false, slow = 0} = {}) {
  const {AuraDomu, storage} = loadCard();
  const card = new AuraDomu();
  Object.defineProperty(card, 'isConnected', {value:true});
  const subs = [], writes = [], toasts = [];
  const hass = makeHass({});
  hass.connection = {subscribeMessage(cb, msg) { subs.push({cb, msg}); return Promise.resolve(()=>{}); }};
  const remote = {value:null};
  hass.callWS = async msg => { if (fail) throw new Error('nope'); if (msg.type === 'frontend/get_user_data') return {value:remote.value}; if (slow) await tick(slow); writes.push(plain(msg)); remote.value = plain(msg.value); return null; };
  card.toast = m => toasts.push(m);
  card.queue = () => {};
  card.config = {};
  card._hass = hass;
  card.startPrefs();
  const push = (type, value) => subs.find(s=>s.msg.type === type).cb({value});
  return {card, subs, writes, toasts, storage, push, remote};
}

// HA may deliver initial data before the unsubscribe handle resolves.
function delayedPrefs() {
  const {AuraDomu, storage} = loadCard();
  const card = new AuraDomu(), subs = [];
  Object.defineProperty(card,'isConnected',{value:true});
  card.config = {rooms:[]};
  card.queue = card.loadEnergyPrefs = () => {};
  const connection = () => ({subscribeMessage(cb,msg) {
    return new Promise((resolve,reject)=>{
      const entry = {cb,msg,reject,closed:0,ready:()=>resolve(()=>{ entry.closed++; })};
      subs.push(entry);
    });
  }});
  card._hass = {...makeHass({}),connection:connection()};
  card.startPrefs();
  return {card,subs,connection,storage};
}

test('preferences: stop and restart on the same connection releases late handles exactly once', async () => {
  const {card,subs} = delayedPrefs();
  card.stopPrefs();
  card.startPrefs();
  card.startPrefs();
  assert.equal(subs.length,4);
  for (const i of [2,3,1,0]) subs[i].ready();
  await tick(0);
  assert.equal(subs.filter(s=>!s.closed).length,2);
  card.stopPrefs();
  card.stopPrefs();
  assert.deepEqual(subs.map(s=>s.closed),[1,1,1,1]);
});

test('preferences: replacing the connection ignores old failures and both stale callbacks', async () => {
  const {card,subs,connection} = delayedPrefs();
  card.hass = {...card._hass,connection:connection()};
  subs[2].cb({value:{entities:{'light.a':{name:'Current'}}}});
  subs[3].cb({value:{entities:{'light.b':{hidden:true}}}});
  subs[2].ready(); subs[3].ready();
  await tick(0);
  subs[0].reject(new Error('old connection'));
  subs[1].ready();
  await tick(0);
  subs[0].cb({value:{}});
  subs[1].cb({value:{}});
  assert.equal(card.store.status,'synced');
  assert.equal(subs[1].closed,1);
  assert.deepEqual(plain(card.prefs().entities),{'light.a':{name:'Current'},'light.b':{hidden:true}});
  card.stopPrefs();
});

test('preferences: same connection, different user never receives the previous account data', async () => {
  const {card,subs,storage} = delayedPrefs();
  card.hass = {...card._hass,user:{id:'u2'}};
  subs[0].cb({value:{entities:{'light.old':{hidden:true}}}});
  subs[1].cb({value:{rooms:{old:{hidden:true}}}});
  subs[0].ready(); subs[1].ready();
  await tick(0);
  assert.equal(storage.has('aura-domu.aura-domu:u2:prefs'),false);
  assert.deepEqual(plain(card.prefs().rooms),{});
  assert.equal(card.store.status,'local');
  subs[2].cb({value:{entities:{'light.new':{name:'New'}}}});
  subs[2].ready(); subs[3].ready();
  await tick(0);
  assert.equal(card.store.status,'synced');
  assert.match(storage.get('aura-domu.aura-domu:u2:prefs'),/light\.new/);
  card.stopPrefs();
});

test('preferences: disconnect and reconnect with the same object ignores queued callbacks', async () => {
  const {card,subs} = delayedPrefs();
  const hass = card._hass;
  subs[0].ready(); subs[1].ready();
  await tick(0);
  card.hass = {...hass,connection:null};
  subs[0].cb({value:{entities:{'light.old':{hidden:true}}}});
  assert.deepEqual(plain(card.prefs().entities),{});
  card.hass = hass;
  assert.equal(subs.length,4);
  subs[2].ready(); subs[3].ready();
  await tick(0);
  assert.deepEqual(subs.map(s=>s.closed),[1,1,0,0]);
  card.stopPrefs();
});

test('preferences: a stopped subscription cannot trigger a pending save or change sync status', async () => {
  const {card,subs} = delayedPrefs();
  let saves = 0;
  card.savePrefs = () => { saves++; };
  card.stopPrefs();
  card.prefsDirty.set('pending',true);
  subs[0].ready(); subs[1].ready();
  await tick(0);
  assert.equal(saves,0);
  assert.equal(card.store.status,'local');
  assert.deepEqual(subs.map(s=>s.closed),[1,1]);
  card.startPrefs();
  subs[2].ready(); subs[3].ready();
  await tick(0);
  assert.equal(saves,1);
  card.stopPrefs();
});

test('preferences: a failed user subscription keeps local data and the active system subscription', async () => {
  const {card,subs} = delayedPrefs();
  subs[0].reject(new Error('offline'));
  subs[1].ready();
  await tick(0);
  subs[0].cb({value:{entities:{'light.old':{hidden:true}}}});
  subs[1].cb({value:{entities:{'light.home':{hidden:true}}}});
  assert.equal(card.store.status,'local');
  assert.deepEqual(plain(card.prefs().entities),{'light.home':{hidden:true}});
  card.stopPrefs();
  assert.equal(subs[1].closed,1);
});

test('subskrypcja danych użytkownika i domu, klucz osobny dla pulpitu', async () => {
  const {card, subs} = setup();
  await tick(0);
  assert.deepEqual(plain(subs.map(s=>s.msg)), [
    {type:'frontend/subscribe_user_data', key:'aura-domu.aura-domu'},
    {type:'frontend/subscribe_system_data', key:'aura-domu.aura-domu'},
    {type:'frontend/subscribe_system_data', key:'aura-domu.virtual-devices:aura-domu'},
  ]);
  assert.equal(card.store.status, 'synced');
});

test('ustawienia domu + użytkownika: przy tej samej encji wygrywa użytkownik, reszta się łączy', () => {
  const {card, push} = setup();
  push('frontend/subscribe_system_data', {v:1, entities:{'light.a':{hidden:true, name:'Dom'}, 'light.b':{hidden:true}}});
  push('frontend/subscribe_user_data', {v:1, entities:{'light.a':{name:'Moja'}}, rooms:{salon:{temperature:'sensor.t'}}});
  const p = plain(card.prefs());
  assert.deepEqual(p.entities, {'light.a':{hidden:true, name:'Moja'}, 'light.b':{hidden:true}});
  assert.deepEqual(p.rooms, {salon:{temperature:'sensor.t'}});
});

test('seria zmian to jeden zapis do HA, od razu kopia w przeglądarce', async () => {
  const {card, writes, storage} = setup();
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  card.setPrefs(p=>{ p.entities['light.b'] = {name:'B'}; });
  assert.equal(writes.length, 0);
  assert.match(storage.get('aura-domu.aura-domu:u1:prefs'), /light\.b/);
  await tick(700);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].type, 'frontend/set_user_data');
  assert.deepEqual(writes[0].value.entities, {'light.a':{hidden:true}, 'light.b':{name:'B'}});
});

test('starsza wersja z HA nie nadpisuje zmiany, która czeka na zapis', async () => {
  const {card, push} = setup();
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  push('frontend/subscribe_user_data', {v:1, entities:{}});
  assert.deepEqual(plain(card.prefs().entities), {'light.a':{hidden:true}});
  await tick(700);
});

test('pierwsze połączenie: ustawienia z przeglądarki trafiają na konto HA', async () => {
  const a = setup();
  a.storage.set('aura-domu.aura-domu:u1:prefs', JSON.stringify({v:1, entities:{'light.x':{hidden:true}}}));
  a.card.store = null;
  a.card.ensureStore();
  a.push('frontend/subscribe_user_data', null);
  await tick(0);
  assert.equal(a.writes.length, 1);
  assert.deepEqual(a.writes[0].value.entities, {'light.x':{hidden:true}});
});

test('błąd zapisu: ustawienia zostają w przeglądarce, użytkownik dostaje komunikat', async () => {
  const {card, toasts, storage} = setup({fail:true});
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  await tick(700);
  assert.equal(card.store.status, 'local');
  assert.equal(toasts.length, 1);
  assert.match(storage.get('aura-domu.aura-domu:u1:prefs'), /light\.a/);
});

test('wczytanie kopii: zła treść odrzucona, dobra zapisana z nieznanymi polami', async () => {
  const {card, writes} = setup();
  assert.equal(card.importPrefs('to nie json'), false);
  assert.equal(card.importPrefs('{"foo":1}'), false);
  assert.equal(card.importPrefs(JSON.stringify({v:1, entities:{'light.a':{hidden:true}}, future:{x:1}})), true);
  await tick(700);
  assert.deepEqual(writes[0].value.future, {x:1});
  assert.deepEqual(writes[0].value.entities, {'light.a':{hidden:true}});
});

// audyt P1-2: zapis nie gubi zmian z innego urządzenia ani zmian zrobionych w trakcie zapisu
test('zmiana z innego urządzenia w międzyczasie zostaje (nakładamy tylko własne zmienione klucze)', async () => {
  const {card, writes, remote} = setup();
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  remote.value = {v:1, entities:{'light.b':{name:'Z telefonu'}}, rooms:{}, cameras:{}, energy:{}};
  await tick(700);
  assert.deepEqual(writes.at(-1).value.entities, {'light.b':{name:'Z telefonu'}, 'light.a':{hidden:true}});
  assert.deepEqual(plain(card.prefs().entities), {'light.b':{name:'Z telefonu'}, 'light.a':{hidden:true}});
});

test('starsza wiadomość z subskrypcji w trakcie zapisu nie nadpisuje nowych ustawień', async () => {
  const {card, push} = setup({slow:150});
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  await tick(650);
  assert.equal(card.prefsSaving, true);
  push('frontend/subscribe_user_data', {v:1, entities:{}});
  assert.deepEqual(plain(card.prefs().entities), {'light.a':{hidden:true}});
  await tick(200);
  assert.equal(card.prefsSaving, false);
});

test('nieudany zapis nie ponawia się w kółko; wraca przy następnej zmianie', async () => {
  const s = setup({fail:true});
  s.card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  await tick(1500);
  assert.equal(s.card.prefsTimer, null);
  assert.equal(s.toasts.length, 1);
  s.card.setPrefs(p=>{ p.entities['light.b'] = {hidden:true}; });
  assert.ok(s.card.prefsTimer);
  clearTimeout(s.card.prefsTimer);
});

test('#145: section order syncs independently of Home, tile settings and other tabs', async () => {
  const a = setup(), b = setup();
  const ui = {home_rooms:['b','a'],tab_tiles:{home:{order:['weather','lights']},media:{hide:['med:x']}}};
  a.remote.value = {v:1,ui};
  a.push('frontend/subscribe_user_data', a.remote.value);
  a.card.moveSection('media','room:b',-1,['room:a','room:b']);
  a.card.moveSection('climate','devices',-1,['rooms','devices']);
  await a.card.savePrefs();
  b.push('frontend/subscribe_user_data', a.remote.value);
  assert.deepEqual(plain(b.card.uiPrefs()), {...ui,sections_media:['room:b','room:a'],sections_climate:['devices','rooms']});
  b.remote.value = a.remote.value;
  b.card.moveSection('media',null,0);
  await b.card.savePrefs();
  a.push('frontend/subscribe_user_data', b.remote.value);
  assert.deepEqual(plain(a.card.uiPrefs()), {...ui,sections_climate:['devices','rooms']});
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok,fail)=>{ resolve = ok; reject = fail; });
  return {promise,resolve,reject};
}

function preferenceSessions(t) {
  const {AuraDomu,storage,location} = loadCard();
  const connection = {subscribeMessage:async()=>()=>{}};
  const session = (id,remote,conn = connection) => {
    const writes = [];
    const hass = {...makeHass({}),user:{id},connection:conn,connected:true,async callWS(message) {
      if (message.type === 'frontend/get_user_data') return {value:remote};
      writes.push(plain(message));
    }};
    return {hass,writes};
  };
  const mount = hass => {
    const card = new AuraDomu();
    Object.defineProperty(card,'isConnected',{value:true});
    card.config = {rooms:[]};
    card.queue = card.toast = card.loadEnergyPrefs = () => {};
    card.hass = hass;
    t.after(()=>{
      card.stopPrefs();
      clearTimeout(card.idleTimer);
      clearTimeout(card.saverTimer);
    });
    return card;
  };
  return {session,mount,storage,location};
}

for (const outcome of ['success','failure']) {
  test(`preference reads completing after an account switch are ignored (${outcome})`, async t => {
    const {session,mount,storage} = preferenceSessions(t);
    const a = session('a',{}), b = session('b',{entities:{'light.b':{hidden:true}}});
    const read = deferred();
    const request = a.hass.callWS;
    a.hass.callWS = message => message.type === 'frontend/get_user_data' ? read.promise : request(message);
    const card = mount(a.hass), oldKey = card.localKey();
    await tick(0);
    card.setPrefs(p=>{ p.entities['light.a'] = {name:'Local A'}; });
    const pending = card.savePrefs();
    card.hass = b.hass;
    card.gotPrefs('user',{entities:{'light.b':{hidden:true}}});
    const newKey = card.localKey();
    if (outcome === 'success') read.resolve({value:{entities:{'light.private':{name:'Remote A'}}}});
    else read.reject(new Error('Read failed'));
    await pending;
    assert.deepEqual(a.writes,[]);
    assert.deepEqual(b.writes,[]);
    assert.deepEqual(plain(card.prefs().entities),{'light.b':{hidden:true}});
    assert.match(storage.get(`${oldKey}:dirty`),/Local A/);
    assert.equal(storage.has(`${newKey}:dirty`),false);
    assert.doesNotMatch(storage.get(`${newKey}:prefs`),/Local A|Remote A/);
  });

  test(`preference writes completing after an account switch are ignored (${outcome})`, async t => {
    const {session,mount,storage} = preferenceSessions(t);
    const a = session('a',{}), b = session('b',{});
    const oldWrite = deferred(), newWrite = deferred();
    for (const [current,completion] of [[a,oldWrite],[b,newWrite]]) {
      const request = current.hass.callWS;
      current.hass.callWS = async message => {
        const result = await request(message);
        return message.type === 'frontend/set_user_data' ? completion.promise : result;
      };
    }
    const card = mount(a.hass), toasts = [];
    card.toast = message => toasts.push(message);
    await tick(0);
    const oldKey = card.localKey();
    card.setPrefs(p=>{ p.entities['light.a'] = {name:'Local A'}; });
    const pending = card.savePrefs();
    await tick(0);
    assert.equal(a.writes.length,1);
    card.hass = b.hass;
    await tick(0);
    card.setPrefs(p=>{ p.entities['light.b'] = {name:'Local B'}; });
    const savingB = card.savePrefs();
    await tick(0);
    assert.deepEqual(b.writes.map(write=>write.value.entities),[{'light.b':{name:'Local B'}}]);
    if (outcome === 'success') oldWrite.resolve();
    else oldWrite.reject(new Error('Write failed'));
    await pending;
    assert.deepEqual(toasts,[]);
    assert.equal(card.prefsSaving,true);
    assert.match(storage.get(`${oldKey}:dirty`),/Local A/);
    assert.match(storage.get(`${card.localKey()}:dirty`),/Local B/);
    newWrite.resolve();
    await savingB;
    assert.equal(storage.has(`${card.localKey()}:dirty`),false);
    assert.deepEqual(plain(card.prefs().entities),{'light.b':{name:'Local B'}});
  });
}

test('reconnecting the same account retries only its pending changes and invalidates the old read', async t => {
  const {session,mount} = preferenceSessions(t);
  const a = session('a',{}), oldRead = deferred();
  const original = a.hass.callWS;
  a.hass.callWS = message => message.type === 'frontend/get_user_data' ? oldRead.promise : original(message);
  const card = mount(a.hass);
  await tick(0);
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  const previous = card.savePrefs();
  card.hass = {...a.hass,connected:false};
  card.setPrefs(p=>{ p.entities['light.b'] = {hidden:true}; });
  const replacement = session('a',{entities:{'light.remote':{name:'Remote'}}},a.hass.connection);
  card.hass = replacement.hass;
  await tick(0);
  oldRead.resolve({value:{entities:{'light.stale':{hidden:true}}}});
  await previous;
  assert.deepEqual(a.writes,[]);
  assert.deepEqual(replacement.writes.map(write=>write.value.entities),[{
    'light.remote':{name:'Remote'},'light.a':{hidden:true},'light.b':{hidden:true}
  }]);
});

test('a dashboard change keeps unsent preferences under the original key on a new card', async t => {
  const {session,mount,storage,location} = preferenceSessions(t);
  const old = session('a',{}), newPage = session('a',{entities:{'light.other':{hidden:true}}},{subscribeMessage:async()=>()=>{}});
  const read = deferred();
  old.hass.callWS = () => read.promise;
  const card = mount(old.hass), initialPath = location.pathname;
  await tick(0);
  card.setPrefs(p=>{ p.entities['light.a'] = {name:'Local'}; });
  const oldKey = card.localKey();
  const pending = card.savePrefs();
  location.pathname = '/other-dashboard/home';
  card.hass = newPage.hass;
  card.gotPrefs('user',{entities:{'light.other':{hidden:true}}});
  read.resolve({value:{}});
  await pending;
  assert.deepEqual(newPage.writes,[]);
  assert.equal(storage.has(`${card.localKey()}:dirty`),false);
  card.stopPrefs();
  location.pathname = initialPath;
  const reopened = session('a',{});
  const newCard = mount(reopened.hass);
  assert.equal(newCard.localKey(),oldKey);
  await tick(0);
  assert.deepEqual(reopened.writes.map(write=>write.value.entities),[{'light.a':{name:'Local'}}]);
});

test('verification started by the previous account cannot change the active account or schedule a retry', async t => {
  const {session,mount,storage} = preferenceSessions(t);
  const a = session('a',{}), b = session('b',{});
  const card = mount(a.hass);
  await tick(0);
  card.setPrefs(p=>{ p.entities['light.a'] = {hidden:true}; });
  await card.savePrefs();
  const read = deferred();
  a.hass.callWS = () => read.promise;
  const verification = card.verifyWrite();
  card.hass = b.hass;
  read.resolve({value:{}});
  await verification;
  assert.deepEqual(b.writes,[]);
  assert.equal(card.prefsTimer,null);
  assert.equal(storage.has(`${card.localKey()}:dirty`),false);
  assert.deepEqual(plain(card.prefs().entities),{});
});

test('reopening a card retains a pending account backup replacement while screen data stays local', async t => {
  const {session,mount,storage} = preferenceSessions(t);
  const a = session('a',{}), b = session('b',{});
  const initial = mount(a.hass);
  await tick(0);
  assert.equal(initial.importPrefs(JSON.stringify({v:1,entities:{'light.a':{hidden:true}},screen:{'calendar-view':'month'}})),true);
  const key = initial.localKey();
  initial.stopPrefs();
  const other = mount(b.hass);
  await tick(0);
  assert.deepEqual(b.writes,[]);
  assert.deepEqual(plain(other.prefs().entities),{});
  assert.equal(storage.get('aura-domu:calendar-view'),'month');
  const reopened = session('a',{entities:{'light.previous':{hidden:true}}});
  const card = mount(reopened.hass);
  card.gotPrefs('user',{entities:{'light.previous':{hidden:true}}});
  await card.savePrefs();
  assert.deepEqual(reopened.writes.map(write=>write.value.entities),[{'light.a':{hidden:true}}]);
  assert.equal(reopened.writes[0].value.screen,undefined);
  assert.equal(storage.has(`${key}:replace`),false);
});

test('preferences stay local without an identified account', async t => {
  const {session,mount,storage} = preferenceSessions(t);
  const anonymous = session(undefined,{}), identified = session('a',{});
  const card = mount(anonymous.hass), anonymousKey = card.localKey();
  await tick(0);
  card.setPrefs(p=>{ p.entities['light.local'] = {hidden:true}; });
  await card.savePrefs();
  assert.deepEqual(anonymous.writes,[]);
  assert.match(storage.get(`${anonymousKey}:dirty`),/light\.local/);
  card.hass = identified.hass;
  await tick(0);
  assert.deepEqual(identified.writes,[]);
  assert.deepEqual(plain(card.prefs().entities),{});
});
