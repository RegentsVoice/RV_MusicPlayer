// Run with EDGE_PATH set to the Microsoft Edge executable if it is elsewhere.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const debug = message => { if (process.env.SMOKE_DEBUG) console.log(message); };

async function main() {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'rv-player-edge-'));
    debug('Created browser profile');
    const server = http.createServer(async (req, res) => {
        try {
            const name = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
            if (!['index.html', 'script.js', 'src/playlist-navigation.js', 'words.js', 'bgWords.js', 'style.css',
                'css/desktop.css', 'css/mobile.css',
                'vendor/jsmediatags/jsmediatags.min.js',
                'src/audio-player.js', 'src/visualizer.js', 'src/media-files.js', 'src/ui.js', 'src/controls.js',
                'src/library-store.js', 'src/media-session.js', 'src/appearance.js'].includes(name)) {
                res.writeHead(404).end();
                return;
            }
            let content = await fs.readFile(path.join(root, name), 'utf8');
            if (name === 'index.html') {
                content = content.replace(/<script src="https:[^"]+"><\/script>/, '');
            }
            res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
            res.end(content);
        } catch {
            res.writeHead(500).end();
        }
    });
    let browser;
    let socket;
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        debug('Started local server');
        browser = spawn(edge, [
            '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
            '--remote-debugging-port=0', '--autoplay-policy=no-user-gesture-required',
            '--user-data-dir=' + profile, 'about:blank'
        ], { windowsHide: true, stdio: 'ignore' });
        let spawnError;
        browser.on('error', err => { spawnError = err; });
        let port;
        for (let i = 0; i < 100; i++) {
            if (spawnError) throw spawnError;
            try {
                port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
                if (port) break;
            } catch {}
            await delay(100);
        }
        if (!port) throw new Error('Edge debugging port did not become available');
        debug('Connected to Edge debugging port');
        const base = 'http://127.0.0.1:' + port;
        const page = await (await fetch(base + '/json/new?about:blank', { method: 'PUT' })).json();
        socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
            socket.onopen = resolve;
            socket.onerror = reject;
        });
        debug('Connected to browser page');
        let id = 0;
        const pending = new Map();
        socket.onmessage = event => {
            const message = JSON.parse(event.data);
            if (!pending.has(message.id)) return;
            const { resolve, reject } = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) reject(new Error(message.error.message));
            else resolve(message.result);
        };
        const send = (method, params = {}) => new Promise((resolve, reject) => {
            const key = ++id;
            debug('CDP ' + method);
            const timeout = setTimeout(() => {
                pending.delete(key);
                reject(new Error('Browser command timed out: ' + method));
            }, 15000);
            pending.set(key, {
                resolve(value) { clearTimeout(timeout); resolve(value); },
                reject(error) { clearTimeout(timeout); reject(error); }
            });
            socket.send(JSON.stringify({ id: key, method, params }));
        });
        await send('Page.enable');
        await send('Page.addScriptToEvaluateOnNewDocument', {
            source: `window.testAudioPlayers = [];
                const originalCreateElement = document.createElement.bind(document);
                document.createElement = function(tag, ...args) {
                    const element = originalCreateElement(tag, ...args);
                    if (tag === 'audio') window.testAudioPlayers.push(element);
                    return element;
                };`
        });
        await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port });
        debug('Navigated to player');
        for (let i = 0; i < 100; i++) {
            const result = await send('Runtime.evaluate', { expression: "document.readyState === 'complete' && typeof window.RVPlayer?.createControls === 'function'", returnByValue: true });
            if (result.result.value) break;
            await delay(100);
        }
        const result = await send('Runtime.evaluate', {
            awaitPromise: true, returnByValue: true,
            expression: `(async () => {
                // Generate a short PCM WAV in the browser.
                const rate = 8000, samples = rate * 4;
                const bytes = new ArrayBuffer(44 + samples * 2);
                const view = new DataView(bytes);
                const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
                text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true);
                text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true);
                view.setUint16(20, 1, true); view.setUint16(22, 1, true);
                view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
                view.setUint16(32, 2, true); view.setUint16(34, 16, true);
                text(36, 'data'); view.setUint32(40, samples * 2, true);
                const transfer = new DataTransfer();
                transfer.items.add(new File([bytes], 'first.wav', { type: 'audio/wav' }));
                transfer.items.add(new File([bytes], 'second.wav', { type: 'audio/wav' }));
                const input = document.getElementById('fileInput');
                input.files = transfer.files;
                input.dispatchEvent(new Event('change'));
                const wait = () => new Promise(resolve => setTimeout(resolve, 500));
                await wait();
                const first = document.getElementById('trackTitle').textContent;
                const filename = document.getElementById('trackFileName').textContent;
                const titleHidden = document.getElementById('trackTitle').hidden;
                const duration = document.getElementById('durationTime').textContent;
                const audio = window.testAudioPlayers[0];
                const playing = !audio.paused && audio.currentTime > 0;
                document.getElementById('playBtn').click();
                const paused = audio.paused;
                const seek = document.getElementById('progressBar');
                seek.value = 50; seek.dispatchEvent(new Event('input'));
                const position = document.getElementById('currentTime').textContent;
                document.getElementById('nextBtn').click();
                await wait();
                return {
                    first, filename, titleHidden, duration, position, playing, paused,
                    released: !audio.getAttribute('src'),
                    next: document.getElementById('trackTitle').textContent,
                    nextPlaying: !window.testAudioPlayers[1].paused
                };
            })()`
        });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
        assert.deepEqual(result.result.value, {
            first: 'FIRST', filename: 'first', titleHidden: true, duration: '00:04', position: '00:02',
            playing: true, paused: true, released: true, next: 'SECOND', nextPlaying: true
        });
        await send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 800, deviceScaleFactor: 1, mobile: false
        });
        await send('Runtime.evaluate', {
            expression: 'new Promise(resolve => setTimeout(resolve, 300))', awaitPromise: true
        });
        const desktop = await send('Runtime.evaluate', {
            expression: `({
                art: document.querySelector('.cover-art-wrap').getBoundingClientRect().width,
                button: document.getElementById('playBtn').getBoundingClientRect().width,
                fits: document.documentElement.scrollWidth <= innerWidth
            })`, returnByValue: true
        });
        assert.deepEqual(desktop.result.value, { art: 160, button: 40, fits: true });
        const scrollProbe = await send('Runtime.evaluate', {
            expression: `(() => {
                const body = document.body;
                body.scrollLeft = 100;
                window.scrollTo(100, window.scrollY);
                const result = {
                    viewport: innerWidth, rootWidth: document.documentElement.scrollWidth,
                    bodyWidth: body.scrollWidth, bodyClient: body.clientWidth,
                    viewportHeight: innerHeight, rootHeight: document.documentElement.scrollHeight,
                    left: Math.max(body.scrollLeft, scrollX)
                };
                body.scrollLeft = 0;
                window.scrollTo(0, window.scrollY);
                return result;
            })()`, returnByValue: true
        });
        debug('Horizontal scroll: ' + JSON.stringify(scrollProbe.result.value));
        assert.equal(scrollProbe.result.value.left, 0);
        assert.ok(scrollProbe.result.value.rootHeight <= scrollProbe.result.value.viewportHeight);
        await send('Emulation.setDeviceMetricsOverride', {
            width: 375, height: 667, deviceScaleFactor: 1, mobile: false
        });
        await send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
        });
        await send('Runtime.evaluate', {
            expression: 'new Promise(resolve => setTimeout(resolve, 300))', awaitPromise: true
        });
        const accessibility = await send('Runtime.evaluate', {
            returnByValue: true,
            expression: `(() => {
                const transfer = new DataTransfer();
                transfer.items.add(new File([''], 'third.mp3', { type: 'audio/mpeg' }));
                transfer.items.add(new File([''], 'fourth.mp3', { type: 'audio/mpeg' }));
                const input = document.getElementById('fileInput');
                input.files = transfer.files;
                input.dispatchEvent(new Event('change'));
                document.getElementById('openPlaylistBtn').click();
                const dialog = document.querySelector('[role="dialog"]');
                return {
                    fits: document.documentElement.scrollWidth <= innerWidth,
                    art: document.querySelector('.cover-art-wrap').getBoundingClientRect().width,
                    buttonSize: document.getElementById('playBtn').getBoundingClientRect().width,
                    dialogOpen: document.getElementById('modalOverlay').classList.contains('open'),
                    closeFocused: document.activeElement.id === 'modalCloseBtn',
                    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
                    dialogLabel: !!dialog.getAttribute('aria-labelledby')
                };
            })()`
        });
        assert.deepEqual(accessibility.result.value, {
            fits: true, art: 80, buttonSize: 44, dialogOpen: true, closeFocused: true,
            reducedMotion: true, dialogLabel: true
        });
        await send('Input.dispatchKeyEvent', {
            type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8
        });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
        const trapped = await send('Runtime.evaluate', {
            expression: "document.activeElement.dataset.action === 'remove' && document.activeElement.dataset.trackIndex === '3'",
            returnByValue: true
        });
        assert.equal(trapped.result.value, true);
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
        const closed = await send('Runtime.evaluate', {
            expression: "!document.getElementById('modalOverlay').classList.contains('open')", returnByValue: true
        });
        assert.equal(closed.result.value, true);
        const features = await send('Runtime.evaluate', {
            awaitPromise: true, returnByValue: true,
            expression: `(async () => {
                const encode = value => new TextEncoder().encode(value);
                const frames = [['TIT2', 'Test Song'], ['TPE1', 'Test Artist'], ['TALB', 'Test Album']].map(([id, value]) => {
                    const text = encode(value);
                    const frame = new Uint8Array(11 + text.length);
                    frame.set(encode(id));
                    new DataView(frame.buffer).setUint32(4, text.length + 1);
                    frame[10] = 3;
                    frame.set(text, 11);
                    return frame;
                });
                const size = frames.reduce((sum, frame) => sum + frame.length, 0);
                const header = new Uint8Array([73, 68, 51, 3, 0, 0, 0, 0, size >> 7, size & 127]);
                const transfer = new DataTransfer();
                transfer.items.add(new File([header, ...frames], 'tagged.mp3', { type: 'audio/mpeg' }));
                const input = document.getElementById('fileInput');
                input.files = transfer.files;
                input.dispatchEvent(new Event('change'));
                await new Promise(resolve => setTimeout(resolve, 300));
                document.getElementById('openPlaylistBtn').click();
                const search = document.getElementById('librarySearch');
                search.value = 'Test Artist';
                search.dispatchEvent(new Event('input'));
                const matches = [...document.querySelectorAll('#modalPlaylistContainer .track-select')].map(e => e.textContent);
                document.getElementById('modalCloseBtn').click();
                const volume = document.getElementById('volumeBar');
                volume.value = '.35'; volume.dispatchEvent(new Event('input'));
                document.getElementById('shuffleBtn').click();
                document.getElementById('openHistoryBtn').click();
                return {
                    matches,
                    historyCount: document.querySelectorAll('#modalPlaylistContainer .track-select').length,
                    settings: JSON.parse(localStorage.getItem('rv-player.settings.v1')),
                    sessionTitle: navigator.mediaSession?.metadata?.title || ''
                };
            })()`
        });
        if (features.exceptionDetails) throw new Error(features.exceptionDetails.text);
        assert.deepEqual(features.result.value.matches, ['Test Artist — Test Song']);
        assert.ok(features.result.value.historyCount >= 2);
        assert.equal(features.result.value.settings.volume, .35);
        assert.equal(features.result.value.settings.shuffle, true);
        if (features.result.value.sessionTitle) assert.equal(features.result.value.sessionTitle, 'SECOND');
        await send('Emulation.setEmulatedMedia', { features: [] });
        const appearance = await send('Runtime.evaluate', {
            userGesture: true, awaitPromise: true, returnByValue: true,
            expression: `(async () => {
                document.getElementById('modalCloseBtn').click();
                const mode = document.getElementById('visualizerToggle');
                mode.click();
                const eye = document.getElementById('eyeBtn');
                const main = document.querySelector('.main');
                const before = main.getBoundingClientRect();
                eye.click();
                await new Promise(resolve => setTimeout(resolve, 350));
                const collapsed = main.getBoundingClientRect();
                const eyeHidden = eye.getClientRects().length === 0;
                const centered = Math.abs(collapsed.left + collapsed.width / 2 - innerWidth / 2) < 2;
                const frame = document.querySelector('.frame').getBoundingClientRect();
                const topLeft = document.querySelector('.tl').getBoundingClientRect();
                const bottomRight = document.querySelector('.br').getBoundingClientRect();
                const cornersShifted = topLeft.left < frame.left && topLeft.top > frame.top &&
                    bottomRight.right > frame.right && bottomRight.bottom < frame.bottom;
                document.body.click();
                const eyeRestored = eye.getClientRects().length > 0;
                return {
                    eyeHidden, eyeRestored, centered, cornersShifted,
                    shrunk: collapsed.width < before.width && collapsed.height < before.height,
                    mode: mode.title,
                    settings: JSON.parse(localStorage.getItem('rv-player.settings.v1'))
                };
            })()`
        });
        if (appearance.exceptionDetails) throw new Error(appearance.exceptionDetails.text);
        assert.equal(appearance.result.value.eyeHidden, true);
        assert.equal(appearance.result.value.eyeRestored, true);
        assert.equal(appearance.result.value.centered, true);
        assert.equal(appearance.result.value.cornersShifted, true);
        assert.equal(appearance.result.value.shrunk, true);
        assert.equal(appearance.result.value.mode, 'Visualizer: Waveform');
        assert.equal(appearance.result.value.settings.visualizer, 'waveform');
        const scale = await send('Runtime.evaluate', {
            awaitPromise: true, returnByValue: true,
            expression: `(async () => {
                document.getElementById('modalCloseBtn').click();
                document.getElementById('shuffleBtn').click();
                const transfer = new DataTransfer();
                for (let i = 0; i < 1500; i++) {
                    transfer.items.add(new File([], 'bulk-' + i + '.mp3', { type: 'audio/mpeg' }));
                }
                transfer.items.add(new File(['broken'], 'broken.mp3', { type: 'audio/mpeg' }));
                const input = document.getElementById('fileInput');
                input.files = transfer.files;
                input.dispatchEvent(new Event('change'));
                document.getElementById('openPlaylistBtn').click();
                const list = document.getElementById('modalPlaylistContainer');
                const initial = list.querySelectorAll('.track-select').length;
                list.querySelector('.playlist-more').click();
                const expanded = list.querySelectorAll('.track-select').length;
                const search = document.getElementById('librarySearch');
                search.value = 'bulk-1499';
                search.dispatchEvent(new Event('input'));
                const found = list.querySelector('.track-select')?.textContent;
                search.value = 'broken';
                search.dispatchEvent(new Event('input'));
                list.querySelector('.track-select').click();
                await new Promise(resolve => setTimeout(resolve, 800));
                return {
                    initial, expanded, found,
                    skipped: !document.getElementById('libraryNotice').hidden,
                    title: document.getElementById('trackTitle').textContent
                };
            })()`
        });
        if (scale.exceptionDetails) throw new Error(scale.exceptionDetails.text);
        assert.equal(scale.result.value.initial, 100);
        assert.equal(scale.result.value.expanded, 200);
        assert.equal(scale.result.value.found, 'BULK-1499');
        assert.equal(scale.result.value.skipped, true);
        assert.notEqual(scale.result.value.title, 'BROKEN');
        await send('Page.reload');
        await send('Runtime.evaluate', {
            expression: 'new Promise(resolve => setTimeout(resolve, 500))', awaitPromise: true
        });
        const restored = await send('Runtime.evaluate', {
            expression: `({
                volume: Number(document.getElementById('volumeBar').value),
                shuffle: document.getElementById('shuffleBtn').getAttribute('aria-pressed'),
                visualizer: document.getElementById('visualizerToggle').title,
                history: JSON.parse(localStorage.getItem('rv-player.history.v1')).length
            })`, returnByValue: true
        });
        assert.equal(restored.result.value.volume, .35);
        assert.equal(restored.result.value.shuffle, 'false');
        assert.equal(restored.result.value.visualizer, 'Visualizer: Waveform');
        assert.ok(restored.result.value.history >= 2);
        console.log('Edge playback, accessibility and library smoke tests passed');
    } finally {
        if (socket) socket.close();
        if (browser && browser.pid) {
            browser.kill();
            await delay(500);
        }
        server.close();
        await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
