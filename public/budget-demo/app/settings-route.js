(function markSettingsRouteBeforePaint(global, document) {
  'use strict';

  if (global.history.state?.copylichHistoryLayer === 'settings' || new URLSearchParams(global.location.search).get('openSettings') === 'true') {
    document.documentElement.classList.add('settings-route-pending');
  }
})(window, document);
