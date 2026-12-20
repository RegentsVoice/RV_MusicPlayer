(function(root) {
    function traverseDataTransferItems(items) {
        return new Promise((resolve) => {
            const files = [];
            const readEntry = (entry) => {
                return new Promise((resolveEntry) => {
                    if (entry.isFile) {
                        entry.file(file => { files.push(file); resolveEntry(); }, () => resolveEntry());
                    } else if (entry.isDirectory) {
                        const reader = entry.createReader();
                        const readEntries = () => {
                            reader.readEntries(entries => {
                                if (entries.length === 0) resolveEntry();
                                else Promise.all(entries.map(e => readEntry(e))).then(readEntries);
                            }, () => resolveEntry());
                        };
                        readEntries();
                    } else resolveEntry();
                });
            };
            const promises = [];
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.kind === 'file') {
                    const entry = item.webkitGetAsEntry();
                    if (entry) promises.push(readEntry(entry));
                }
            }
            Promise.all(promises).then(() => resolve(files));
        });
    }

    function extractVideoCover(file) {
        return new Promise(resolve => {
            const video = document.createElement('video');
            const url = URL.createObjectURL(file);
            let finished = false;
            const timer = setTimeout(() => finish(null), 5000);
            function finish(cover) {
                if (finished) {
                    if (cover) URL.revokeObjectURL(cover);
                    return;
                }
                finished = true;
                clearTimeout(timer);
                video.pause();
                video.removeAttribute('src');
                video.load();
                URL.revokeObjectURL(url);
                resolve(cover);
            }
            video.preload = 'auto';
            video.muted = true;
            video.playsInline = true;
            video.addEventListener('loadeddata', () => {
                if (finished) return;
                try {
                    const canvas = document.createElement('canvas');
                    const width = video.videoWidth || 320;
                    const height = video.videoHeight || 180;
                    const scale = Math.min(1, 640 / width);
                    canvas.width = Math.round(width * scale);
                    canvas.height = Math.round(height * scale);
                    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
                    canvas.toBlob(blob => finish(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', .8);
                } catch { finish(null); }
            }, { once: true });
            video.addEventListener('error', () => finish(null), { once: true });
            video.src = url;
        });
    }

    function readText(bytes, encoding) {
        try {
            let charset = ['iso-8859-1', 'utf-16le', 'utf-16be', 'utf-8'][encoding];
            if (!charset) return '';
            if (encoding === 1 && bytes[0] === 0xfe && bytes[1] === 0xff) charset = 'utf-16be';
            return new TextDecoder(charset).decode(bytes).replace(/\0.*$/s, '').trim();
        } catch { return ''; }
    }

    async function readId3(file) {
        const result = {};
        try {
            const syncSize = (data, pos) => (data[pos] & 127) * 2097152 +
                (data[pos + 1] & 127) * 16384 + (data[pos + 2] & 127) * 128 + (data[pos + 3] & 127);
            const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
            const bytes = header[0] === 73 && header[1] === 68 && header[2] === 51
                ? new Uint8Array(await file.slice(0, Math.min(10 + syncSize(header, 6), 2 * 1024 * 1024)).arrayBuffer())
                : header;
            if (bytes[0] === 73 && bytes[1] === 68 && bytes[2] === 51 &&
                (bytes[3] === 3 || bytes[3] === 4) && !(bytes[5] & 0x80)) {
                let pos = 10;
                if (bytes[5] & 0x40) {
                    const size = bytes[3] === 4 ? syncSize(bytes, pos) :
                        new DataView(bytes.buffer).getUint32(pos);
                    pos += bytes[3] === 4 ? size : size + 4;
                }
                const end = Math.min(bytes.length, 10 + syncSize(bytes, 6));
                const fields = { TIT2: 'title', TPE1: 'artist', TALB: 'album' };
                while (pos + 10 <= end) {
                    const id = String.fromCharCode(...bytes.slice(pos, pos + 4));
                    if (!/^[A-Z0-9]{4}$/.test(id)) break;
                    const size = bytes[3] === 4 ? syncSize(bytes, pos + 4) :
                        new DataView(bytes.buffer).getUint32(pos + 4);
                    if (!size || pos + 10 + size > end) break;
                    if (fields[id] && bytes[pos + 9] === 0) {
                        result[fields[id]] = readText(bytes.slice(pos + 11, pos + 10 + size), bytes[pos + 10]);
                    }
                    pos += 10 + size;
                }
            }
            if (!result.title && !result.artist && !result.album && file.size >= 128) {
                const tail = new Uint8Array(await file.slice(-128).arrayBuffer());
                if (String.fromCharCode(...tail.slice(0, 3)) === 'TAG') {
                    result.title = readText(tail.slice(3, 33), 0);
                    result.artist = readText(tail.slice(33, 63), 0);
                    result.album = readText(tail.slice(63, 93), 0);
                }
            }
        } catch {}
        return result;
    }

    async function extractMetadata(file, includeCover = true) {
        let tags = {};
        if (typeof jsmediatags !== 'undefined') {
            tags = await new Promise(resolve => {
                const timeout = setTimeout(() => resolve({}), 5000);
                try {
                    new jsmediatags.Reader(file).setTagsToRead(
                        includeCover ? ['title', 'artist', 'album', 'picture'] : ['title', 'artist', 'album']
                    ).read({
                        onSuccess: tag => { clearTimeout(timeout); resolve(tag.tags || {}); },
                        onError: () => { clearTimeout(timeout); resolve({}); }
                    });
                } catch { clearTimeout(timeout); resolve({}); }
            });
        }
        const fallback = tags.title || tags.artist || tags.album ? {} : await readId3(file);
        let cover = null;
        if (includeCover && tags.picture?.data?.length) {
            try {
                const blob = new Blob([new Uint8Array(tags.picture.data)], {
                    type: (tags.picture.format || 'image/jpeg').replace('image/jpg', 'image/jpeg')
                });
                if (blob.size) cover = URL.createObjectURL(blob);
            } catch {}
        }
        if (includeCover && !cover && (file.type.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm)$/i.test(file.name))) {
            cover = await extractVideoCover(file);
        }
        const clean = value => typeof value === 'string' ? value.trim() : '';
        return {
            title: clean(tags.title || fallback.title),
            artist: clean(tags.artist || fallback.artist),
            album: clean(tags.album || fallback.album),
            cover
        };
    }

    function isMediaFile(file) {
        return file.type.startsWith('audio/') || file.type.startsWith('video/') ||
            /\.(mp3|flac|ogg|wav|aac|mp4|m4a|mov|avi|mkv|webm)$/i.test(file.name);
    }

    function createMetadataQueue() {
        const queue = [];
        let active = 0;
        function drain() {
            while (active < 4 && queue.length) {
                const { file, includeCover, resolve, reject } = queue.shift();
                active++;
                extractMetadata(file, includeCover).then(resolve, reject).finally(() => { active--; drain(); });
            }
        }
        const enqueue = (file, includeCover = false, priority = false) => new Promise((resolve, reject) => {
            const job = { file, includeCover, resolve, reject };
            if (priority) queue.unshift(job);
            else queue.push(job);
            drain();
        });
        enqueue.cancel = file => {
            for (let i = queue.length - 1; i >= 0; i--) {
                if (queue[i].file === file) queue.splice(i, 1)[0].resolve(null);
            }
        };
        return enqueue;
    }

    root.RVPlayer = root.RVPlayer || {};
    Object.assign(root.RVPlayer, { isMediaFile, traverseDataTransferItems, extractMetadata, createMetadataQueue });
})(window);
