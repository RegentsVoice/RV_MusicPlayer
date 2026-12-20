(function(root) {
    const visualizers = ['spectrum', 'waveform'];

    function createAppearance(visualizer, settings, onChange) {
        const mode = document.getElementById('visualizerToggle');
        let selectedMode = visualizers.includes(settings.visualizer) ? settings.visualizer : 'spectrum';

        function apply() {
            const label = 'Visualizer: ' + (selectedMode === 'spectrum' ? 'Spectrum' : 'Waveform');
            mode.querySelector('use').setAttribute('href', '#' + selectedMode + '-icon');
            mode.title = label;
            mode.setAttribute('aria-label', 'Switch ' + label);
            mode.setAttribute('aria-pressed', String(selectedMode === 'waveform'));
            visualizer.setMode(selectedMode);
        }

        mode.addEventListener('click', () => {
            selectedMode = selectedMode === 'spectrum' ? 'waveform' : 'spectrum';
            apply();
            onChange();
        });
        apply();
        return { get visualizer() { return selectedMode; } };
    }

    root.RVPlayer = root.RVPlayer || {};
    Object.assign(root.RVPlayer, { createAppearance });
})(window);
