(function(root) {
    function fileKey(file) {
        return JSON.stringify([file.name, file.size, file.lastModified]);
    }

    function createLibraryStore(storage) {
        const settingsKey = 'rv-player.settings.v1';
        const historyKey = 'rv-player.history.v1';
        const defaults = { volume: 1, shuffle: false, loop: 2, visualizer: 'spectrum' };
        const memory = new Map();

        function read(key, fallback) {
            try {
                if (memory.has(key)) return memory.get(key);
                const value = storage?.getItem(key);
                return value ? JSON.parse(value) : fallback;
            } catch { return fallback; }
        }

        function write(key, value) {
            memory.set(key, value);
            try { storage?.setItem(key, JSON.stringify(value)); } catch {}
        }

        function settings() {
            const value = read(settingsKey, {}) || {};
            return {
                volume: Number.isFinite(value.volume) ? Math.max(0, Math.min(1, value.volume)) : defaults.volume,
                shuffle: typeof value.shuffle === 'boolean' ? value.shuffle : defaults.shuffle,
                loop: [0, 1, 2].includes(value.loop) ? value.loop : defaults.loop,
                visualizer: ['spectrum', 'waveform'].includes(value.visualizer) ? value.visualizer : defaults.visualizer
            };
        }

        function history() {
            const value = read(historyKey, []);
            return Array.isArray(value) ? value.filter(entry =>
                entry && typeof entry.id === 'string' && typeof entry.name === 'string'
            ).slice(0, 50) : [];
        }

        function record(track) {
            const entry = {
                id: fileKey(track.file), name: track.name,
                title: track.title || '',
                artist: track.artist || '', album: track.album || '', playedAt: Date.now()
            };
            const entries = [entry, ...history().filter(item => item.id !== entry.id)].slice(0, 50);
            write(historyKey, entries);
            return entries;
        }

        function updateMetadata(track) {
            const id = fileKey(track.file);
            const previous = history();
            if (!previous.some(entry => entry.id === id)) return null;
            const entries = previous.map(entry => entry.id === id ? {
                ...entry, title: track.title || '', artist: track.artist || '', album: track.album || ''
            } : entry);
            write(historyKey, entries);
            return entries;
        }

        return {
            settings, history, record, updateMetadata,
            saveSettings(value) { write(settingsKey, value); },
            clearHistory() { write(historyKey, []); }
        };
    }

    root.RVPlayer = root.RVPlayer || {};
    Object.assign(root.RVPlayer, { fileKey, createLibraryStore });
})(window);
