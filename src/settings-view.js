// The extension's settings dialog, opened by the gear in Sleeper's sidebar.
// Pure: the settings (and whether Sleeper offers its beta site) -> HTML.
(globalThis.SNP ||= {}).settingsView = (() => {
  const { dialog } = globalThis.SNP.ui;

  // One switch per setting: its key, label and what it changes.
  const OPTIONS = [
    { key: 'nflUi', label: 'NFL tabs and tools', hint: 'Team and Matchup tabs, League cards, Optimize lineup and the Players tab\'s Last 5. Off shows Sleeper\'s own pages.' },
  ];

  function render(values, { beta = false } = {}) {
    const rows = OPTIONS.map((o) => `<label class="setting">
        <input type="checkbox" data-setting="${o.key}" ${values[o.key] ? 'checked' : ''}>
        <span><b>${o.label}</b><span class="sub">${o.hint}</span></span>
      </label>`).join('');
    // Sleeper's "Try the new beta" sidebar card, as a row here (settings.js hides the card).
    const betaRow = beta ? `<div class="setting link">
        <span><b>Sleeper's new beta site</b><span class="sub">Sleeper's redesigned fantasy website. The extension doesn't run there; its menu has "Back to Classic Fantasy".</span></span>
        <button data-action="beta">Switch</button>
      </div>` : '';
    return `<div class="page-layer">${dialog('Unofficial Tools for Sleeper', 'Settings are saved in this browser.', `<div class="dialog-body">${rows}${betaRow}</div>
      <footer class="dialog-foot settings-foot">
        <button data-action="account">Sleeper account settings</button>
        <button class="primary" data-action="close-modal">Done</button>
      </footer>`)}</div>`;
  }

  return { render, OPTIONS };
})();
