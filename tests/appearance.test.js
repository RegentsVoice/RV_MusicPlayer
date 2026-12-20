const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('visualizer fills the width and respects reduced motion', () => {
    const calls = { bars: 0, strokes: 0, frames: 0, cancels: 0 };
    const motion = { matches: false, addEventListener(type, fn) { this.change = fn; } };
    const ctx = {
        setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {},
        fillRect(x, y, width, height) { calls.bars++; calls.right = x + width; calls.minHeight = height; },
        stroke() { calls.strokes++; }
    };
    const canvas = {
        style: {}, getContext: () => ctx,
        parentElement: { getBoundingClientRect: () => ({ width: 400, height: 160 }) }
    };
    const analyser = {
        fftSize: 512, frequencyBinCount: 256,
        getByteFrequencyData(data) { data.fill(128); },
        getByteTimeDomainData(data) { data.fill(128); }
    };
    const window = { matchMedia: () => motion, addEventListener() {} };
    const context = {
        window, document: { addEventListener() {} },
        requestAnimationFrame() { return ++calls.frames; },
        cancelAnimationFrame() { calls.cancels++; }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/visualizer.js'), 'utf8'), context);
    const visualizer = window.RVPlayer.createVisualizer(canvas, analyser, () => true);
    visualizer.start();
    assert.equal(calls.bars, 64);
    assert.ok(Math.abs(calls.right - 400) < 0.01);
    visualizer.setMode('waveform');
    assert.ok(calls.strokes >= 1);
    motion.matches = true;
    motion.change();
    const frames = calls.frames;
    visualizer.setMode('spectrum');
    assert.equal(calls.frames, frames);
    assert.equal(ctx.strokeStyle, '#ff6a00');
    visualizer.stop();
    assert.ok(calls.cancels > 0);
});

test('appearance switches visualizers', () => {
    const elements = {};
    function element() {
        return {
            value: '', style: {}, handlers: {}, attributes: {},
            classList: { toggle() {} },
            querySelector() { return { setAttribute() {} }; },
            addEventListener(type, handler) { this.handlers[type] = handler; },
            setAttribute(key, value) { this.attributes[key] = value; }
        };
    }
    const get = id => elements[id] || (elements[id] = element());
    const panel = element();
    const document = {
        documentElement: { dataset: {} }, body: { style: { overflow: '' } },
        getElementById: get, querySelector: () => panel, addEventListener() {}
    };
    const window = {};
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/appearance.js'), 'utf8'), { window, document });
    let changes = 0;
    const visualizer = { setMode() {}, resize() {} };
    const appearance = window.RVPlayer.createAppearance(visualizer, {}, () => changes++);
    get('visualizerToggle').handlers.click();
    assert.equal(appearance.visualizer, 'waveform');
    get('visualizerToggle').handlers.click();
    assert.equal(appearance.visualizer, 'spectrum');
    assert.equal(changes, 2);
});
