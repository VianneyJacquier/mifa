/* Mifa : synchronisation entre téléphones via Firebase Firestore, avec un code de connexion. */
(function () {
  'use strict';
  var ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', KEY = 'mifaFamily', LEN = 10;
  var cfg = window.MIFA_FIREBASE || {};

  function configured() {
    var s = String(cfg.apiKey || '') + String(cfg.projectId || '');
    return !!(cfg.apiKey && cfg.projectId && !/COLLEZ|VOTRE|YOUR|XXXX/i.test(s)) && typeof firebase !== 'undefined';
  }
  function norm(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function valid(c) {
    if (!c || c.length !== LEN) return false;
    for (var i = 0; i < c.length; i++) if (ALPHA.indexOf(c[i]) < 0) return false;
    return true;
  }
  function pretty(c) { return c.slice(0, 5) + '-' + c.slice(5); }
  function getCode() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function setCode(c) { try { localStorage.setItem(KEY, c); } catch (e) {} }
  // Le code relie ce téléphone aux données en ligne. Sans lui, un téléphone neuf ou réinitialisé ne peut plus y accéder.
  window.famBlock = function () {
    if (!configured()) return '';
    var c = getCode();
    if (valid(c)) {
      return '<label>Synchronisation</label><div class="m">Code de connexion : <b>' + pretty(c) +
        '</b><br>À noter en lieu sûr : il est indispensable pour retrouver vos données sur un nouveau téléphone.</div>';
    }
    return '<label>Synchronisation</label><div class="m">Ce téléphone n’est pas synchronisé. Faites d’abord une sauvegarde ci-dessous.</div>' +
      '<div class="chips"><button class="chip" id="fam-connect">🔄 Connecter ce téléphone</button></div>';
  };
  window.MifaFamily = {
    linked: function () { return valid(getCode()); },
    connect: function () { ask(openFs(), true).then(function (c) { if (c) location.reload(); }); }
  };

  var store = null;
  function openFs() {
    if (store) return store;
    if (!firebase.apps.length) firebase.initializeApp(cfg);
    store = firebase.firestore();
    try { store.enablePersistence({ synchronizeTabs: true }).catch(function () {}); } catch (e) {}
    return store;
  }

  // Demande le code et vérifie qu'il correspond à des données existantes avant de l'enregistrer.
  function ask(fs, canCancel) {
    return new Promise(function (resolve) {
      var o = document.createElement('div');
      o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fbf3e4;color:#22302f;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto';
      var B = 'display:block;width:100%;box-sizing:border-box;padding:14px;margin:10px 0;border-radius:14px;font-size:17px;border:0;cursor:pointer;';
      o.innerHTML = '<div style="max-width:420px;width:100%"><h1 style="font-size:24px;margin:0 0 10px;text-transform:none;cursor:default">🔗 Connecter ce téléphone</h1>' +
        '<p style="line-height:1.4;margin:0 0 10px">Saisissez le code de connexion (10 caractères). Il est affiché dans ⚙️ sur l’autre téléphone.</p>' +
        '<input id="m-code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX" style="width:100%;box-sizing:border-box;padding:14px;font-size:22px;letter-spacing:2px;text-transform:uppercase;border:2px solid #cfdad9;border-radius:12px;background:#fff;color:#1b2b2b">' +
        '<div id="m-err" style="color:#c62828;min-height:22px;margin-top:6px"></div>' +
        '<button id="m-ok" style="' + B + 'background:#17405a;color:#fff">Connecter</button>' +
        (canCancel ? '<button id="m-back" style="' + B + 'background:#f3ead8;color:#1b2b2b">Annuler</button>' : '') + '</div>';
      document.body.appendChild(o);
      function $(id) { return o.querySelector('#' + id); }
      function err(m) { $('m-err').textContent = m; $('m-ok').disabled = false; }
      if (canCancel) $('m-back').onclick = function () { o.remove(); resolve(null); };
      $('m-ok').onclick = function () {
        var c = norm($('m-code').value);
        if (!valid(c)) { err('Code invalide : 10 lettres ou chiffres.'); return; }
        $('m-ok').disabled = true; $('m-err').textContent = 'Vérification…';
        fs.collection('families').doc(c).collection('config').doc('family').get({ source: 'server' }).then(function (s) {
          if (!s.exists) { err('Aucune donnée ne correspond à ce code.'); return; }
          setCode(c); o.remove(); resolve(c);
        }).catch(function () { err('Vérification impossible : connexion internet nécessaire.'); });
      };
    });
  }

  function makeDb(fs, code) {
    var base = fs.collection('families').doc(code);
    var clean = function (o) { return JSON.parse(JSON.stringify(o)); };
    var noop = function () {};
    var ref = function (p) { var a = p.split('/'); return base.collection(a[0]).doc(a.slice(1).join('/')); };
    // Les écritures sont optimistes : on n'attend pas la confirmation du serveur (utile hors connexion).
    var fire = function (pr) { pr.catch(function (e) { console.error(e); }); return Promise.resolve(); };
    return {
      // Ajoute un document seulement s'il n'existe pas sur le serveur (transaction : échoue hors connexion).
      addMissing: function (p, o) {
        var r = ref(p);
        return fs.runTransaction(function (t) {
          return t.get(r).then(function (s) {
            if (s.exists) return false;
            t.set(r, clean(o));
            return true;
          });
        });
      },
      doc: function (p) {
        var r = ref(p);
        return {
          onSnapshot: function (a, b) { return r.onSnapshot(a, b || noop); },
          set: function (o) { return fire(r.set(clean(o))); },
          update: function (o) { return fire(r.update(clean(o))); },
          delete: function () { return fire(r.delete()); },
          get: function () { return r.get(); }
        };
      },
      collection: function (n) {
        var c = base.collection(n);
        return {
          onSnapshot: function (a, b) { return c.onSnapshot(a, b || noop); },
          add: function (o) { var r = c.doc(); return fire(r.set(clean(o))).then(function () { return r; }); }
        };
      }
    };
  }

  async function getDb() {
    if (!configured()) return null;
    var code = getCode();
    if (code === 'local') return null;
    try {
      var fs = openFs();
      if (!valid(code)) code = await ask(fs, false);
      return makeDb(fs, code);
    } catch (e) { console.error(e); return null; }
  }

  if (typeof window.claude === 'undefined') {
    window.claude = { use: function (n) { return n === 'db' ? getDb() : Promise.resolve(null); } };
  }
})();
