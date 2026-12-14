(() => {
  'use strict';

  const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
  const $ = (id) => document.getElementById(id);

  const Ledger = {
    async get() {
      const raw = await window.miniappsAI?.storage?.getItem('evidence_ledger');
      return raw ? JSON.parse(raw) : [];
    },
    async save(evidence) {
      const data = await this.get();
      const entry = {
        id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        ...evidence
      };
      data.unshift(entry);
      await window.miniappsAI?.storage?.setItem('evidence_ledger', JSON.stringify(data));
      return entry;
    },
    async clear() {
      await window.miniappsAI?.storage?.removeItem('evidence_ledger');
    }
  };

  window.LabLedger = Ledger;
})();
