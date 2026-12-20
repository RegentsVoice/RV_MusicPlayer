(function(root) {
    function createAudioPlayer(callbacks) {
        const context = new (window.AudioContext || window.webkitAudioContext)();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        const gain = context.createGain();
        analyser.connect(gain);
        gain.connect(context.destination);
        let media = null;
        let node = null;
        let url = null;
        let playing = false;
        let ready = false;
        let request = 0;
        let failed = false;
        let currentFile = null;

        function pause() {
            ++request;
            if (media) media.pause();
            playing = false;
            callbacks.onState(false);
        }

        function dispose() {
            pause();
            if (node) node.disconnect();
            node = null;
            if (media) {
                const old = media;
                media = null;
                old.removeAttribute('src');
                old.load();
            }
            if (url) URL.revokeObjectURL(url);
            url = null;
            ready = false;
            currentFile = null;
        }

        function play() {
            if (!media || failed) return;
            const player = media;
            const token = ++request;
            if (context.state === 'suspended') context.resume().catch(() => {});
            playing = true;
            callbacks.onState(true);
            Promise.resolve(player.play()).catch(error => {
                if (media !== player || token !== request) return;
                pause();
                if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') fail(error);
            });
        }

        function fail(error) {
            if (failed) return;
            failed = true;
            ready = false;
            pause();
            callbacks.onError(error);
        }

        function load(file) {
            dispose();
            failed = false;
            currentFile = file;
            const player = document.createElement('audio');
            media = player;
            player.preload = 'metadata';
            try {
                url = URL.createObjectURL(file);
                node = context.createMediaElementSource(player);
                node.connect(analyser);
                const updateDuration = () => {
                    if (media !== player) return;
                    ready = true;
                    callbacks.onDuration(Number.isFinite(player.duration) ? player.duration : 0);
                };
                player.addEventListener('loadedmetadata', updateDuration);
                player.addEventListener('durationchange', updateDuration);
                player.addEventListener('timeupdate', () => {
                    if (media === player) callbacks.onTime(player.currentTime);
                });
                player.addEventListener('playing', () => {
                    if (media === player && playing) callbacks.onPlaying();
                });
                player.addEventListener('ended', () => {
                    if (media !== player || !playing) return;
                    pause();
                    callbacks.onEnded();
                });
                player.addEventListener('error', () => {
                    if (media !== player) return;
                    fail(player.error);
                });
                player.src = url;
                play();
            } catch (error) {
                dispose();
                currentFile = file;
                fail(error);
            }
        }

        function toggle() {
            if (playing) pause();
            else if (failed && currentFile) load(currentFile);
            else if (media) {
                if (media.ended) media.currentTime = 0;
                play();
            }
        }

        function seek(seconds) {
            if (!media || !ready || !Number.isFinite(media.duration) || media.duration <= 0) return;
            media.currentTime = Math.max(0, Math.min(media.duration, seconds));
            callbacks.onTime(media.currentTime);
        }

        return {
            load, play, pause, dispose, toggle, seek, analyser,
            get currentTime() { return media ? media.currentTime : 0; },
            get duration() { return media && Number.isFinite(media.duration) ? media.duration : 0; },
            get ready() { return ready; },
            get playing() { return playing; },
            setVolume(value) { gain.gain.value = Math.max(0, Math.min(1, value)); },
            getVolume() { return Math.round(gain.gain.value * 100) / 100; }
        };
    }

    root.RVPlayer = root.RVPlayer || {};
    root.RVPlayer.createAudioPlayer = createAudioPlayer;
})(window);
