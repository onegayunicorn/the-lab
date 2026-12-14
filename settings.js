(() => {
  'use strict';

  const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
  const $ = (id) => document.getElementById(id);

  function text(tag, key, className = '') {
    const node = document.createElement(tag);
    node.textContent = t(key);
    if (className) node.className = className;
    return node;
  }

  function action(id, key, type, statusId, primary = false) {
    const node = document.createElement('button');
    node.type = 'button';
    node.id = id;
    node.dataset.settingsAction = type;
    node.className = primary ? 'button button-primary' : 'button button-quiet';
    node.textContent = t(key);
    node.setAttribute('aria-describedby', statusId);
    return node;
  }

  function card({ titleKey, descriptionKey, controls, statusId }) {
    const section = document.createElement('section');
    section.className = 'settings-card';
    const heading = document.createElement('div');
    heading.className = 'settings-card-header';
    const copy = document.createElement('div');
    copy.append(text('h3', titleKey), text('p', descriptionKey));
    heading.append(copy);
    const actions = document.createElement('div');
    actions.className = 'settings-actions';
    controls.forEach((control) => actions.append(control));
    const feedback = document.createElement('p');
    feedback.id = statusId;
    feedback.className = 'settings-status';
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    section.append(heading, actions, feedback);
    return section;
  }

  function definition(labelKey, valueKey, id = '') {
    const row = document.createElement('div');
    const value = text('dd', valueKey);
    if (id) value.id = id;
    row.append(text('dt', labelKey), value);
    return row;
  }

  function installDelegation(root) {
    if (root.dataset.settingsEvents === 'ready') return;
    root.dataset.settingsEvents = 'ready';
    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-settings-action]');
      if (!button || !root.contains(button)) return;
      const actionName = button.dataset.settingsAction;
      if (['install', 'share', 'fullscreen', 'wake'].includes(actionName)) {
        document.dispatchEvent(new CustomEvent('settings:pwa-action', { detail: actionName }));
      } else if (actionName === 'github') {
        document.dispatchEvent(new CustomEvent('settings:github-action', { detail: 'login' }));
      } else if (actionName === 'push') {
        document.dispatchEvent(new CustomEvent('settings:github-action', { detail: 'push' }));
      } else if (actionName === 'pages') {
        document.dispatchEvent(new CustomEvent('settings:github-action', { detail: 'pages' }));
      }
    });
  }

  function mount() {
    const root = $('settings-root');
    if (!root) return;
    installDelegation(root);
    root.replaceChildren();

    const page = document.createElement('div');
    page.className = 'settings-page';
    const hero = document.createElement('header');
    hero.className = 'settings-hero';
    const title = text('h2', 'settings.title');
    title.id = 'settings-title';
    hero.append(text('p', 'settings.kicker', 'section-kicker'), title, text('p', 'settings.description'));

    const grid = document.createElement('div');
    grid.className = 'settings-grid';
    grid.append(card({
      titleKey: 'settings.nativeTitle',
      descriptionKey: 'settings.nativeDescription',
      statusId: 'settings-pwa-feedback',
      controls: [
        action('settings-install-app-button', 'pwa.install', 'install', 'settings-pwa-feedback', true),
        action('settings-share-app-button', 'pwa.share', 'share', 'settings-pwa-feedback'),
        action('settings-fullscreen-app-button', 'pwa.fullscreen', 'fullscreen', 'settings-pwa-feedback'),
        action('settings-wake-lock-button', 'pwa.keepAwake', 'wake', 'settings-pwa-feedback')
      ]
    }));
    const githubCard = card({
      titleKey: 'settings.githubTitle',
      descriptionKey: 'settings.githubDescription',
      statusId: 'settings-github-feedback',
      controls: [
        action('settings-github-open', 'settings.githubOpen', 'github', 'settings-github-feedback', true),
        action('settings-github-push', 'githubPublisher.push', 'push', 'settings-github-feedback'),
        action('settings-github-pages', 'githubPublisher.deployShort', 'pages', 'settings-github-feedback')
      ]
    });
    const profileHost = document.createElement('div');
    profileHost.className = 'settings-github-profile';
    profileHost.id = 'settings-github-profile';
    githubCard.append(profileHost);
    grid.append(githubCard);

    const runtime = document.createElement('section');
    runtime.className = 'settings-card settings-runtime-card';
    const runtimeHeader = document.createElement('div');
    runtimeHeader.className = 'settings-card-header';
    runtimeHeader.append(text('h3', 'settings.runtimeTitle'));
    const list = document.createElement('dl');
    list.className = 'settings-list';
    list.append(
      definition('settings.repositoryLabel', 'settings.repositoryValue'),
      definition('settings.tokenLabel', 'settings.tokenValue'),
      definition('settings.storageLabel', 'settings.storageValue'),
      definition('settings.offlineLabel', navigator.onLine ? 'settings.onlineValue' : 'settings.offlineValue', 'settings-connection-value')
    );
    runtime.append(runtimeHeader, list);
    grid.append(runtime);
    page.append(hero, grid);
    root.append(page);
    document.dispatchEvent(new CustomEvent('settings:ready'));
  }

  document.addEventListener('DOMContentLoaded', mount);
  document.addEventListener('miniapp:locale-changed', mount);
  const updateConnection = () => {
    const value = $('settings-connection-value');
    if (value) value.textContent = t(navigator.onLine ? 'settings.onlineValue' : 'settings.offlineValue');
  };
  window.addEventListener('online', updateConnection);
  window.addEventListener('offline', updateConnection);
})();
