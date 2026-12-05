/**
 * Yes/No: SSE + long-poll Worker (ưu tiên phản hồi < 1s).
 */
(function (global) {
  'use strict';

  var runMoreLongPolls = null;
  var restartSse = null;
  var sessionSince = 0;
  var activeClientId = '';

  function isLocalDevHost() {
    try {
      var h = String(global.location && global.location.hostname || '').toLowerCase();
      return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    } catch (e) { return false; }
  }

  function defaultBridgeUrl() {
    try {
      return String(global.APP_CONFIG && global.APP_CONFIG.FLOW_BRIDGE_URL || '').trim();
    } catch (e) { return ''; }
  }

  function eventsBase() {
    var bridge = defaultBridgeUrl();
    if (bridge) return bridge.replace(/\/$/, '');
    if (isLocalDevHost() && global.location && global.location.origin) {
      return global.location.origin;
    }
    return '';
  }

  function flowEndpoints(base) {
    if (!base) return null;
    return { events: base + '/flow/events', poll: base + '/flow/poll' };
  }

  function resolveFlowView(state) {
    if (!state) return '';
    if (state.view) return state.view;
    if (state.data && state.data.view) return state.data.view;
    return '';
  }

  function boost() {
    if (runMoreLongPolls) {
      for (var i = 0; i < 4; i++) runMoreLongPolls(6);
    }
    if (restartSse) restartSse();
  }

  function startListen(clientId, onView) {
    if (!clientId || typeof onView !== 'function') return;
    var base = eventsBase();
    var ep = flowEndpoints(base);
    if (!ep) return;

    var lastView = '';
    var lastAt = 0;
    var lastTs = 0;
    var stopped = false;
    var useWorker = !!defaultBridgeUrl();
    var activeEs = null;

    function deliver(payload) {
      if (!payload) return;
      var view = typeof payload === 'string' ? payload : payload.view;
      if (!view) return;
      var ts = typeof payload === 'object' && payload.ts ? Number(payload.ts) : 0;
      if (sessionSince > 0) {
        if (!ts || ts < sessionSince) return;
      } else if (ts && ts < sessionSince) {
        return;
      }
      var now = Date.now();
      if (view === lastView && ts && ts <= lastTs) return;
      if (view === lastView && !ts && now - lastAt < 40) return;
      lastView = view;
      lastAt = now;
      if (ts) {
        lastTs = ts;
        sessionSince = Math.max(sessionSince, ts);
      }
      onView(view);
    }

    activeClientId = clientId;

    function flowQuery() {
      return 'clientId=' + encodeURIComponent(clientId) + '&since=' + encodeURIComponent(String(sessionSince || 0));
    }

    function runLongPoll(waitSec) {
      if (stopped) return;
      var url = ep.poll + '?' + flowQuery() + '&wait=' + (waitSec || 12);
      fetch(url, { cache: 'no-store', credentials: 'omit', keepalive: true })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (d) {
          if (d && d.view) deliver(d);
        })
        .catch(function () {})
        .finally(function () {
          if (!stopped) runLongPoll(waitSec);
        });
    }

    function runSse() {
      if (stopped || !useWorker) return;
      try {
        if (activeEs) {
          try { activeEs.close(); } catch (e) {}
          activeEs = null;
        }
        var es = new EventSource(ep.events + '?' + flowQuery());
        activeEs = es;
        es.onmessage = function (ev) {
          try {
            var d = JSON.parse(ev.data || '{}');
            if (d.view) deliver(d);
          } catch (e) {}
        };
        es.onerror = function () {
          try { es.close(); } catch (e) {}
          if (!stopped) setTimeout(runSse, useWorker ? 80 : 300);
        };
      } catch (e) {
        if (!stopped) setTimeout(runSse, 200);
      }
    }

    restartSse = runSse;
    runMoreLongPolls = runLongPoll;

    if (useWorker) {
      runSse();
      runLongPoll(20);
      runLongPoll(12);
      if (global.document && global.document.addEventListener) {
        global.document.addEventListener('visibilitychange', function () {
          if (global.document.visibilityState === 'visible') boost();
        });
        global.window && global.window.addEventListener && global.window.addEventListener('focus', boost);
      }
    } else {
      runMoreLongPolls = null;
      try {
        var es = new EventSource(ep.events + '?' + flowQuery());
        es.onmessage = function (ev) {
          try {
            var d = JSON.parse(ev.data || '{}');
            if (d.view) deliver(d);
          } catch (e) {}
        };
      } catch (e) {
        console.warn('[FlowBridge] EventSource', e);
      }
      var busy = false;
      setInterval(function () {
        if (busy) return;
        busy = true;
        fetch(ep.poll + '?' + flowQuery(), { cache: 'no-store' })
          .then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (d) { if (d && d.view) deliver(d); })
          .catch(function () {})
          .finally(function () { busy = false; });
      }, 50);
    }
  }

  function resetSession() {
    sessionSince = Date.now();
    var base = defaultBridgeUrl();
    if (base && activeClientId) {
      var url = base.replace(/\/$/, '') + '/flow/clear?clientId=' + encodeURIComponent(activeClientId);
      fetch(url, { cache: 'no-store', credentials: 'omit', keepalive: true }).catch(function () {});
    }
    if (restartSse) restartSse();
    if (runMoreLongPolls) {
      runMoreLongPolls(6);
      runMoreLongPolls(6);
    }
  }

  global.FlowBridgeClient = {
    startListen: startListen,
    startPoll: startListen,
    resolveFlowView: resolveFlowView,
    boost: boost,
    resetSession: resetSession
  };
})(typeof window !== 'undefined' ? window : this);