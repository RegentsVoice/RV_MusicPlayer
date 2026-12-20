(function(root) {
    function createMediaSession(actions) {
        const session = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
        if (!session) return { update() {}, state() {}, position() {} };

        const handlers = {
            play: () => actions.play(),
            pause: () => actions.pause(),
            previoustrack: () => actions.previous(),
            nexttrack: () => actions.next(),
            seekbackward: detail => actions.seek(actions.time() - (detail.seekOffset || 10)),
            seekforward: detail => actions.seek(actions.time() + (detail.seekOffset || 10)),
            seekto: detail => { if (Number.isFinite(detail.seekTime)) actions.seek(detail.seekTime); }
        };
        Object.entries(handlers).forEach(([name, handler]) => {
            try { session.setActionHandler(name, handler); } catch {}
        });

        return {
            update(track) {
                if (typeof MediaMetadata === 'undefined') return;
                try {
                    session.metadata = track ? new MediaMetadata({
                        title: track.title || track.name,
                        artist: track.artist || '',
                        album: track.album || '',
                        artwork: track.cover ? [{ src: track.cover }] : []
                    }) : null;
                } catch {}
            },
            state(playing, hasTrack) {
                try { session.playbackState = playing ? 'playing' : hasTrack ? 'paused' : 'none'; } catch {}
            },
            position(duration, time) {
                if (!session.setPositionState) return;
                try {
                    if (Number.isFinite(duration) && duration > 0) {
                        session.setPositionState({ duration, playbackRate: 1, position: Math.max(0, Math.min(duration, time)) });
                    } else session.setPositionState();
                } catch {}
            }
        };
    }

    root.RVPlayer = root.RVPlayer || {};
    root.RVPlayer.createMediaSession = createMediaSession;
})(window);
