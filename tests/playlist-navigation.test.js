const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlaylistNavigator } = require('../src/playlist-navigation.js');

test('ordered playback stops at the end unless repeat all is enabled', () => {
    const navigation = createPlaylistNavigator();
    const tracks = [{}, {}, {}];
    assert.equal(navigation.next([], -1, false, false), -1);
    assert.equal(navigation.next(tracks, 0, false, false), 1);
    assert.equal(navigation.next(tracks, 2, false, false), -1);
    assert.equal(navigation.next(tracks, 2, false, true), 0);
});

test('shuffle visits each track once and stops or starts a new cycle', () => {
    const navigation = createPlaylistNavigator(() => 0);
    const tracks = [{}, {}, {}];
    assert.equal(navigation.next(tracks, 0, true, false), 1);
    assert.equal(navigation.next(tracks, 1, true, false), 2);
    assert.equal(navigation.next(tracks, 2, true, false), -1);
    assert.equal(navigation.next(tracks, 2, true, true), 0);
    assert.equal(navigation.next(tracks, 0, true, true), 1);
});

test('single-track shuffle and reset handle repeat modes', () => {
    const navigation = createPlaylistNavigator(() => 0);
    const tracks = [{}];
    assert.equal(navigation.next(tracks, 0, true, false), -1);
    assert.equal(navigation.next(tracks, 0, true, true), 0);
    navigation.reset();
    assert.equal(navigation.next([...tracks, {}], 0, true, false), 1);
});
