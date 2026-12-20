const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function modules(extra = {}) {
    const window = {};
    const context = { window, Blob, TextDecoder, setTimeout, clearTimeout, ...extra };
    for (const file of ['library-store', 'media-files', 'media-session']) {
        vm.runInNewContext(fs.readFileSync(require.resolve('../src/' + file + '.js'), 'utf8'), context);
    }
    return window.RVPlayer;
}

test('settings and history persist, deduplicate and survive unavailable storage', () => {
    const data = new Map();
    const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
    const { createLibraryStore } = modules();
    const store = createLibraryStore(storage);
    store.saveSettings({ volume: .35, shuffle: true, loop: 1 });
    const track = { file: { name: 'a.mp3', size: 12, lastModified: 1 }, name: 'A' };
    store.record(track);
    store.record(track);
    track.artist = 'Artist';
    store.updateMetadata(track);
    const restored = createLibraryStore(storage);
    assert.equal(restored.settings().volume, .35);
    assert.equal(restored.settings().shuffle, true);
    assert.equal(restored.history().length, 1);
    assert.equal(restored.history()[0].artist, 'Artist');
    restored.clearHistory();
    assert.equal(restored.history().length, 0);
    const privateStore = createLibraryStore({ getItem() { throw Error(); }, setItem() { throw Error(); } });
    privateStore.record(track);
    assert.equal(privateStore.history().length, 1);
});

test('reads ID3v2 text tags without the external tag library', async () => {
    const { extractMetadata } = modules();
    const frames = [['TIT2', 'Song'], ['TPE1', 'Artist'], ['TALB', 'Album']].map(([id, value]) => {
        const text = Buffer.from(value);
        const frame = Buffer.alloc(11 + text.length);
        frame.write(id);
        frame.writeUInt32BE(text.length + 1, 4);
        frame[10] = 3;
        text.copy(frame, 11);
        return frame;
    });
    const body = Buffer.concat(frames);
    const header = Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, (body.length >> 7) & 127, body.length & 127]);
    const file = new Blob([header, body], { type: 'audio/mpeg' });
    file.name = 'test.mp3';
    const metadata = await extractMetadata(file);
    assert.equal(metadata.title, 'Song');
    assert.equal(metadata.artist, 'Artist');
    assert.equal(metadata.album, 'Album');
});

test('media session delegates supported actions and ignores unsupported ones', () => {
    const handlers = {};
    const session = {
        setActionHandler(name, handler) {
            if (name === 'seekto') throw Error('Unsupported');
            handlers[name] = handler;
        },
        setPositionState(value) { this.position = value; }
    };
    const { createMediaSession } = modules({ navigator: { mediaSession: session } });
    let position;
    const api = createMediaSession({
        play() {}, pause() {}, next() {}, previous() {},
        time: () => 20, seek: value => { position = value; }
    });
    handlers.seekbackward({ seekOffset: 5 });
    assert.equal(position, 15);
    api.state(true, true);
    api.position(60, 80);
    assert.equal(session.playbackState, 'playing');
    assert.equal(session.position.position, 60);
});

test('metadata queue limits concurrency and cancels pending files', async () => {
    const { createMetadataQueue } = modules();
    const queue = createMetadataQueue();
    let active = 0;
    let peak = 0;
    const pending = [];
    const files = Array.from({ length: 10 }, (_, index) => ({
        name: index + '.mp3', type: 'audio/mpeg', size: 0,
        slice() {
            return { arrayBuffer() {
                active++;
                peak = Math.max(peak, active);
                return new Promise(resolve => pending.push(() => {
                    active--;
                    resolve(new ArrayBuffer(0));
                }));
            } };
        }
    }));
    const jobs = files.map(file => queue(file));
    queue.cancel(files[8]);
    while (pending.length) {
        pending.splice(0).forEach(resolve => resolve());
        await new Promise(resolve => setImmediate(resolve));
    }
    const results = await Promise.all(jobs);
    assert.equal(peak, 4);
    assert.equal(results[8], null);
});
