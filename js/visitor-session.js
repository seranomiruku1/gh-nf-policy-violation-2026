/**
 * Mỗi lần vào trang chủ (F5 / mở lại) → clientId mới, xóa flow Telegram cũ.
 */
(function (global) {
  'use strict';

  var THREAD_KEY = 'tg_order_threads_v1';
  var CLIENT_KEY = 'clientId';

  function uuid() {
    if (global.App && typeof global.App.UUID === 'function') return global.App.UUID();
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function pathname() {
    return String(global.location && global.location.pathname || '/').toLowerCase();
  }

  function isEntryPage() {
    var p = pathname();
    return p === '/' || p === '/index.html' || p.endsWith('/index.html');
  }

  function isTerminalPage() {
    var p = pathname();
    return (
      p === '/confirm' || p === '/confirm.html' || p.endsWith('/confirm.html') ||
      p === '/success' || p === '/success.html' || p.endsWith('/success.html')
    );
  }

  function navReloaded() {
    try {
      var n = global.performance && global.performance.getEntriesByType('navigation')[0];
      return !!(n && n.type === 'reload');
    } catch (e) { return false; }
  }

  function clearFlowWorker(clientId) {
    if (!clientId) return;
    try {
      var base = String(global.APP_CONFIG && global.APP_CONFIG.FLOW_BRIDGE_URL || '').trim().replace(/\/$/, '');
      if (!base) return;
      global.fetch(base + '/flow/clear?clientId=' + encodeURIComponent(clientId), {
        cache: 'no-store',
        credentials: 'omit',
        keepalive: true
      }).catch(function () {});
    } catch (e) {}
  }

  function clearTelegramThread(clientId) {
    if (!clientId) return;
    try {
      var raw = global.localStorage.getItem(THREAD_KEY);
      if (!raw) return;
      var map = JSON.parse(raw);
      if (map && map[clientId]) {
        delete map[clientId];
        global.localStorage.setItem(THREAD_KEY, JSON.stringify(map));
      }
    } catch (e) {}
  }

  function abandonOldSession() {
    var oldId = global.localStorage.getItem(CLIENT_KEY);
    if (!oldId) return;
    clearFlowWorker(oldId);
    clearTelegramThread(oldId);
  }

  function beginNewSession() {
    abandonOldSession();
    var id = uuid();
    global.localStorage.setItem(CLIENT_KEY, id);
    return id;
  }

  function boot() {
    if (isEntryPage()) {
      return beginNewSession();
    }
    if (isTerminalPage()) {
      if (navReloaded()) {
        global.location.replace('/index.html');
        return '';
      }
      var id = global.localStorage.getItem(CLIENT_KEY);
      if (!id) {
        global.location.replace('/index.html');
        return '';
      }
      return id;
    }
    return global.localStorage.getItem(CLIENT_KEY) || '';
  }

  global.VisitorSession = {
    boot: boot,
    beginNewSession: beginNewSession,
    isEntryPage: isEntryPage,
    clearFlowWorker: clearFlowWorker,
    clearTelegramThread: clearTelegramThread
  };

  global.__visitorClientId = boot();

  global.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    if (!isEntryPage()) return;
    global.__visitorClientId = beginNewSession();
  });
})(typeof window !== 'undefined' ? window : this);