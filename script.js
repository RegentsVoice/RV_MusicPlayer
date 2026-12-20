(function() {
    const {
        createAudioPlayer, createVisualizer, createPlaylistNavigator,
        createPlaylistView, createControls, isMediaFile, createMetadataQueue,
        createLibraryStore, createMediaSession, createAppearance, fileKey
    } = window.RVPlayer;
    let storage;
    try { storage = window.localStorage; } catch {}
    const store = createLibraryStore(storage);
    const settings = store.settings();
    const readMetadata = createMetadataQueue();
    const tracks = [];
    const activeTracks = new Set();
    let renderFrame = null;
    const navigation = createPlaylistNavigator();
    let current = -1;
    let shuffle = settings.shuffle;
    let loop = settings.loop;
    let controls, visualizer, view, session, appearance;
    let recorded = null;
    let pendingHistory = null;
    let noticeTimer;

    const player = createAudioPlayer({
        onState(playing) {
            controls.showState(playing);
            session.state(playing, current >= 0);
            if (!playing) visualizer.stop();
        },
        onPlaying() {
            visualizer.start();
            const track = tracks[current];
            if (track?.error) { track.error = ''; scheduleRender(); }
            if (track && recorded !== track) {
                recorded = track;
                view.setHistory(store.record(track));
            }
        },
        onDuration(duration) {
            controls.showDuration(duration);
            session.position(duration, player.currentTime);
        },
        onTime(time) {
            controls.showTime(time, player.duration);
            session.position(player.duration, time);
        },
        onEnded() {
            if (loop === 1) {
                player.seek(0);
                player.play();
            } else {
                next();
            }
        },
        onError(error) {
            const track = tracks[current];
            if (!track) return;
            const reason = error?.code === 3 ? 'Decoding failed' :
                error?.code === 4 || error?.name === 'NotSupportedError' ? 'Unsupported format or codec' :
                'File could not be played';
            track.error = reason;
            document.getElementById('trackTitle').textContent = track.title || track.name;
            const notice = document.getElementById('libraryNotice');
            notice.textContent = reason + ': ' + (track.title || track.name);
            notice.hidden = false;
            clearTimeout(noticeTimer);
            noticeTimer = setTimeout(() => { notice.hidden = true; }, 8000);
            scheduleRender();
            // Advance once per failed track. Stop when no playable candidates remain.
            setTimeout(() => {
                if (tracks[current] !== track || player.playing) return;
                const candidates = [];
                for (let offset = 1; offset < tracks.length; offset++) {
                    const index = current + offset;
                    if (index >= tracks.length && loop !== 2) break;
                    const nextIndex = index % tracks.length;
                    if (!tracks[nextIndex].error) {
                        candidates.push(nextIndex);
                        if (!shuffle) break;
                    }
                }
                if (candidates.length) {
                    notice.textContent = reason + ': ' + (track.title || track.name) + '. Skipping track.';
                    load(shuffle ? candidates[Math.floor(Math.random() * candidates.length)] : candidates[0]);
                }
            }, 0);
        }
    });
    session = createMediaSession({
        play: () => player.play(),
        pause: () => player.pause(),
        previous, next,
        seek: time => player.seek(time),
        time: () => player.currentTime
    });
    player.setVolume(settings.volume);
    visualizer = createVisualizer(document.getElementById('visualizer'), player.analyser, () => player.playing);
    appearance = createAppearance(visualizer, settings, saveSettings);
    view = createPlaylistView({
        onPlay: select, onRemove: remove, onHistoryPlay: playHistory,
        onClearHistory() { store.clearHistory(); view.setHistory([]); }
    });
    view.setHistory(store.history());
    controls = createControls({
        player, view, onNext: next, onPrev: previous, onFiles: addFiles,
        onShuffle() {
            shuffle = !shuffle;
            navigation.reset();
            controls.showModes(shuffle, loop);
            saveSettings();
        },
        onLoop() {
            loop = (loop + 1) % 3;
            controls.showModes(shuffle, loop);
            saveSettings();
        },
        onVolume: saveSettings,
        onFileCancel() {
            pendingHistory = null;
            document.getElementById('libraryNotice').hidden = true;
        }
    });

    function saveSettings() {
        store.saveSettings({
            volume: player.getVolume(), shuffle, loop,
            visualizer: appearance.visualizer
        });
    }

    function showTrack(track) {
        const title = document.getElementById('trackTitle');
        title.textContent = track ? track.title || track.name : 'DROP AUDIO FILE';
        title.hidden = !!track;
        const fileName = document.getElementById('trackFileName');
        const originalName = track ? track.file.name : '';
        const extensionStart = originalName.lastIndexOf('.');
        fileName.textContent = extensionStart > 0 ? originalName.slice(0, extensionStart) : originalName;
        fileName.hidden = !track;
        const details = document.getElementById('trackDetails');
        const text = track ? [track.artist, track.album].filter(Boolean).join(' · ') : '';
        details.textContent = text;
        details.hidden = !text;
        view.setCover(track?.cover || null);
        session.update(track || null);
    }

    function playHistory(entry) {
        const index = tracks.findIndex(track => fileKey(track.file) === entry.id);
        if (index >= 0) load(index);
        else {
            pendingHistory = entry.id;
            const notice = document.getElementById('libraryNotice');
            notice.textContent = 'Select the original file to play it from history.';
            notice.hidden = false;
            document.getElementById('fileInput').click();
        }
    }

    function render() {
        view.render(tracks, current);
    }

    function scheduleRender() {
        if (renderFrame !== null) return;
        renderFrame = requestAnimationFrame(() => {
            renderFrame = null;
            render();
        });
    }

    function applyMetadata(track, metadata) {
        if (!metadata) return;
        if (!activeTracks.has(track)) {
            releaseCover(metadata.cover);
            return;
        }
        for (const field of ['title', 'artist', 'album']) {
            if (metadata[field]) track[field] = metadata[field];
        }
        if (metadata.cover) {
            releaseCover(track.cover);
            track.cover = metadata.cover;
        }
        const history = store.updateMetadata(track);
        if (history) view.setHistory(history);
        if (tracks[current] === track) showTrack(track);
        scheduleRender();
    }

    function load(index) {
        if (index < 0 || index >= tracks.length) return;
        current = index;
        recorded = null;
        const track = tracks[index];
        track.error = '';
        showTrack(track);
        controls.showTime(0, 0);
        controls.showDuration(0);
        render();
        player.load(track.file);
        if (!track.artRequested) {
            track.artRequested = true;
            readMetadata(track.file, true, true).then(metadata => applyMetadata(track, metadata)).catch(() => {});
        }
    }

    function next() {
        const index = navigation.next(tracks, current, shuffle, loop === 2);
        if (index < 0) player.pause();
        else load(index);
    }

    function previous() {
        if (!tracks.length) return;
        if (player.currentTime > 3) {
            player.seek(0);
            return;
        }
        const index = current - 1;
        if (index >= 0) load(index);
        else if (loop === 2) load(tracks.length - 1);
        else player.seek(0);
    }

    function select(index) {
        if (index === current) player.toggle();
        else load(index);
    }

    function releaseCover(cover) {
        if (cover && cover.startsWith('blob:')) URL.revokeObjectURL(cover);
    }

    function remove(index) {
        if (index < 0 || index >= tracks.length) return;
        const wasCurrent = index === current;
        if (wasCurrent) player.dispose();
        activeTracks.delete(tracks[index]);
        readMetadata.cancel(tracks[index].file);
        releaseCover(tracks[index].cover);
        tracks.splice(index, 1);
        navigation.reset();
        if (!tracks.length) {
            current = -1;
            showTrack(null);
            controls.showTime(0, 0);
            controls.showDuration(0);
            session.state(false, false);
        } else if (wasCurrent) {
            load(Math.min(index, tracks.length - 1));
        } else if (current > index) {
            current--;
        }
        render();
    }

    function addFiles(files) {
        const added = files.filter(isMediaFile).map(file => ({
            file, name: file.name.replace(/\.[^/.]+$/, '').toUpperCase(), cover: null
        }));
        if (!added.length) {
            if (pendingHistory) {
                pendingHistory = null;
                const notice = document.getElementById('libraryNotice');
                notice.textContent = 'No supported media file was selected.';
                notice.hidden = false;
            }
            return;
        }
        for (const track of added) {
            tracks.push(track);
            activeTracks.add(track);
        }
        navigation.reset();
        const requested = pendingHistory && added.find(track => fileKey(track.file) === pendingHistory);
        const notice = document.getElementById('libraryNotice');
        notice.hidden = !pendingHistory || !!requested;
        if (pendingHistory && !requested) notice.textContent = 'The selected file does not match the history entry.';
        pendingHistory = null;
        if (requested) load(tracks.indexOf(requested));
        else if (current === -1) load(0);
        else render();
        added.forEach(track => {
            if (track.artRequested) return;
            readMetadata(track.file).then(metadata => applyMetadata(track, metadata)).catch(() => {});
        });
    }

    controls.showModes(shuffle, loop);
    controls.showState(false);
    controls.showTime(0, 0);
    controls.showDuration(0);
    view.setCover(null);
})();
