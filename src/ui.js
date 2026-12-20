(function(root) {
    function formatTime(seconds) {
        if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
        const minutes = Math.floor(seconds / 60);
        const remainder = Math.floor(seconds % 60);
        return String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0');
    }

    function createPlaylistView({ onPlay, onRemove, onHistoryPlay, onClearHistory }) {
        const preview = document.getElementById('playlistContainer');
        const overlay = document.getElementById('modalOverlay');
        const full = document.getElementById('modalPlaylistContainer');
        const image = document.getElementById('coverArt');
        const placeholder = document.getElementById('coverPlaceholder');
        let tracks = [];
        let current = -1;
        let returnFocus = null;
        const dialog = overlay.querySelector('.modal-container');
        const closeButton = document.getElementById('modalCloseBtn');
        const search = document.getElementById('librarySearch');
        const clear = document.getElementById('clearHistoryBtn');
        const title = document.getElementById('playlistDialogTitle');
        let history = [];
        let mode = 'playlist';
        let limit = 100;

        function close() {
            overlay.classList.remove('open');
            document.body.style.overflow = '';
            const target = returnFocus && returnFocus.isConnected ? returnFocus : document.getElementById('loadBtn');
            target?.focus();
            returnFocus = null;
        }

        function open(nextMode) {
            returnFocus = document.activeElement;
            mode = nextMode;
            limit = 100;
            search.value = '';
            title.textContent = mode === 'history' ? 'HISTORY' : 'PLAYLIST';
            clear.hidden = mode !== 'history';
            renderFull();
            overlay.classList.add('open');
            document.body.style.overflow = 'hidden';
            closeButton.focus();
        }

        function item(index, closeOnPlay) {
            const row = document.createElement('div');
            row.className = 'playlist-item' + (index === current ? ' active' : '');
            const name = document.createElement('button');
            name.type = 'button';
            name.className = 'track-select';
            name.textContent = trackLabel(tracks[index]);
            if (tracks[index].error) {
                row.classList.add('track-error');
                name.title = tracks[index].error;
                name.setAttribute('aria-label', name.textContent + ', ' + tracks[index].error);
            }
            name.dataset.trackIndex = index;
            name.dataset.action = 'play';
            if (index === current) name.setAttribute('aria-current', 'true');
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'remove-track';
            remove.textContent = '✕';
            remove.setAttribute('aria-label', 'Remove ' + tracks[index].name);
            remove.dataset.trackIndex = index;
            remove.dataset.action = 'remove';
            remove.onclick = event => {
                event.stopPropagation();
                onRemove(index);
            };
            row.appendChild(name);
            row.appendChild(remove);
            name.onclick = () => {
                onPlay(index);
                if (closeOnPlay) close();
            };
            return row;
        }

        function renderFull() {
            const active = document.activeElement;
            const focusIndex = active && full.contains(active) ? active.dataset.trackIndex : undefined;
            const focusAction = focusIndex !== undefined ? active.dataset.action : undefined;
            const focusMore = active && active.classList.contains('playlist-more');
            const scrollTop = full.scrollTop;
            full.innerHTML = '';
            const query = search.value.trim().toLocaleLowerCase();
            const source = mode === 'history' ? history : tracks;
            const matches = [];
            for (let index = 0; index < source.length; index++) {
                const track = source[index];
                if ([track.name, track.title, track.artist, track.album].some(value =>
                    (value || '').toLocaleLowerCase().includes(query)
                )) matches.push({ track, index });
                if (matches.length > limit) break;
            }
            if (!matches.length) {
                const empty = document.createElement('div');
                empty.className = 'playlist-item';
                empty.textContent = query ? 'NO MATCHES' : mode === 'history' ? 'NO HISTORY' : 'NO TRACKS';
                empty.style.opacity = '0.3';
                full.appendChild(empty);
            }
            matches.slice(0, limit).forEach(({ track, index }) => {
                if (mode === 'playlist') {
                    full.appendChild(item(index, true));
                    return;
                }
                const row = document.createElement('div');
                row.className = 'playlist-item';
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'track-select';
                button.textContent = trackLabel(track);
                button.title = 'Play or locate file';
                button.dataset.trackIndex = index;
                button.dataset.action = 'history';
                button.onclick = () => { close(); onHistoryPlay(track); };
                row.appendChild(button);
                full.appendChild(row);
            });
            if (matches.length > limit) {
                const more = document.createElement('button');
                more.type = 'button';
                more.className = 'playlist-more';
                more.textContent = 'Show more';
                more.onclick = () => {
                    const previousLimit = limit;
                    limit += 100;
                    renderFull();
                    full.querySelectorAll('.track-select')[previousLimit]?.focus();
                };
                full.appendChild(more);
            }
            full.scrollTop = scrollTop;
            if (focusMore) (full.querySelector('.playlist-more') || closeButton).focus();
            if (focusIndex !== undefined) {
                const nextIndex = Math.min(Number(focusIndex), source.length - 1);
                const next = nextIndex >= 0
                    ? full.querySelector('[data-track-index="' + nextIndex + '"][data-action="' + focusAction + '"]')
                    : null;
                (next || closeButton).focus();
            }
        }

        function render(nextTracks, nextCurrent) {
            tracks = nextTracks;
            current = nextCurrent;
            preview.innerHTML = '';
            let start = current >= 0 ? current + 1 : 0;
            if (start >= tracks.length) start = 0;
            for (let index = start; index < Math.min(start + 3, tracks.length); index++) {
                preview.appendChild(item(index, false));
            }
            if (mode === 'playlist' && overlay.classList.contains('open')) renderFull();
        }

        function trackLabel(track) {
            return track.artist ? track.artist + ' — ' + (track.title || track.name) : track.title || track.name;
        }

        function setCover(url) {
            image.classList.remove('show', 'fade-in');
            if (!url) {
                image.src = '';
                image.style.display = 'none';
                placeholder.style.display = 'block';
                return;
            }
            image.onerror = () => {
                image.style.display = 'none';
                placeholder.style.display = 'block';
                image.classList.remove('show', 'fade-in');
            };
            image.src = url;
            image.style.display = 'block';
            placeholder.style.display = 'none';
            void image.offsetWidth;
            image.classList.add('show', 'fade-in');
        }

        overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
        overlay.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
            if (event.key !== 'Tab') return;
            const focusable = Array.from(dialog.querySelectorAll('button:not([disabled]):not([hidden]), input:not([disabled])'));
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
        closeButton.addEventListener('click', close);
        document.getElementById('openPlaylistBtn').addEventListener('click', () => open('playlist'));
        document.getElementById('openHistoryBtn').addEventListener('click', () => open('history'));
        search.addEventListener('input', () => { limit = 100; renderFull(); });
        clear.addEventListener('click', () => { onClearHistory(); });
        return {
            render, setCover, close,
            setHistory(entries) {
                history = entries;
                if (mode === 'history' && overlay.classList.contains('open')) renderFull();
            },
            get isOpen() { return overlay.classList.contains('open'); }
        };
    }

    root.RVPlayer = root.RVPlayer || {};
    Object.assign(root.RVPlayer, { formatTime, createPlaylistView });
})(window);
