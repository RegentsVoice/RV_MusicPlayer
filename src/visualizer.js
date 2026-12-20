(function(root) {
    const modes = ['spectrum', 'waveform'];

    function createVisualizer(canvas, analyser, isPlaying) {
        const ctx = canvas.getContext('2d');
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const frequency = new Uint8Array(analyser.frequencyBinCount);
        const waveform = new Uint8Array(analyser.fftSize || 512);
        let mode = 'spectrum';
        const color = '#ff6a00';
        let frame = null;
        let width = 300;
        let height = 150;
        let dpr = 1;

        function resize() {
            const rect = canvas.parentElement.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            width = rect.width;
            height = rect.height;
            dpr = window.devicePixelRatio || 1;
            canvas.width = width * dpr;
            canvas.height = height * dpr;
            canvas.style.width = width + 'px';
            canvas.style.height = height + 'px';
            if (isPlaying() && motion.matches) paint();
        }

        function spectrum() {
            analyser.getByteFrequencyData(frequency);
            const count = Math.min(frequency.length, 64);
            const gap = width / count * .15;
            const barWidth = (width - gap * (count - 1)) / count;
            for (let i = 0; i < count; i++) {
                const barHeight = frequency[i] / 255 * height;
                ctx.fillRect(i * (barWidth + gap), height - barHeight, barWidth, barHeight);
            }
        }

        function wave() {
            analyser.getByteTimeDomainData(waveform);
            ctx.beginPath();
            ctx.lineWidth = 2;
            for (let i = 0; i < waveform.length; i++) {
                const x = i / (waveform.length - 1) * width;
                const y = waveform[i] / 255 * height;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        function paint() {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillStyle = color;
            ctx.strokeStyle = color;
            ctx.shadowBlur = 6;
            ctx.shadowColor = color;
            if (mode === 'waveform') wave();
            else spectrum();
        }

        function draw() {
            frame = null;
            if (!isPlaying()) return;
            paint();
            if (!motion.matches) frame = requestAnimationFrame(draw);
        }

        function start() {
            if (frame === null) draw();
        }

        function stop() {
            if (frame !== null) cancelAnimationFrame(frame);
            frame = null;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }

        function refresh() {
            stop();
            if (isPlaying()) start();
        }

        motion.addEventListener('change', refresh);
        resize();
        window.addEventListener('resize', resize);
        window.addEventListener('load', resize);
        document.addEventListener('visibilitychange', resize);
        if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas.parentElement);
        return {
            start, stop, resize,
            setMode(value) {
                if (modes.includes(value) && value !== mode) { mode = value; refresh(); }
            }
        };
    }

    root.RVPlayer = root.RVPlayer || {};
    root.RVPlayer.createVisualizer = createVisualizer;
})(window);
