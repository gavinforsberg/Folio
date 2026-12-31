'use strict';

// Apply before the first paint, including when the vault is locked.
const appearance = (() => {
  const system = matchMedia('(prefers-color-scheme: dark)');
  const choices = ['system', 'light', 'dark'];
  let mode = localStorage.getItem('appearance');
  if (!choices.includes(mode)) mode = 'system';
  function apply() {
    document.documentElement.dataset.theme =
      mode === 'system' ? (system.matches ? 'dark' : 'light') : mode;
  }
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('change', (event) => {
    if (event.target.id !== 'appearance' || !choices.includes(event.target.value)) return;
    mode = event.target.value;
    localStorage.setItem('appearance', mode);
    apply();
  });
  return () => `<label class="appearance">Appearance<select id="appearance">
    ${choices.map((choice) => `<option value="${choice}" ${choice === mode ? 'selected' : ''}>${choice[0].toUpperCase() + choice.slice(1)}</option>`).join('')}
    </select></label>`;
})();
