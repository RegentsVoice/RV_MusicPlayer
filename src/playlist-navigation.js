// Track objects have stable identities even when playlist indices change.
(function(root) {
    function createPlaylistNavigator(random = Math.random) {
        const visited = new Set();

        function reset() {
            visited.clear();
        }

        function next(tracks, currentIndex, shuffle, repeatAll) {
            if (!tracks.length) return -1;
            if (currentIndex < 0 || currentIndex >= tracks.length) return 0;
            if (!shuffle) {
                if (currentIndex + 1 < tracks.length) return currentIndex + 1;
                return repeatAll ? 0 : -1;
            }

            const current = tracks[currentIndex];
            visited.add(current);
            let candidates = tracks.filter(track => !visited.has(track));
            if (!candidates.length) {
                if (!repeatAll) return -1;
                visited.clear();
                visited.add(current);
                candidates = tracks.filter(track => track !== current);
                if (!candidates.length) return currentIndex;
            }
            const selected = candidates[Math.floor(random() * candidates.length)];
            visited.add(selected);
            return tracks.indexOf(selected);
        }

        return { next, reset };
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { createPlaylistNavigator };
    } else {
        root.RVPlayer = root.RVPlayer || {};
        root.RVPlayer.createPlaylistNavigator = createPlaylistNavigator;
    }
})(globalThis);
