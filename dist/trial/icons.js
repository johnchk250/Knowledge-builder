(function (root) {
  'use strict';

  const PATHS = {
    studio: '<path d="M12 2.5L20.5 7.4v9.2L12 21.5l-8.5-4.9V7.4L12 2.5z"/><path d="M12 2.5v9.5m8.5-4.6L12 12M3.5 7.4L12 12"/>',
    campus3d: '<path d="M12 2.5L20.5 7.4v9.2L12 21.5l-8.5-4.9V7.4L12 2.5z"/><path d="M12 12l8.5-4.6M12 12v9.5M12 12L3.5 7.4"/>',
    transit2d: '<circle cx="5" cy="7" r="2.2"/><circle cx="19" cy="7" r="2.2"/><circle cx="19" cy="17" r="2.2"/><circle cx="5" cy="17" r="2.2"/><path d="M7.2 7h9.6M7.2 17h9.6M9.5 7c2.5 0 2.5 10 5 10"/>',
    elevation: '<path d="M3 19h18M4 16l5-1 4-5 4-1 3-4"/><circle cx="9" cy="15" r="1.4"/><circle cx="13" cy="10" r="1.4"/><circle cx="20" cy="5" r="1.4"/>',
    circuit: '<path d="M4 7h6v10H4zM14 5h6v5h-6zM14 14h6v5h-6z"/><path d="M10 10h2V7.5h2M10 14h2v2.5h2"/>',
    triage: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    cad: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h4v4H8zM14 13h3M14 16h2"/>',
    conflict: '<path d="M12 3L2.8 19.5h18.4L12 3z"/><path d="M12 9.5v4.5M12 16.8v.4"/>',
    search: '<circle cx="11" cy="11" r="6.8"/><path d="M20 20l-4-4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>',
    layers: '<path d="M12 3L3 8l9 5 9-5-9-5z"/><path d="M3 12l9 5 9-5M3 16l9 5 9-5"/>',
    classic: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    tree: '<path d="M4 6h16M4 12h10M4 18h14"/>',
    section: '<path d="M4 12h16M8 4v6M16 14v6"/><path d="M7 7l3-3M14 20l3-3"/>',
    xray: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M8 9.5h8v5H8z" stroke-dasharray="2 2"/>',
    explode: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
    blast: '<circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="12" r="6.2" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="9.6" stroke-dasharray="2 3"/>',
    dualStream: '<path d="M4 7h6c2 0 2 5 4 5h6M4 17h6c2 0 2-5 4-5h6"/><path d="M18 5l2.5 2-2.5 2M18 15l2.5 2-2.5 2"/>',
    watch: '<path d="M12 3l2.6 5.3 5.9.8-4.2 4.1 1 5.8L12 16.3 6.7 19l1-5.8L3.5 9.1l5.9-.8L12 3z"/>',
    log: '<path d="M12 5v14M5 12h14"/>',
    compare: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M12 3v18"/>',
    zoomIn: '<circle cx="11" cy="11" r="6.5"/><path d="M11 8v6M8 11h6M19.5 19.5l-3.6-3.6"/>',
    zoomOut: '<circle cx="11" cy="11" r="6.5"/><path d="M8 11h6M19.5 19.5l-3.6-3.6"/>',
    fit: '<path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4"/>',
    play: '<path d="M7 5l12 7-12 7V5z"/>',
    pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    warning: '<path d="M12 4L3 20h18L12 4z"/><path d="M12 10v4.5M12 17.3v.4"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    upload: '<path d="M12 16V4m0 0l-4 4m4-4l4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    download: '<path d="M12 4v12m0 0l-4-4m4 4l4-4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    material: '<path d="M3 16l5-6 4 3 5-6 4 4v5H3z"/>',
    mechanical: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
    electrical: '<path d="M13 2L4.5 13.5H11L10 22l9.5-12H13L13 2z"/>',
    utility: '<path d="M12 3s6 6.8 6 11a6 6 0 1 1-12 0c0-4.2 6-11 6-11z"/>',
    control: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 10h2m4 0h2M8 14h8"/>',
    dive: '<path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"/>',
    breakdown: '<path d="M12 2l7 4v5l-7 4-7-4V6l7-4z"/><path d="M5 15l7 4 7-4M12 11v4"/>',
    parts: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    ruler: '<path d="M3 17l14-14 4 4L7 21H3v-4zM14 6l2 2M11 9l2 2M8 12l2 2"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V4h9l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    chevRight: '<path d="M9 6l6 6-6 6"/>',
    chevDown: '<path d="M6 9l6 6 6-6"/>',
    focus: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'
  };

  function icon(name, size = 16, cls = '') {
    const body = PATHS[name] || PATHS.studio;
    return `<svg class="ct-svg ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function hydrate(rootEl = document) {
    rootEl.querySelectorAll('[data-icon]').forEach(el => {
      const sz = Number(el.dataset.iconSize) || (el.classList.contains('ct-rail-ico') ? 19 : 16);
      el.innerHTML = icon(el.dataset.icon, sz);
    });
  }

  root.ContinuumIcons = { icon, hydrate, PATHS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
