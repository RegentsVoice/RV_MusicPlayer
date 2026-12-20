const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createPlaylistNavigator } = require('../src/playlist-navigation.js');

function createPlayer() {
    const elements = new Map();
    const players = [];
    const revoked = [];
    const timers = [];
    function element() {
        return {
            listeners: {}, children: [], style: {}, dataset: {}, value: 0,
            parentElement: { getBoundingClientRect() { return { width: 300, height: 150 }; } },
            classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
            addEventListener(type, handler) { this.listeners[type] = handler; },
            set innerHTML(value) { this.children = []; },
            appendChild(child) { this.children.push(child); },
            setAttribute() {},
            querySelector() { return { setAttribute() {} }; },
            getContext() { return { setTransform() {}, clearRect() {}, fillRect() {} }; }
        };
    }
    function audio() {
        const player = Object.assign(element(), {
            currentTime: 0, duration: 60, plays: 0, pauses: 0,
            play() { this.plays++; return Promise.resolve(); },
            pause() { this.pauses++; },
            removeAttribute() {}, load() {},
            emit(type) { this.listeners[type]?.(); }
        });
        players.push(player);
        return player;
    }
    const document = {
        documentElement: { dataset: {} },
        querySelector() { return element(); },
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, element());
            return elements.get(id);
        },
        createElement(tag) { return tag === 'audio' ? audio() : element(); },
        querySelectorAll() { return []; },
        addEventListener() {}
    };
    class AudioContext {
        constructor() { this.state = 'running'; this.destination = {}; }
        createAnalyser() { return { connect() {}, disconnect() {}, frequencyBinCount: 256, getByteFrequencyData() {} }; }
        createGain() { return { connect() {}, gain: { value: 1 } }; }
        createMediaElementSource() { return { connect() {}, disconnect() {} }; }
    }
    const context = {
        window: {
            AudioContext, addEventListener() {},
            matchMedia() { return { matches: false, addEventListener() {} }; },
            RVPlayer: { createPlaylistNavigator }
        }, document,
        URL: { createObjectURL: file => 'blob:' + file.name, revokeObjectURL: url => revoked.push(url) },
        setTimeout(fn, delay) { timers.push({ fn, delay }); return timers.length; },
        clearTimeout() {}, setInterval() {}, clearInterval() {}, requestAnimationFrame() { return 1; },
        cancelAnimationFrame() {}, console: { error() {} }
    };
    for (const file of ['audio-player', 'visualizer', 'appearance', 'media-files', 'library-store', 'media-session', 'ui', 'controls']) {
        vm.runInNewContext(fs.readFileSync(require.resolve('../src/' + file + '.js'), 'utf8'), context);
    }
    vm.runInNewContext(fs.readFileSync(require.resolve('../script.js'), 'utf8'), context);
    const get = id => document.getElementById(id);
    const files = ['A', 'B'].map(name => ({
        name, type: 'audio/mpeg',
        arrayBuffer() { throw new Error('Full file read is forbidden'); }
    }));
    return {
        get, players, revoked,
        runImmediate() {
            const ready = timers.filter(timer => timer.delay === 0);
            ready.forEach(timer => { timers.splice(timers.indexOf(timer), 1); timer.fn(); });
        },
        add() { get('fileInput').listeners.change({ target: { files } }); },
        click(id) { get(id).listeners.click(); }
    };
}

test('switching streams releases the old URL and ignores stale events', () => {
    const player = createPlayer();
    player.add();
    const first = player.players[0];
    assert.equal(first.src, 'blob:A');
    player.click('nextBtn');
    const second = player.players[1];
    assert.equal(second.src, 'blob:B');
    assert.deepEqual(player.revoked, ['blob:A']);
    first.emit('error');
    first.emit('ended');
    assert.equal(player.get('trackTitle').textContent, 'B');
    assert.equal(player.players.length, 2);
});

test('metadata enables seeking and pause resumes the same stream', () => {
    const player = createPlayer();
    player.add();
    const audio = player.players[0];
    audio.emit('loadedmetadata');
    player.get('progressBar').value = '50';
    player.get('progressBar').listeners.input({});
    assert.equal(audio.currentTime, 30);
    player.click('playBtn');
    player.click('playBtn');
    assert.equal(audio.plays, 2);
    assert.equal(player.players.length, 1);
});

test('removing the current stream releases it and selects the next track', () => {
    const player = createPlayer();
    player.add();
    // The preview contains the next track. Select it, then remove it.
    player.click('nextBtn');
    const preview = player.get('playlistContainer');
    preview.children.at(-1).children[1].onclick({ stopPropagation() {} });
    assert.deepEqual(player.revoked, ['blob:A', 'blob:B']);
    assert.equal(player.get('trackTitle').textContent, 'A');
    player.players[1].emit('ended');
    assert.equal(player.players.length, 3);
});

test('a damaged stream is reported and skipped once', () => {
    const player = createPlayer();
    player.add();
    player.players[0].error = { code: 3 };
    player.players[0].emit('error');
    player.players[0].emit('error');
    assert.match(player.get('libraryNotice').textContent, /Decoding failed/);
    player.runImmediate();
    assert.equal(player.players.length, 2);
    assert.equal(player.get('trackTitle').textContent, 'B');
});
