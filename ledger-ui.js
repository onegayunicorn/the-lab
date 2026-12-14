(() => {
  'use strict';

  const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
  const $ = (id) => document.getElementById(id);

  async function renderLedger() {
    const grid = $('ledger-grid');
    if (!grid) return;

    const data = await window.LabLedger.get();
    grid.innerHTML = '';

    if (!data.length) {
      const empty = document.createElement('div');
      empty.className = 'evidence-empty';
      empty.textContent = t('ledger.noEvidence');
      grid.append(empty);
      return;
    }

    data.forEach(entry => {
      const card = document.createElement('div');
      card.className = 'evidence-card';
      
      const time = new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      
      card.innerHTML = `
        <div class="evidence-time">${time}</div>
        <div class="evidence-info">
          <div class="evidence-source">${t(entry.source)}</div>
          <div class="evidence-details">${entry.details}</div>
        </div>
        <div class="evidence-actions">
          <button class="button button-small button-quiet import-ledger-btn" data-id="${entry.id}">${t('ledger.import')}</button>
          <button class="button button-small button-danger delete-ledger-btn" data-id="${entry.id}">${t('ledger.delete')}</button>
        </div>
      `;
      grid.append(card);
    });

    grid.querySelectorAll('.delete-ledger-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.id;
        const current = await window.LabLedger.get();
        const filtered = current.filter(e => e.id !== id);
        await window.miniappsAI?.storage?.setItem('evidence_ledger', JSON.stringify(filtered));
        renderLedger();
      };
    });

    grid.querySelectorAll('.import-ledger-btn').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.id;
        const entry = data.find(e => e.id === id);
        window.dispatchEvent(new CustomEvent('ledger:import', { detail: entry }));
        // Switch to Sim Brain if not already there
        document.dispatchEvent(new CustomEvent('workspace:switch', { detail: 'brain' }));
      };
    });
  }

  function init() {
    const clearBtn = $('ledger-clear-button');
    if (clearBtn) {
      clearBtn.onclick = async () => {
        if (confirm(t('ledger.clear'))) {
          await window.LabLedger.clear();
          renderLedger();
        }
      };
    }

    // Refresh when page is shown
    document.addEventListener('workspace:switch', (e) => {
      if (e.detail === 'ledger') renderLedger();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
