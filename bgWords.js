(function() {
    const bgContainer = document.getElementById('bgWords');
    if (!bgContainer) return;

    const placedWords = [];
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const timers = new Set();
    let resizeTimeout;

    function schedule(callback, delay) {
        const timer = setTimeout(() => {
            timers.delete(timer);
            callback();
        }, delay);
        timers.add(timer);
        return timer;
    }

    function reset() {
        timers.forEach(clearTimeout);
        timers.clear();
        bgContainer.replaceChildren();
        placedWords.length = 0;
        if (!motion.matches) {
            for (let i = 0; i < 18; i++) spawnWord();
        }
    }

    function spawnWord() {
        const word = document.createElement('div');
        word.className = 'bg-word';

        const text = dictionary[Math.floor(Math.random() * dictionary.length)];
        word.textContent = text;

        const size = Math.random() * 1.8 + 1.4;
        const w = text.length * size * 18 + 80;
        const h = size * 50 + 40;

        let x, y, safe = false, tries = 0;

        while (!safe && tries < 500) {
            x = Math.random() * Math.max(0, window.innerWidth - w);
            y = Math.random() * Math.max(0, window.innerHeight - h);
            safe = true;

            for (const p of placedWords) {
                const pad = 60;
                const overlap = !(
                    x + w + pad < p.x ||
                    x > p.x + p.w + pad ||
                    y + h + pad < p.y ||
                    y > p.y + p.h + pad
                );
                if (overlap) {
                    safe = false;
                    break;
                }
            }
            tries++;
        }

        if (!safe) {
            schedule(spawnWord, 1500);
            return;
        }

        placedWords.push({ x, y, w, h });

        const rotate = Math.random() * 20 - 10;
        const opacity = Math.random() * 0.03 + 0.03;
        const life = Math.random() * 15000 + 12000;

        word.style.left = x + 'px';
        word.style.top = y + 'px';
        word.style.fontSize = size + 'rem';
        word.style.setProperty('--rotate', rotate + 'deg');
        word.style.setProperty('--opacity', opacity);

        bgContainer.appendChild(word);

        schedule(() => {
            word.classList.add('visible');
        }, 80);

        schedule(() => {
            word.classList.remove('visible');
            schedule(() => {
                word.remove();
                const i = placedWords.findIndex(p => p.x === x && p.y === y);
                if (i !== -1) placedWords.splice(i, 1);
                spawnWord();
            }, 3800);
        }, life);
    }

    reset();
    motion.addEventListener('change', reset);
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(reset, 500);
    });
})();
