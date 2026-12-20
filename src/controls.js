(function(root) {
    function createControls({ player, view, onNext, onPrev, onShuffle, onLoop, onFiles, onVolume, onFileCancel }) {
        const get = id => document.getElementById(id);
        const play = get('playBtn');
        const progress = get('progressBar');
        const volume = get('volumeBar');
        const menu = get('loadMenu');
        const load = get('loadBtn');
        const eye = get('eyeBtn');
        let hidden = false;
        let menuOpen = false;

        function setIcon(id, href) {
            get(id).querySelector('use').setAttribute('href', href);
        }

        function showState(playing) {
            play.querySelector('use').setAttribute('href', playing ? '#pause' : '#play');
            play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
            play.title = playing ? 'Pause' : 'Play';
        }

        function showTime(seconds, duration) {
            progress.value = duration > 0 ? seconds / duration * 100 : 0;
            progress.setAttribute('aria-valuetext', root.RVPlayer.formatTime(seconds) + ' of ' + root.RVPlayer.formatTime(duration));
            get('currentTime').textContent = root.RVPlayer.formatTime(seconds);
        }

        function showDuration(duration) {
            get('durationTime').textContent = root.RVPlayer.formatTime(duration);
        }

        function showModes(shuffle, loop) {
            get('shuffleBtn').classList.toggle('active', shuffle);
            get('shuffleBtn').setAttribute('aria-pressed', String(shuffle));
            get('loopBtn').classList.toggle('active', loop > 0);
            get('loopBtn').setAttribute('aria-label', 'Repeat: ' + ['off', 'one track', 'all'][loop]);
            setIcon('shuffleIcon', shuffle ? '#shuffle-on' : '#shuffle-off');
            setIcon('loopIcon', ['#loop-off', '#loop-one', '#loop-all'][loop]);
        }

        function setHidden(value) {
            hidden = value;
            document.querySelector('.frame').classList.toggle('hidden-mode', hidden);
            setIcon('eyeIcon', hidden ? '#eye-closed' : '#eye-open');
            eye.classList.toggle('active', hidden);
            eye.setAttribute('aria-pressed', String(hidden));
            eye.setAttribute('aria-label', hidden ? 'Show controls' : 'Hide controls');
            eye.title = hidden ? 'Show controls' : 'Hide controls';
        }

        function setMenu(value) {
            menuOpen = value;
            menu.hidden = !value;
            menu.classList.toggle('open', value);
            load.setAttribute('aria-expanded', String(value));
        }

        play.addEventListener('click', () => player.toggle());
        get('prevBtn').addEventListener('click', onPrev);
        get('nextBtn').addEventListener('click', onNext);
        get('rewindBtn').addEventListener('click', () => player.seek(player.currentTime - 10));
        get('forwardBtn').addEventListener('click', () => player.seek(player.currentTime + 10));
        get('shuffleBtn').addEventListener('click', onShuffle);
        get('loopBtn').addEventListener('click', onLoop);
        progress.addEventListener('input', () => player.seek(Number(progress.value) / 100 * player.duration));
        volume.addEventListener('input', () => {
            player.setVolume(Number(volume.value));
            onVolume();
        });
        eye.addEventListener('click', event => { event.stopPropagation(); setHidden(!hidden); });
        load.addEventListener('click', event => {
            event.stopPropagation();
            setMenu(!menuOpen);
        });
        document.addEventListener('click', event => {
            if (hidden && !eye.contains(event.target)) setHidden(false);
            if (menuOpen && !menu.contains(event.target) && event.target !== load) {
                setMenu(false);
            }
        });
        document.querySelectorAll('.load-menu-item').forEach(item => {
            item.addEventListener('click', event => {
                event.stopPropagation();
                setMenu(false);
                load.focus();
                get(item.dataset.action === 'files' ? 'fileInput' : 'folderInput').click();
            });
        });
        ['fileInput', 'folderInput'].forEach(id => {
            get(id).addEventListener('cancel', onFileCancel);
            get(id).addEventListener('change', event => {
                onFiles(Array.from(event.target.files));
                get(id).value = '';
            });
        });
        document.addEventListener('dragover', event => event.preventDefault());
        document.addEventListener('drop', async event => {
            event.preventDefault();
            const transfer = event.dataTransfer;
            if (!transfer) return;
            const files = transfer.items && Array.from(transfer.items).some(item => typeof item.webkitGetAsEntry === 'function')
                ? await root.RVPlayer.traverseDataTransferItems(transfer.items)
                : Array.from(transfer.files);
            onFiles(files);
        });
        document.addEventListener('keydown', event => {
            if (event.defaultPrevented || view.isOpen) return;
            if (event.code === 'Escape' && menuOpen) {
                setMenu(false);
                load.focus();
                return;
            }
            if (event.code === 'Escape' && hidden) {
                setHidden(false);
                eye.focus();
                return;
            }
            if (event.target.closest('button, input, select, textarea, a, [contenteditable="true"]')) return;
            switch (event.code) {
                case 'Space': event.preventDefault(); player.toggle(); break;
                case 'ArrowLeft': event.preventDefault(); player.seek(player.currentTime - 5); break;
                case 'ArrowRight': event.preventDefault(); player.seek(player.currentTime + 5); break;
                case 'ArrowUp':
                case 'ArrowDown':
                    event.preventDefault();
                    player.setVolume(player.getVolume() + (event.code === 'ArrowUp' ? 0.05 : -0.05));
                    volume.value = player.getVolume();
                    onVolume();
                    break;
            }
        });
        volume.value = player.getVolume();
        return { showState, showTime, showDuration, showModes };
    }

    root.RVPlayer = root.RVPlayer || {};
    root.RVPlayer.createControls = createControls;
})(window);
