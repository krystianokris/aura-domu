// Weather tab, Sun tile: the next event once as the big time, the other one once below, each with its day
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardWith} from './harness.mjs';
import {makeHass} from './fixtures.mjs';

const card = cardWith(makeHass(),{language:'en'});
const row = (k,v) => `<div><span>${k}</span><b>${v}</b></div>`;
const at = (days,h,m) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h,m,0,0); return d.toISOString(); };
const count = (html,word) => html.split(word).length - 1;

test('after sunset: sunrise is the big time, both marked tomorrow, each shown once', () => {
  const sun = {state:'below_horizon',attrs:{next_rising:at(1,8,25),next_setting:at(1,16,21)}};
  const html = card.sunTile(sun,true,row);
  assert.match(html,/class="big-value">[^<]*8:25/);
  assert.equal(count(html,'Sunrise'),1);
  assert.equal(count(html,'Sunset'),1);
  assert.equal(count(html,'tomorrow'),2);
});

test('by day: sunset today is the big time, next sunrise tomorrow below', () => {
  const sun = {state:'above_horizon',attrs:{next_rising:at(1,8,25),next_setting:at(0,16,22)}};
  const html = card.sunTile(sun,false,row);
  assert.match(html,/class="big-value">[^<]*4:22|class="big-value">[^<]*16:22/);
  assert.match(html,/Sunset today/);
  assert.match(html,/Sunrise<\/span><b>tomorrow /);
});

test('without sun.sun the tile shows a dash and no rows', () => {
  const html = card.sunTile(null,false,row);
  assert.match(html,/class="big-value">—</);
  assert.doesNotMatch(html,/device-rows/);
});

test('day length row: Northern hemisphere growing in winter/spring and shrinking after summer solstice', () => {
  const hass = makeHass({language:'pl'});
  hass.config.latitude = 52.23; // Warsaw
  const pl = cardWith(hass,{});
  const sun = {state:'above_horizon',attrs:{next_rising:at(1,7,45),next_setting:at(0,15,35)}};

  // Jan 2 -> ~7 min longer than shortest day
  const jan = pl.sunTile(sun,false,row,Date.UTC(2027,0,2,12,0));
  assert.match(jan,/Dzień dłuższy od najkrótszego<\/span><b>[5-9] min<\/b>/);

  // Mar 20 -> ~4 h 28 min longer than shortest day
  const mar = pl.sunTile(sun,false,row,Date.UTC(2027,2,20,12,0));
  assert.match(mar,/Dzień dłuższy od najkrótszego<\/span><b>4 godz\. \d+ min<\/b>/);

  // Jul 15 -> shorter than longest day
  const jul = pl.sunTile(sun,false,row,Date.UTC(2027,6,15,12,0));
  assert.match(jul,/Dzień krótszy od najdłuższego<\/span><b>\d+ min<\/b>/);
});

test('day length row: Southern hemisphere flips growing and shrinking seasons', () => {
  const hass = makeHass({language:'en'});
  hass.config.latitude = -33.87; // Sydney
  const en = cardWith(hass,{});
  const sun = {state:'above_horizon',attrs:{next_rising:at(1,6,0),next_setting:at(0,20,0)}};

  // Jan 15 in Sydney (after Dec 21 southern summer solstice) -> shorter than longest day
  const jan = en.sunTile(sun,false,row,Date.UTC(2027,0,15,12,0));
  assert.match(jan,/Shorter than longest day<\/span><b>\d+ min<\/b>/);

  // Jul 15 in Sydney (after Jun 21 southern winter solstice) -> longer than shortest day
  const jul = en.sunTile(sun,false,row,Date.UTC(2027,6,15,12,0));
  assert.match(jul,/Longer than shortest day<\/span><b>\d+ min<\/b>/);
});

test('day length row: hidden without coordinates, at polar latitudes, or right on the solstice (0 min)', () => {
  const sun = {state:'above_horizon',attrs:{next_rising:at(1,7,45),next_setting:at(0,15,35)}};
  // No coordinates
  assert.doesNotMatch(card.sunTile(sun,false,row,Date.UTC(2027,2,20,12,0)),/Longer|Shorter/);

  // Polar latitude (Tromsø 69.65°)
  const polar = makeHass({language:'en'});
  polar.config.latitude = 69.65;
  assert.doesNotMatch(cardWith(polar,{}).sunTile(sun,false,row,Date.UTC(2027,2,20,12,0)),/Longer|Shorter/);

  // Exact solstice in Warsaw (Dec 21 -> 0 min difference)
  const wwa = makeHass({language:'en'});
  wwa.config.latitude = 52.23;
  assert.doesNotMatch(cardWith(wwa,{}).sunTile(sun,false,row,Date.UTC(2027,11,21,12,0)),/Longer|Shorter/);
});
