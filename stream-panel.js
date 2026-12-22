// Surge generic panel. Only public service requests and read-only local policy queries.
(function () {
  'use strict';
  const deadline = Date.now() + 4650;
  const UNKNOWN = 'N/A', LOCKED = '未解锁';
  const [list, proxy, ai, preferred] = (typeof $argument === 'string' ? $argument : '')
    .split('~').map(s => s.trim());
  const general = proxy || 'Proxies', intelligence = ai || 'AI';
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Cache-Control': 'no-cache'
  };
  const capture = (s, re) => (re.exec(s) || [])[1] || '';
  const region = s => /^(?!XX|ZZ|EU|UN|UK)[a-z]{2}$/i.test(s) ? s.toUpperCase() : UNKNOWN;
  const ok = r => r && r.status === 200;
  const trace = r => ok(r) ? capture(r.body, /^loc=([A-Z]{2})\s*$/m) : '';

  function disney(r) {
    const code = region(capture(r.body, /"akamaiRegion"\s*:\s*"(\w+)"/i) ||
      capture(r.body, /"location":"([a-z]{2})","(?:pathname|pageId)"/i));
    if (code === UNKNOWN) return UNKNOWN;
    const entry = capture(r.body, new RegExp('"' + code + '":\\{("group":"[^"]+"[^}]*?)\\}'));
    if (!entry) return UNKNOWN;
    return /"marketing":|"parentCountry":/.test(entry) ? code : LOCKED;
  }

  function hbo(r) {
    const code = region(capture(r.cookies, /\bcountryCode=([a-z]{2})\b/i));
    const locales = capture(r.body, /"availableLocales"\s*:\s*\[([^\]]+)\]/);
    if (code === UNKNOWN || !locales.includes('"us/en"')) return UNKNOWN;
    let market = code.toLowerCase();
    const territories = capture(r.body, /"territory":\{([^}]+)\}/);
    market = capture(territories, new RegExp('"([a-z]{2})":\\[[^\\]]*"' + market + '"')) || market;
    return locales.includes('"' + market + '/') ? code : LOCKED;
  }

  function aiRegion(r, geo, name) {
    // The landing page must also be usable. A trace alone says nothing about access.
    if (!ok(geo)) return UNKNOWN;
    if (name === 'Gemini') {
      if (!/BardChatUi/.test(r.body) || !/<title[^>]*>[^<]*Gemini/i.test(r.body)) return UNKNOWN;
      const code = region(capture(geo.body, /"(?:B4pZbd|MgUcDb)":"([A-Z]{2})"/));
      return ['CN','IR','KP','SY'].includes(code) ? LOCKED : code;
    }
    const code = region(trace(geo));
    if (name === 'Claude') {
      const login = /^30[12378]$/.test(r.status) && /^(?:https:\/\/claude\.ai)?\/login(?:[/?#]|$)/i.test(r.location);
      if (!login && !(ok(r) && /<title[^>]*>[^<]*Claude/i.test(r.body))) return UNKNOWN;
    } else if (!ok(r) || !/<title[^>]*>[^<]*ChatGPT/i.test(r.body)) return UNKNOWN;
    return ['CN','HK','MO','RU','IR','KP'].includes(code) ? LOCKED : code;
  }

  // Each parser returns a country code, explicit regional refusal, or insufficient evidence.
  const services = {
    'YouTube': ['www.youtube.com/premium', r => /YouTube Premium/i.test(r.body)
      ? region(capture(r.body, /"GL"\s*:\s*"([A-Z]{2})"/)) : UNKNOWN],
    'Netflix': ['www.netflix.com/title/70143836', r => {
      const available = capture(r.body, /"isAvailable"\s*:\s*(true|false)\s*,\s*"isOriginal"/);
      if (available === 'false') return LOCKED;
      return available === 'true' ? region(capture(r.body, /"id":"([A-Z]{2})","countryName"/) ||
        capture(r.body, /"country":"([A-Z]{2})"/)) : UNKNOWN;
    }],
    'Disney+': ['www.disneyplus.com/', disney],
    'Apple TV+': ['tv.apple.com/', r => /tvs\.sbd\.4000/.test(r.body)
      ? region(capture(r.body, /"storefront"\s*:\s*"([a-z]{2})"/i)) : UNKNOWN],
    'Prime Video': ['www.primevideo.com/', r => /"isServiceRestricted"\s*:\s*true/.test(r.body)
      ? LOCKED : region(capture(r.body, /"currentTerritory"\s*:\s*"([A-Z]{2})"/))],
    'HBO Max': ['www.hbomax.com/', hbo],
    'Spotify': ['www.spotify.com/premium/', r => region(capture(r.body,
      /"country":"([A-Z]{2})","(?:direction|locale)"/))],
    'ChatGPT': ['chatgpt.com/', aiRegion, 'chatgpt.com/cdn-cgi/trace'],
    'Claude': ['claude.ai/', aiRegion, 'claude.ai/cdn-cgi/trace'],
    'Gemini': ['gemini.google.com/app', aiRegion, 'www.google.com/preferences'],
    'TikTok': ['www.tiktok.com/explore', r => region(capture(r.body,
      /"webapp\.app-context"\s*:\s*\{[^}]{0,800}?"region"\s*:\s*"([A-Z]{2})"/))],
    'Twitch': ['www.twitch.tv/', r => /<title[^>]*>[^<]*Twitch/i.test(r.body)
      ? region(capture(r.cookies, /\btwitch\.lohp\.countryCode=([A-Z]{2})\b/i)) : UNKNOWN]
  };

  function classify(name, r, geo) {
    if (!r || r.status >= 500 || r.status === 429) return UNKNOWN;
    if (/cf-chl-|<title[^>]*>\s*(?:Just a moment|Access Denied|Robot Check|Captcha)/i.test(r.body.slice(0, 12000))) return UNKNOWN;
    if (r.status === 451 || /\/(?:unsupported-country|region-blocked|unavailable-in-your-region)\b/i.test(r.location) ||
        /"code"\s*:\s*"unsupported_country(?:_region_territory)?"|"(?:isGeoBlocked|isRegionBlocked)"\s*:\s*true/i.test(r.body) ||
        /(?:YouTube Premium|Netflix|Disney\+|Apple TV\+?|Prime Video|HBO Max|Spotify|ChatGPT|Claude|Gemini|TikTok|Twitch) (?:isn['’]t|is not) (?:yet )?available in (?:your|this) (?:country|region|location)/i.test(r.body)) return LOCKED;
    if (!ok(r) && name !== 'Claude') return UNKNOWN;
    return services[name][1](r, geo, name);
  }

  const names = Object.keys(services);
  const selected = list ? list.split(/[|,]/).map(s => names.find(n =>
    n.toLowerCase() === s.trim().toLowerCase())).filter(Boolean) : names;
  const rows = Array.from(new Set(selected), (name, order) => ({
    name, order, state: UNKNOWN, route: '未发出'
  }));
  let finished = false, remaining = rows.length;
  function render() {
    if (finished) return;
    finished = true;
    const rank = row => row.state === LOCKED ? 0 : row.state === UNKNOWN ? 1 : 2;
    rows.sort((a,b) => rank(a) - rank(b) || a.order - b.order);
    const now = new Date(), pad = n => ('0' + n).slice(-2);
    const stamp = [now.getFullYear(), pad(now.getMonth()+1), pad(now.getDate())].join('-') +
      ' ' + [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join(':');
    const lines = rows.map(r => r.name + '  ' + (rank(r) === 2 ? '已解锁 ' : '') +
      r.state + '  [' + r.route.replace(/[\r\n]/g, ' ') + ']');
    if (!lines.length) lines.push('请检查 services 参数');
    $done({
      title: '流媒体解锁检测', icon: 'play.tv.fill',
      'icon-color': rows.some(r => r.state === LOCKED) ? '#FF9500' :
        rows.length && rows.every(r => rank(r) === 2) ? '#34C759' : '#8E8E93',
      content: ['上次检测 ' + stamp].concat(lines).join('\n')
    });
  }

  function request(path, policy, follow, callback) {
    try {
      $httpClient.get({
        url: 'https://' + path, headers, policy, timeout: 2,
        'auto-redirect': follow, 'auto-cookie': false
      }, (error, response, data) => {
        if (finished) return;
        if (error || !response) return callback(null);
        const fields = response.headers || {};
        const header = key => String(fields[Object.keys(fields).find(k => k.toLowerCase() === key)] || '');
        callback({ status: Number(response.status), body: typeof data === 'string' ? data : '',
          location: header('location'), cookies: header('set-cookie') });
      });
    } catch (_) { callback(null); }
  }

  function run(row, routes, attempt) {
    if (finished) return;
    const route = routes[attempt] || routes[0];
    if (!route || Date.now() >= deadline) {
      if (!--remaining) render();
      return;
    }
    row.route = route.label;
    const [path, , extra] = services[row.name];
    let settled = false, primary, geo;
    // JavaScriptCore may lack clearTimeout. Ignore stale callbacks instead.
    function settle(result) {
      if (finished || settled) return;
      settled = true;
      if (result === UNKNOWN && !attempt) return run(row, routes, 1);
      row.state = result;
      if (!--remaining) render();
    }
    function check() {
      if (finished || settled || primary === undefined) return;
      let result = UNKNOWN;
      try { result = classify(row.name, primary, geo); } catch (_) {}
      if (extra && primary && geo === undefined && result !== LOCKED) return;
      settle(result);
    }
    setTimeout(() => settle(UNKNOWN), Math.min(2100, deadline - Date.now()));
    request(path, route.policy, row.name !== 'Claude', r => { primary = r; check(); });
    if (extra && !settled) request(extra, route.policy, true, r => { geo = r; check(); });
  }

  // Resolve the full Proxies membership, not just its currently selected exit.
  function candidates(info, groups, avoided) {
    const all = new Set(info['policy-groups']);
    const members = group => {
      const g = groups[group];
      const values = Array.isArray(g) ? g : g && (g.policies || g.proxies);
      return Array.isArray(values) ? values.map(v => typeof v === 'string' ? v : v && v.name) : null;
    };
    const blocked = new Set(avoided), seen = new Set();
    function exclude(group) {
      if (seen.has(group)) return true;
      seen.add(group);
      const nodes = members(group);
      if (!nodes || !nodes.length) return false;
      return nodes.every(n => {
        if (!n) return false;
        blocked.add(n);
        return !all.has(n) || exclude(n);
      });
    }
    if (!all.has(general) || !exclude(general)) return [];
    const pool = new Map();
    function add(name, policy, group) {
      if (!name || !policy || blocked.has(name) || blocked.has(policy) || all.has(name) ||
          /^(?:DIRECT|REJECT.*|PROXY|FINAL|SYSTEM|SUBSTITUTE|FAILED)$/i.test(name)) return;
      if (!pool.has(name)) pool.set(name, { name, policy, group });
    }
    for (const n of info.proxies || []) add(n, n, '');
    for (const p of info['external-policies'] || []) {
      if (!seen.has(p.group)) add(p.name, p.identifier, p.group);
    }
    const choices = [], used = new Set();
    function collect(name, group) {
      if (used.has(name) || seen.has(name)) return;
      used.add(name);
      if (all.has(name)) {
        for (const child of members(name) || []) collect(child, name);
      } else if (pool.has(name)) {
        const p = pool.get(name), source = group || p.group;
        choices.push({ policy: p.policy, label: (source ? source + ' → ' : '节点 ') + name });
      }
    }
    if (preferred && preferred.toLowerCase() !== 'auto') collect(preferred);
    else {
      if (all.has('TikTok')) collect('TikTok');
      for (const n of pool.keys()) collect(n);
    }
    return choices;
  }

  function read(path, done, retry) {
    let returned = false;
    function accept(data) {
      if (returned || finished) return;
      returned = true;
      if ((!data || data.error) && !retry) return read(path, done, true);
      done(data && !data.error ? data : {});
    }
    setTimeout(() => accept(null), 175);
    const params = path === '/v1/policies' && tik ? { include_external: true } : {};
    try { $httpAPI('GET', path, params, accept); } catch (_) { accept(null); }
  }
  if (!rows.length) return render();
  setTimeout(render, Math.max(0, deadline - Date.now()));
  const tik = rows.find(r => r.name === 'TikTok');
  let info, groups, avoided;
  function startTikTok() {
    if (!tik || !info || !groups || !avoided) return;
    let routes = [];
    try { routes = candidates(info, groups, avoided); } catch (_) {}
    run(tik, routes, 0);
  }
  if (tik) {
    read('/v1/policy_groups', data => { groups = data; startTikTok(); });
    read('/v1/policies/avoided', data => { avoided = data.policies || []; startTikTok(); });
  }
  read('/v1/policies', data => {
    info = data;
    for (const row of rows) {
      if (row === tik) continue;
      const policy = services[row.name][2] ? intelligence : general;
      const exists = Array.isArray(info['policy-groups']) && info['policy-groups'].includes(policy);
      if (!exists) row.route = policy + ' 未发出';
      run(row, exists ? [{ policy, label: policy }] : [], 0);
    }
    startTikTok();
  });
})();
