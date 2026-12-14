// ==UserScript==
// @name         ChatGPT Conversation Rail
// @namespace    https://github.com/Duro02/chatgpt-ui-scripts
// @version      0.4.15
// @description  Persistent conversation navigation with short marks, previews and on-demand history loading.
// @author       duro
// @license      MIT
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    api.start(root.document);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const ROOTS = ['[data-thread-find-target="conversation"]', '[data-thread-user-message-navigation-content]', 'main'];
  const TURN = '[data-turn-key], [data-testid^="conversation-turn-"]';
  const USER = '[data-user-message-bubble], [data-message-author-role="user"]';
  const RESPONSE = '[data-chatgpt-search-unit-key$=":assistant"], [data-message-author-role="assistant"], .markdown, .prose';
  const PITCH = 10;
  const OVERSCAN = 4;
  const PANEL_INSET = 6;
  const SEARCH_HEADER = 42 + 28;
  const CSS = `
    :host { all:initial; color:var(--text-primary,var(--color-text-primary,#292722)); font:13px/1.5 system-ui,sans-serif;
      --rail-bg:var(--bg-elevated-primary,var(--color-surface-elevated-secondary,#f3f0e9)); --rail-muted:var(--text-tertiary,var(--color-text-tertiary,#87837b));
      --rail-border:var(--border-light,var(--color-border,rgba(128,128,128,.25)));
      --panel-radius:14px; --panel-inset:${PANEL_INSET}px; --card-radius:7px;
      --card-hover:color-mix(in srgb,currentColor 7%,var(--rail-bg)); }
    :host([data-dark]) { color:var(--text-primary,var(--color-text-primary,#eeeae2)); --rail-bg:var(--bg-elevated-primary,var(--color-surface-elevated-secondary,#302f2c)); }
    :host([data-profile-open]) nav,:host([data-profile-open]) .preview,:host([data-profile-open]) .status { display:none !important; }
    * { box-sizing:border-box; }
    nav { position:fixed; right:12px; top:var(--rail-center,45vh); width:28px; z-index:50;
      transform:translateY(-50%); pointer-events:auto; }
    .scroller { max-height:var(--rail-height,320px); overflow-y:auto; overscroll-behavior:contain;
      scrollbar-width:none; contain:layout; }
    nav[data-above] .scroller { mask-image:linear-gradient(transparent,#000 8px); }
    nav[data-below] .scroller { mask-image:linear-gradient(#000 calc(100% - 8px),transparent); }
    nav[data-above][data-below] .scroller { mask-image:linear-gradient(transparent,#000 8px,#000 calc(100% - 8px),transparent); }
    .scroller::-webkit-scrollbar { display:none; }
    .marks { position:relative; }
    button { font:inherit; color:inherit; cursor:pointer; }
    .mark { position:absolute; left:0; right:0; height:var(--rail-pitch,10px); padding:0; border:0; border-radius:6px; background:transparent; }
    .mark::before { content:''; position:absolute; top:var(--rail-stroke-top,4px); right:0; width:20px; height:var(--rail-stroke,2px);
      border-radius:2px; background:var(--rail-muted); opacity:.5; transform:scaleX(.6); transform-origin:right;
      transition:transform 140ms ease,opacity 140ms ease; }
    .mark[data-unloaded]::before { transform:scaleX(.4); opacity:.35; }
    .mark:hover::before { transform:scaleX(.9); opacity:.85; }
    .mark:focus-visible { outline:1px solid currentColor; outline-offset:-1px; }
    .mark:focus-visible::before { transform:scaleX(1); opacity:1; }
    .index::before { background:#cf746b; opacity:.95; transform:scaleX(.75); }
    .index[aria-busy]::before { background:#e39a72; }
    .preview { position:fixed; right:50px; top:var(--preview-top,40vh); width:var(--preview-width,min(300px,calc(100vw - 90px)));
      height:var(--preview-height,118px); z-index:51; color:inherit; pointer-events:auto;
      transition:height 260ms cubic-bezier(.2,.85,.25,1),top 260ms cubic-bezier(.2,.85,.25,1),width 260ms ease; }
    /* A small hit area bridges the gap from the rail into the bubble. */
    .preview::after { content:''; position:absolute; left:100%; width:14px; top:0; height:100%; }
    .preview-window { position:relative; height:100%; overflow:hidden; border-radius:var(--panel-radius);
      background:var(--rail-bg); border:1px solid var(--rail-border); box-shadow:0 8px 24px #0003; }
    .preview-card { position:absolute; left:50%; width:calc(100% - 32px); height:var(--preview-row-height,40px);
      transform:translateX(-50%); padding:var(--preview-row-padding,5px) 8px var(--preview-row-padding,5px) 28px; text-align:left; border:0; border-radius:var(--card-radius);
      background:transparent; color:var(--rail-muted); overflow:hidden;
      transition:top 240ms cubic-bezier(.2,.85,.25,1),height 240ms cubic-bezier(.2,.85,.25,1),
        width 240ms cubic-bezier(.2,.85,.25,1),opacity 180ms ease,background 140ms ease; }
    .preview-card[data-center] { width:calc(100% - var(--panel-inset) * 2); height:var(--preview-center-height,118px);
      padding-top:10px; color:inherit; border-radius:var(--card-radius); }
    .preview[data-expanded] .preview-card[data-center] { background:color-mix(in srgb,currentColor 5%,var(--rail-bg)); }
    .preview[data-expanded] .preview-card:hover { background:var(--card-hover); }
    .preview-card:focus-visible { outline:1px solid currentColor; outline-offset:-2px; }
    .preview:not([data-expanded]) .preview-card:not([data-center]) { opacity:0; pointer-events:none; }
    .preview-number { position:absolute; left:8px; top:9px; font-size:10px; opacity:.55; }
    .prompt,.answer,.preview-label { display:-webkit-box; -webkit-box-orient:vertical; overflow:hidden; white-space:pre-wrap; }
    .prompt { font-weight:600; -webkit-line-clamp:2; }
    .preview-label { font-size:12px; line-height:15px; -webkit-line-clamp:var(--preview-label-lines,2); }
    .answer { margin-top:4px; color:var(--rail-muted); font-size:12px; -webkit-line-clamp:3; }
    .mark[data-preview]::before { transform:scaleX(.9); opacity:.9; }
    .mark[aria-current]::before { transform:scaleX(1); opacity:1; background:currentColor; }
    .search-dock { position:absolute; right:calc(100% + 10px); top:var(--search-top,50%);
      width:var(--search-width,36px); height:var(--search-height,36px); transform:translateY(-50%);
      transition:width 240ms cubic-bezier(.2,.85,.25,1),height 260ms cubic-bezier(.2,.85,.25,1),top 260ms ease; }
    .search-dock::after { content:''; position:absolute; left:100%; top:0; width:12px; height:100%; }
    .search-surface { width:100%; height:100%; overflow:hidden; background:var(--rail-bg);
      border:1px solid var(--rail-border); border-radius:18px; box-shadow:0 8px 24px #0003;
      transition:border-radius 240ms ease; }
    .search-dock[data-open] .search-surface { border-radius:22px; }
    .search-dock[data-results] .search-surface { border-radius:var(--panel-radius); }
    .search-toggle,.search-submit { display:grid; place-items:center; padding:0; width:34px; height:34px;
      border:0; border-radius:50%; background:transparent; color:inherit; }
    .search-toggle:hover,.search-submit:hover { background:color-mix(in srgb,currentColor 8%,var(--rail-bg)); }
    .search-toggle svg,.search-submit svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.7; }
    .search-form { height:42px; display:flex; align-items:center; padding:0 4px 0 13px; gap:4px; }
    .search-input { min-width:0; width:100%; flex:1; border:0; outline:0; background:transparent;
      color:inherit; font:13px/1.4 system-ui,sans-serif; }
    .search-input::placeholder { color:var(--rail-muted); }
    .search-input::-webkit-search-cancel-button { -webkit-appearance:none; width:12px; height:12px;
      color:var(--rail-muted); opacity:.65; cursor:pointer;
      background:linear-gradient(45deg,transparent 43%,currentColor 45%,currentColor 55%,transparent 57%),
        linear-gradient(-45deg,transparent 43%,currentColor 45%,currentColor 55%,transparent 57%); }
    .search-submit { flex-shrink:0; }
    .search-surface:focus-within { border-color:color-mix(in srgb,currentColor 35%,var(--rail-border)); }
    .search-count { height:28px; padding:3px 13px; color:var(--rail-muted); font-size:11px; }
    .search-list { position:relative; overflow:hidden; }
    .search-rows { position:relative; height:100%; }
    .search-count { display:flex; justify-content:space-between; }
    /* Wheel browsing commits a complete window per frame. Layout tweens must
       not trail behind recycled cards or temporarily expose empty slots. */
    .preview[data-browsing] { transition:width 260ms ease; }
    .search-dock[data-browsing] { transition:width 240ms ease; }
    [data-browsing] .preview-card { transition:background 140ms ease; }
    .search-progress { opacity:.7; font-variant-numeric:tabular-nums; }
    .search-empty { position:absolute; inset:var(--panel-inset); padding:14px 12px; color:var(--rail-muted); font-size:12px; }
    .status { position:fixed; right:50px; bottom:100px; max-width:300px; padding:8px 12px;
      border-radius:8px; background:var(--rail-bg); color:inherit; box-shadow:0 4px 18px #0002; }
    [hidden] { display:none !important; }
    @media(max-width:760px) { nav { right:5px; } .preview { right:39px; } }
    @media(prefers-reduced-motion:reduce) { .mark::before,.preview,.preview-card,.search-dock,.search-surface { transition:none; } }
  `;

  // Binary search over cached content coordinates; no DOM reads in this function.
  function activeAt(items, position) {
    let low = 0, high = items.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (items[mid].top <= position) low = mid + 1;
      else high = mid;
    }
    return items.length ? Math.max(0, low - 1) : -1;
  }

  function railRange(count, scrollTop, height, pitch = PITCH) {
    return {
      start: Math.max(0, Math.floor(scrollTop / pitch) - OVERSCAN),
      end: Math.min(count, Math.ceil((scrollTop + height) / pitch) + OVERSCAN),
    };
  }

  // Search bounded cached summaries only, explicitly on submission, never during typing.
  function searchNodes(items, query) {
    const words = String(query || '').slice(0, 160).normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return items.filter(item => {
      const text = `${item.prompt || ''}\n${item.answer || ''}`.normalize('NFKC').toLowerCase();
      return words.every(word => text.includes(word));
    });
  }

  // Preserve chronology independently of coordinates that shift during history paging.
  function mergeTimeline(previous, found, cache, scanAnchor, atStart = false, atEnd = false) {
    // At a verified mounted bottom, older cached nodes cannot follow the live
    // window. Retain them before it, rather than deleting unseen server pages.
    if (atEnd) {
      const live = new Set(found.map(item => item.key));
      return previous.filter(key => !live.has(key)).concat(found.map(item => item.key));
    }
    const order = previous.slice();
    const known = new Set(previous);
    // A mounted window is stronger evidence than the order inferred while
    // separate history pages were loaded. Repair known keys too; keep unseen
    // keys in their existing slots until an overlapping window locates them.
    const observed = found.filter(item => known.has(item.key)).map(item => item.key);
    const observedKeys = new Set(observed);
    let slot = 0;
    for (let i = 0; i < order.length; i++) if (observedKeys.has(order[i])) order[i] = observed[slot++];
    let previousFound = null;
    for (let i = 0; i < found.length;) {
      if (known.has(found[i].key)) { previousFound = found[i++].key; continue; }
      const start = i;
      while (i < found.length && !known.has(found[i].key)) i++;
      const next = found[i]?.key;
      let index;
      if (next) index = order.indexOf(next);
      else if (previousFound) index = order.indexOf(previousFound) + 1;
      else if (atStart) index = 0;
      else if (scanAnchor && known.has(scanAnchor)) index = order.indexOf(scanAnchor) + 1;
      else {
        index = order.findIndex(key => cache.get(key)?.top > found[start].top);
        if (index < 0) index = order.length;
      }
      const added = found.slice(start, i).map(item => item.key);
      order.splice(index, 0, ...added);
      added.forEach(key => known.add(key));
      previousFound = added.at(-1);
    }
    return order;
  }

  // A bounded prefix, not textContent/innerText of an entire answer or conversation.
  function prefix(element, limit) {
    if (!element) return '';
    const walker = element.ownerDocument.createTreeWalker(element, 4);
    let text = '', visited = 0, node;
    while (text.length < limit && visited++ < 80 && (node = walker.nextNode())) {
      if (node.parentElement?.closest('button, script, style, .sr-only')) continue;
      text += node.data.slice(0, limit - text.length) + ' ';
    }
    return text.replace(/\s+/g, ' ').trim().slice(0, limit);
  }

  // Project prefixes can change during hydration without changing the conversation.
  function threadIdentity(path) {
    return path.match(/(?:^|\/)c\/([^/]+)/)?.[1] || path;
  }

  const CACHE_PREFIX = 'duro-conversation-rail:v1:';
  const CACHE_SIZE = 1000000;
  const CACHE_TOTAL = 2000000;
  const CACHE_THREADS = 32;
  const CACHE_ITEMS = 10000;
  const cacheKey = thread => `${CACHE_PREFIX}thread:${thread}`;
  const provisionalDotsKey = key => /^message:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const conversationId = path => path.match(/(?:^|\/)c\/([^/]+)/)?.[1] || null;

  function decodeSaved(raw, thread, now = Date.now()) {
    if (!raw || raw.length > CACHE_SIZE) return null;
    try {
      const data = JSON.parse(raw);
      if (data.v !== 1 || data.thread !== thread || !Number.isFinite(data.updated) ||
          data.updated > now + 86400000 ||
          !Array.isArray(data.entries) || data.entries.length > CACHE_ITEMS) return null;
      const keys = new Set(), entries = [], dots = typeof thread === 'string' && thread.startsWith('dots:');
      let droppedProvisional = 0, droppedGeometry = 0;
      for (const row of data.entries) {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0].length > 200 ||
            !/^(turn|message):/.test(row[0]) || keys.has(row[0]) ||
            !Number.isFinite(row[1]) || !Number.isFinite(row[2]) || row[2] < row[1] ||
            Math.abs(row[1]) > 1e9 || Math.abs(row[2]) > 1e9) return null;
        keys.add(row[0]);
        if (row[2] === row[1]) { droppedGeometry++; continue; }
        if (dots && provisionalDotsKey(row[0])) { droppedProvisional++; continue; }
        entries.push({ key: row[0], top: row[1], bottom: row[2],
          prompt: typeof row[3] === 'string' ? row[3].slice(0, 180) : '',
          answer: typeof row[4] === 'string' ? row[4].slice(0, 140) : '', element: null });
      }
      return { entries, droppedProvisional, droppedGeometry, complete: data.complete === true && !droppedGeometry,
        end: Number.isFinite(data.end) && Math.abs(data.end) <= 1e9 ? data.end : null, tail: data.tail === true && !droppedGeometry };
    } catch { return null; }
  }

  function encodeSaved(thread, items, complete, end, tail, now = Date.now()) {
    const dots = typeof thread === 'string' && thread.startsWith('dots:');
    const eligible = items.filter(item => item.bottom > item.top && !/^turn:conversation-turn-/.test(item.key) && !(dots && provisionalDotsKey(item.key)));
    if (!eligible.length) return null;
    const stable = eligible.length > CACHE_ITEMS ? eligible.slice(-CACHE_ITEMS) : eligible;
    const data = { v: 1, thread, updated: now, complete: complete && stable.length === items.length, end, tail,
      entries: stable.map(item => [item.key, Math.round(item.top * 10) / 10,
        Math.round(item.bottom * 10) / 10, (item.prompt || '').slice(0, 180), (item.answer || '').slice(0, 140)]) };
    let raw = JSON.stringify(data);
    if (raw.length > CACHE_SIZE) {
      for (const row of data.entries) { row[4] = ''; row[3] = row[3].slice(0, 60); }
      raw = JSON.stringify(data);
    }
    if (raw.length > CACHE_SIZE) {
      for (const row of data.entries) row[3] = '';
      raw = JSON.stringify(data);
    }
    if (raw.length > CACHE_SIZE) {
      // Long confirmed IDs alone can exceed the budget. Keep the newest suffix
      // rather than dropping the entire save, and do not claim a complete index.
      data.complete = false;
      let size = JSON.stringify({ ...data, entries: [] }).length, start = data.entries.length;
      while (start > 0) {
        const rowSize = JSON.stringify(data.entries[start - 1]).length + (start < data.entries.length ? 1 : 0);
        if (size + rowSize > CACHE_SIZE) break;
        size += rowSize; start--;
      }
      data.entries = data.entries.slice(start);
      if (!data.entries.length) return null;
      raw = JSON.stringify(data);
    }
    return raw.length <= CACHE_SIZE ? raw : null;
  }

  function mergeSaved(saved, items, complete, end, tail, confirmedTailKey = null) {
    if (!saved?.entries.length) return { entries: items, complete, end, tail };
    const previous = new Map(saved.entries.map(item => [item.key, item]));
    const anchor = items.find(item => previous.has(item.key));
    const shift = anchor ? anchor.top - previous.get(anchor.key).top :
      Number.isFinite(end) && saved.end !== null && saved.tail ? end - saved.end : 0;
    const records = new Map(saved.entries.map(item => [item.key,
      { ...item, top: item.top + shift, bottom: item.bottom + shift }]));
    for (const item of items) records.set(item.key, item);
    let order = mergeTimeline(saved.entries.map(item => item.key), items, records);
    const tailIndex = confirmedTailKey ? order.indexOf(confirmedTailKey) : -1;
    const trimmed = tailIndex >= 0 && tailIndex < order.length - 1;
    if (trimmed) order = order.slice(0, tailIndex + 1);
    const covered = items.filter(item => previous.has(item.key)).length;
    return { entries: order.map(key => records.get(key)),
      complete: !trimmed && (complete && order.length === items.length || Boolean(anchor) && saved.complete && covered < saved.entries.length && order[0] === saved.entries[0].key),
      end: end ?? saved.end, tail: tail || saved.tail };
  }

  function createIndexStore(storage, stats) {
    let enabled = Boolean(storage);
    const catalogKey = `${CACHE_PREFIX}catalog`;
    return {
      read(thread, touch = true) {
        if (!enabled || !thread) return null;
        try {
          stats.storageReads++;
          const saved = decodeSaved(storage.getItem(cacheKey(thread)), thread);
          if (saved && touch) {
            // Touch only a small catalog at startup; unchanged conversations do
            // not need a full snapshot rewrite to stay recently used.
            try {
              stats.storageReads++;
              const raw = storage.getItem(catalogKey);
              const rows = raw && raw.length < 20000 ? JSON.parse(raw) : [];
              const row = Array.isArray(rows) && rows.find(item => item?.id === thread);
              if (row) { row.updated = Date.now(); storage.setItem(catalogKey, JSON.stringify([...rows.filter(item => item !== row), row])); stats.storageWrites++; }
            } catch { /* Cache reads remain useful even if catalog writes are unavailable. */ }
          }
          return saved;
        }
        catch { enabled = false; return null; }
      },
      write(thread, raw) {
        if (!enabled || !thread || !raw) return false;
        try {
          let rows;
          try { stats.storageReads++; const value = storage.getItem(catalogKey); rows = value && value.length < 20000 ? JSON.parse(value) : []; }
          catch { rows = []; }
          if (!Array.isArray(rows)) rows = [];
          rows = rows.slice(0, CACHE_THREADS + 1).filter(row => row && typeof row.id === 'string' &&
            row.id.length <= 200 && Number.isFinite(row.size) && row.size >= 0 && Number.isFinite(row.updated));
          const keep = [];
          for (const row of rows) {
            if (row.id === thread) continue;
            keep.push(row);
          }
          keep.sort((a, b) => a.updated - b.updated);
          let size = raw.length + keep.reduce((sum, row) => sum + row.size, 0);
          while (keep.length >= CACHE_THREADS || size > CACHE_TOTAL) {
            const removed = keep.shift();
            if (!removed) break;
            storage.removeItem(cacheKey(removed.id)); size -= removed.size;
          }
          for (;;) {
            try {
              storage.setItem(cacheKey(thread), raw);
              storage.setItem(catalogKey, JSON.stringify([...keep, { id: thread, size: raw.length, updated: Date.now() }]));
              stats.storageWrites++;
              return true;
            } catch (error) {
              const removed = keep.shift();
              if (!removed) throw error;
              storage.removeItem(cacheKey(removed.id));
            }
          }
        } catch { enabled = false; return false; }
      },
    };
  }

  function start(doc, options = {}) {
    if (!doc?.body || doc.getElementById('duro-conversation-rail')) return null;
    const win = doc.defaultView;
    const host = doc.createElement('div');
    host.id = 'duro-conversation-rail';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${CSS}</style><nav aria-label="对话导航" hidden>
      <div class="scroller" tabindex="0" aria-label="对话节点列表，可上下滚动"><div class="marks"><button class="mark index" type="button" style="top:0" aria-label="点击加载过去的对话" hidden></button></div></div></nav>
      <div class="preview" role="region" aria-label="对话节点预览" id="rail-preview" hidden><div class="preview-window"></div><div class="search-dock" hidden><div class="search-surface">
        <button class="search-toggle" type="button" aria-label="搜索对话节点" title="搜索已索引的提问和回答摘要"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m15.5 15.5 5 5"></path></svg></button>
        <form class="search-form" hidden><input class="search-input" type="search" maxlength="160" placeholder="搜索节点摘要" aria-label="搜索节点摘要" autocomplete="off"><button class="search-submit" type="submit" aria-label="执行搜索"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m15.5 15.5 5 5"></path></svg></button></form>
        <div class="search-count" role="status" aria-live="polite" hidden><span class="search-total"></span><span class="search-progress"></span></div><div class="search-list" aria-label="匹配的对话节点" hidden><div class="search-rows"></div><div class="search-empty" hidden>没有匹配的节点摘要</div></div>
      </div></div></div>
      <div class="status" role="status" hidden></div>`;
    doc.body.appendChild(host);
    const nav = shadow.querySelector('nav');
    const rail = shadow.querySelector('.scroller');
    const marks = shadow.querySelector('.marks');
    const preview = shadow.querySelector('.preview');
    const previewWindow = shadow.querySelector('.preview-window');
    const previewCards = new Map();
    const searchDock = shadow.querySelector('.search-dock');
    const searchToggle = shadow.querySelector('.search-toggle');
    const searchForm = shadow.querySelector('.search-form');
    const searchInput = shadow.querySelector('.search-input');
    const searchCount = shadow.querySelector('.search-count');
    const searchTotal = shadow.querySelector('.search-total');
    const searchProgress = shadow.querySelector('.search-progress');
    const searchList = shadow.querySelector('.search-list');
    const searchRows = shadow.querySelector('.search-rows');
    const searchEmpty = shadow.querySelector('.search-empty');
    const searchButtons = new Map();
    let searchOpen = false, searchSubmitted = false, searchMatches = [], searchQuery = '', searchIndex = 0, searchWheel = 0, searchWheelTime = 0;
    let previewPointer = false, previewBoxTop = 100, previewBoxHeight = 118;
    let previewKey = null, previewExpanded = false, previewInside = false, navInside = false, previewKeyboard = false;
    let previewCloseTimer = 0, previewAnchor = 100, previewWheel = 0, previewWheelTime = 0, previewFixedTop = null;
    const previewBrowse = { frame:0, timer:0, target:null, key:null }, searchBrowse = { frame:0, timer:0, target:null, key:null };
    const status = shadow.querySelector('.status');
    const indexButton = shadow.querySelector('.index');
    const cache = new Map();
    const provisionalKeys = new Set();
    let dotsIdentityPath = null, dotsIdentityScope = null;
    const buttons = new Map();
    const indexes = new Map();
    let content = null, scroller = null, items = [], loaded = [], pending = [], mounted = [], route = pageIdentity().route;
    let selectedKey = null, positioned = [], railMotion = null;
    let chronology = [], transcriptEnd = null, tailKnown = false, confirmedTailKey = null, positionedTailKey = null;
    let staleElements = null, historyComplete = false, activeKey = null, hovered = false, stopped = false;
    let saveTimer = 0, saveIdle = 0, dirty = false, waitingKey = null;
    let savedThread = pageIdentity().thread;
    let timer = 0, frame = 0, scan = null, jump = null, restoreJob = null, restoreTimer = 0, statusTimer = 0;
    const pauses = new Map();
    let geometry = { origin: 0, height: 0, max: 0, reverse: false };
    let railHeight = 320, railCenter = win.innerHeight * .45, pixelRatio = 1, pitch = PITCH;
    let pixelQuery = null;
    let observedStructure = new Map(), observedParents = [];
    let profileBlocked = false, profileTargets = [];
    const stats = { refreshes: 0, geometryReads: 0, scrollFrames: 0, renders: 0, railAnimationFrames: 0, storageReads: 0, storageWrites: 0, searches: 0 };
    let persistenceAvailable = true;
    let storage = options.storage;
    if (storage === undefined) { try { storage = win.localStorage; } catch { storage = null; } }
    const store = createIndexStore(storage, stats);

    function isDots() { return /^\/dots(?:\/|$)/.test(win.location.pathname); }
    function renderedRoot(node) {
      if (node.closest('[hidden], [aria-hidden="true"]')) return false;
      const visibility = win.getComputedStyle(node).visibility;
      if (visibility === 'hidden' || visibility === 'collapse') return false;
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    function dotsRoot() {
      if (!isDots()) return null;
      return [...doc.querySelectorAll('[data-role="messages-scroll"] .message-list')]
        .find(renderedRoot) || null;
    }
    function pageIdentity() {
      const path = win.location.pathname;
      if (!isDots()) { dotsIdentityPath = dotsIdentityScope = null; return { route: threadIdentity(path), thread: conversationId(path) }; }
      const id = dotsRoot()?.querySelector('article.message-row[data-message-id*="~"]')?.getAttribute('data-message-id');
      const parts = id?.split('~');
      const scope = parts?.length >= 3 && parts[0] && parts[1] ? parts.slice(0, 2).join('~') : null;
      if (dotsIdentityPath !== path) { dotsIdentityPath = path; dotsIdentityScope = null; }
      if (scope) dotsIdentityScope = scope;
      // Pending UUIDs and temporarily empty mounted windows are not a new thread.
      return { route: `${path}#${dotsIdentityScope || ''}`, thread: dotsIdentityScope ? `dots:${path}:${dotsIdentityScope}` : null };
    }
    function nodeKey(element) {
      const turn = element.getAttribute('data-turn-key') || element.getAttribute('data-testid');
      const id = element.getAttribute('data-message-id');
      return turn ? `turn:${turn}` : id ? `message:${id}` : null;
    }
    function promptNode(element) { return isDots() ? element.querySelector('.message-text') : element.querySelector(USER); }
    function responseNode(item) { return isDots() ? item.responseElement : item.element.querySelector(RESPONSE); }

    function toast(text, sticky = false) {
      win.clearTimeout(statusTimer);
      status.textContent = text;
      status.hidden = !text;
      if (!sticky && text) statusTimer = win.setTimeout(() => { status.hidden = true; }, 3500);
    }

    function rebuildIndexes() {
      indexes.clear();
      items.forEach((item, index) => indexes.set(item.key, index));
    }
    function hydrate() {
      const saved = store.read(savedThread);
      if (!saved) return;
      for (const item of saved.entries) cache.set(item.key, item);
      chronology = saved.entries.map(item => item.key);
      items = saved.entries;
      historyComplete = saved.complete;
      transcriptEnd = saved.end;
      tailKnown = saved.tail;
      rebuildIndexes();
      if (saved.droppedProvisional || saved.droppedGeometry) markDirty();
    }
    function flushSaved() {
      win.clearTimeout(saveTimer); saveTimer = 0;
      if (saveIdle) { win.cancelIdleCallback?.(saveIdle); saveIdle = 0; }
      if (!dirty || !savedThread || !items.length) return;
      dirty = false;
      // Merge a newer snapshot from another tab so a partial page cannot erase
      // IDs already discovered in a complete index of this same conversation.
      const merged = mergeSaved(store.read(savedThread, false), items, historyComplete, transcriptEnd, tailKnown, confirmedTailKey);
      const raw = encodeSaved(savedThread, merged.entries, merged.complete, merged.end, merged.tail);
      if (raw && storage && !store.write(savedThread, raw)) {
        persistenceAvailable = false;
        toast('本地索引未能保存，本页导航仍可使用。');
      }
    }
    function markDirty() {
      if (!storage || !persistenceAvailable || !savedThread || stopped) return;
      dirty = true;
      win.clearTimeout(saveTimer);
      if (saveIdle) { win.cancelIdleCallback?.(saveIdle); saveIdle = 0; }
      saveTimer = win.setTimeout(() => {
        saveTimer = 0;
        if (win.requestIdleCallback) saveIdle = win.requestIdleCallback(() => { saveIdle = 0; flushSaved(); }, { timeout: 2000 });
        else flushSaved();
      }, 1500);
    }

    function position() { return geometry.origin + (scroller?.scrollTop || 0); }
    function viewport() {
      return scroller === doc.scrollingElement
        ? { top: 0, bottom: win.innerHeight, height: win.innerHeight }
        : scroller.getBoundingClientRect();
    }
    function move(top, behavior = 'instant') {
      if (!scroller) return;
      scroller.scrollTo({ top: Math.max(0, Math.min(geometry.max, top)) - geometry.origin, behavior });
    }

    function measure() {
      if (!content || !scroller) return;
      // ChatGPT's current scrollport uses flex-direction:column-reverse (negative scrollTop).
      geometry.reverse = win.getComputedStyle(scroller).flexDirection === 'column-reverse';
      geometry.max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      geometry.origin = geometry.reverse ? geometry.max : 0;
      const rect = viewport();
      geometry.height = rect.height;
      const footer = scroller.querySelector('[data-thread-scroll-footer]');
      const top = Math.max(64, rect.top);
      const footerRect = footer?.getBoundingClientRect();
      const bottom = Math.min(rect.bottom,
        footerRect?.height > 0 && footerRect.top > top ? footerRect.top : rect.bottom - 100);
      const band = Math.max(100, bottom - top);
      // Whole device-pixel spacing prevents alternating rasterization at e.g. 125%.
      // Recompute only with the existing geometry refresh, including resize/zoom.
      const ratio = win.devicePixelRatio || 1;
      const previousPitch = pitch, previousHeight = railHeight;
      const nextPitch = Math.max(1, Math.ceil(PITCH * ratio - 1e-6)) / ratio;
      const previousScroll = nextPitch !== pitch ? rail.scrollTop : 0;
      if (!pixelQuery || pixelRatio !== ratio) {
        pixelQuery?.removeEventListener?.('change', schedule);
        pixelRatio = ratio;
        // JS and CSS resolution values can round differently. Start inside a tiny
        // matching band so the next density change reliably emits an event.
        const epsilon = pixelRatio * 1e-6;
        pixelQuery = win.matchMedia(`(min-resolution: ${pixelRatio - epsilon}dppx) and (max-resolution: ${pixelRatio + epsilon}dppx)`);
        pixelQuery.addEventListener?.('change', schedule);
      }
      pitch = nextPitch;
      const stroke = Math.max(1, Math.round(2 * pixelRatio)) / pixelRatio;
      railCenter = top + band / 2;
      railHeight = Math.round(Math.max(60, Math.min(420, band - 64)) * pixelRatio) / pixelRatio;
      setStyle(host, '--rail-pitch', `${pitch}px`);
      setStyle(host, '--rail-stroke', `${stroke}px`);
      setStyle(host, '--rail-stroke-top', `${Math.round((pitch - stroke) * pixelRatio / 2) / pixelRatio}px`);
      setStyle(host, '--rail-height', `${railHeight}px`);
      if (pitch !== previousPitch) {
        // Preserve the browsed window and in-flight destination in node units.
        // Update the extent first: a browser would clamp a new bottom offset
        // against the old height if scrollTop were written before this style.
        const offset = indexButton.hidden ? 0 : 1, count = items.length + offset;
        const oldMax = Math.max(0, count * previousPitch - previousHeight);
        const max = Math.max(0, count * pitch - railHeight);
        const clamp = value => snapRail(Math.max(0, Math.min(max, value)));
        const rebase = value => clamp(oldMax > 0 && Math.abs(value - oldMax) < .5 ? max : value * pitch / previousPitch);
        setStyle(marks, 'height', `${count * pitch}px`);
        let scroll = rebase(previousScroll);
        const focused = indexes.get(shadow.activeElement?.dataset.key);
        if (focused !== undefined) {
          const oldTop = (focused + offset) * previousPitch, top = (focused + offset) * pitch;
          const keepVisible = value => clamp(Math.max(top + pitch - railHeight, Math.min(top, value)));
          if (oldTop >= previousScroll - .5 && oldTop + previousPitch <= previousScroll + previousHeight + .5) scroll = keepVisible(scroll);
          if (railMotion) railMotion.toScroll = keepVisible(rebase(railMotion.toScroll));
        } else if (railMotion) railMotion.toScroll = rebase(railMotion.toScroll);
        if (railMotion) railMotion.fromScroll = rebase(railMotion.fromScroll);
        rail.scrollTop = scroll;
      }
      stats.geometryReads += 1;
    }

    function findScroller(node) {
      let parent = node;
      while (parent && parent !== doc.body) {
        if (/(auto|scroll)/.test(win.getComputedStyle(parent).overflowY)) return parent;
        parent = parent.parentElement;
      }
      return doc.scrollingElement;
    }

    function hidePreview() {
      cancelBrowse(previewBrowse, preview); cancelBrowse(searchBrowse, searchDock);
      win.clearTimeout(previewCloseTimer); previewCloseTimer = 0;
      if (preview.hidden && !previewCards.size) return;
      preview.hidden = true;
      setAttribute(preview, 'data-expanded', null);
      previewExpanded = previewInside = previewKeyboard = previewPointer = false;
      hovered = navInside;
      if (previewKey) setAttribute(buttons.get(previewKey) || preview, 'data-preview', null);
      previewKey = null; previewWheel = 0; previewFixedTop = null;
      previewCards.clear(); previewWindow.replaceChildren();
      resetSearch();
    }
    function delayHidePreview() {
      if (preview.hidden) return;
      win.clearTimeout(previewCloseTimer);
      previewCloseTimer = win.setTimeout(() => {
        previewCloseTimer = 0;
        const focusInside = !previewPointer && (preview.contains(shadow.activeElement) ||
          previewKeyboard && shadow.activeElement?.classList.contains('mark'));
        if (!previewInside && !navInside && !focusInside) hidePreview();
      }, 220);
    }

    // Native attribute setters may invalidate styles even when the value matches.
    // Keep unchanged animation windows and resize refreshes free of DOM writes.
    function setAttribute(element, name, value) {
      if (element.getAttribute(name) === value) return;
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
    }
    function setText(element, text) {
      if (element.textContent !== text) element.textContent = text;
    }
    function setStyle(element, name, value) {
      if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
    }
    function render(extraIndex) {
      stats.renders += 1;
      setAttribute(nav, 'hidden', items.length && content && scroller && !profileBlocked ? null : '');
      setAttribute(indexButton, 'hidden', historyComplete && !scan ? '' : null);
      const offset = indexButton.hidden ? 0 : 1;
      setStyle(marks, 'height', `${(items.length + offset) * pitch}px`);
      const range = railRange(items.length, Math.max(0, rail.scrollTop - offset * pitch), railHeight, pitch);
      const height = Math.min(railHeight, (items.length + offset) * pitch);
      // Account for translateY(-50%) so every mark starts on the same pixel grid.
      const top = Math.round((railCenter - height / 2) * pixelRatio) / pixelRatio;
      setStyle(host, '--rail-center', `${top + height / 2}px`);
      setAttribute(nav, 'data-above', rail.scrollTop > 2 ? '' : null);
      setAttribute(nav, 'data-below', rail.scrollTop + height < (items.length + offset) * pitch - 2 ? '' : null);
      const needed = new Set();
      const visibleIndexes = Array.from({ length: Math.max(0, range.end - range.start) }, (_, i) => range.start + i);
      for (const index of [extraIndex, indexes.get(shadow.activeElement?.dataset.key)]) {
        if (Number.isInteger(index) && index >= 0 && index < items.length && !visibleIndexes.includes(index)) visibleIndexes.push(index);
      }
      for (const i of visibleIndexes) {
        const item = items[i];
        needed.add(item.key);
        let button = buttons.get(item.key);
        if (!button) {
          button = doc.createElement('button');
          button.className = 'mark';
          button.type = 'button';
          button.dataset.key = item.key;
          buttons.set(item.key, button);
          marks.appendChild(button);
        }
        setStyle(button, 'top', `${(i + offset) * pitch}px`);
        setAttribute(button, 'aria-label', `跳到第 ${i + 1} 轮：${item.prompt || '尚未加载的提问'}`);
        setAttribute(button, 'data-unloaded', item.element?.isConnected ? null : '');
        setAttribute(button, 'aria-current', item.key === activeKey ? 'true' : null);
        setAttribute(button, 'data-preview', item.key === previewKey ? '' : null);
      }
      for (const [key, button] of buttons) {
        if (!needed.has(key) && shadow.activeElement !== button) {
          button.remove();
          buttons.delete(key);
        }
      }
    }

    function activeMarkTop() {
      const index = indexes.get(activeKey);
      return index === undefined ? null : (index + (indexButton.hidden ? 0 : 1)) * pitch;
    }
    function stopRailMotion() {
      if (railMotion) win.cancelAnimationFrame(railMotion.frame);
      railMotion = null;
    }
    function snapRail(value) {
      return Math.round(value * pixelRatio) / pixelRatio;
    }
    function animateRail(destination) {
      const total = (items.length + (indexButton.hidden ? 0 : 1)) * pitch;
      destination = snapRail(Math.max(0, Math.min(Math.max(0, total - railHeight), destination)));
      if (railMotion?.toScroll === destination) return;
      stopRailMotion();
      const fromScroll = rail.scrollTop;
      if (doc.hidden || win.matchMedia('(prefers-reduced-motion:reduce)').matches ||
          Math.abs(fromScroll - destination) < .5) {
        if (fromScroll !== destination) {
          rail.scrollTop = destination;
          render();
        }
        return;
      }
      const job = { fromScroll, toScroll: destination, previousTime: null, elapsed: 0, frame: 0 };
      railMotion = job;
      const tick = time => {
        if (railMotion !== job || stopped) return;
        // Virtual mounts can stall the main thread. Cap a frame's contribution
        // so a missed frame does not turn the whole list scroll into a snap.
        if (job.previousTime !== null) job.elapsed += Math.min(64, time - job.previousTime);
        job.previousTime = time;
        const progress = Math.min(1, job.elapsed / 260);
        const eased = progress * progress * (3 - 2 * progress);
        stats.railAnimationFrames += 1;
        rail.scrollTop = snapRail(job.fromScroll + (job.toScroll - job.fromScroll) * eased);
        render();
        if (progress < 1 && !doc.hidden) job.frame = win.requestAnimationFrame(tick);
        else {
          railMotion = null;
          rail.scrollTop = job.toScroll;
          render();
        }
      };
      job.frame = win.requestAnimationFrame(tick);
    }

    function follow(animate = false, force = false) {
      if (!items.length) return;
      const target = activeMarkTop();
      if (target === null) return;
      const height = Math.min(railHeight, (items.length + (indexButton.hidden ? 0 : 1)) * pitch);
      let destination = railMotion?.toScroll ?? rail.scrollTop;
      const exploring = shadow.activeElement?.dataset.key && shadow.activeElement.dataset.key !== activeKey;
      if (force || !hovered && !exploring) {
        const center = target + pitch / 2;
        const inset = Math.min(20, height / 4);
        if (center < destination + inset || center > destination + height - inset) {
          destination = Math.max(0, center - height / 2);
        }
      }
      if (animate || railMotion) animateRail(destination);
      else rail.scrollTop = snapRail(destination);
    }

    function setActive(key) {
      if (key === activeKey) return;
      buttons.get(activeKey)?.removeAttribute('aria-current');
      activeKey = key;
      buttons.get(key)?.setAttribute('aria-current', 'true');
      follow(true, Boolean(selectedKey));
    }

    function syncActive() {
      frame = 0;
      if (doc.hidden || scan || !scroller || !items.length) return;
      stats.scrollFrames += 1;
      // An explicit navigation selection wins over viewport inference, including
      // a final turn that cannot align to the top because the scrollport has ended.
      if (selectedKey && cache.has(selectedKey)) { setActive(selectedKey); return; }
      const tail = isDots() ? positionedTailKey : confirmedTailKey;
      if (tail && cache.has(tail) && Math.abs(position() - geometry.max) <= 2) {
        if (isDots() && indexes.get(tail) !== items.length - 1) schedule();
        setActive(tail); return;
      }
      const current = positioned.length ? positioned : items;
      const i = activeAt(current, position() + Math.min(160, geometry.height * .25));
      setActive(current[i]?.key);
    }
    function onScroll() {
      if (!frame && !doc.hidden) frame = win.requestAnimationFrame(syncActive);
    }

    function readPreview(item) {
      if (!item?.element?.isConnected) return;
      // Only the central entry is reread; neighbors use bounded cached summaries.
      const oldPrompt = item.prompt, oldAnswer = item.answer;
      item.prompt = prefix(promptNode(item.element), 180) || item.prompt;
      item.answer = prefix(responseNode(item), 260) || item.answer;
      if (item.prompt !== oldPrompt || (item.answer || '').slice(0, 140) !== (oldAnswer || '').slice(0, 140)) markDirty();
    }
    function previewCard(key, cards, container, searching) {
      let card = cards.get(key);
      if (card) return card;
      const button = doc.createElement('button');
      button.type = 'button'; button.className = searching ? 'preview-card search-result' : 'preview-card'; button.dataset.key = key;
      const number = doc.createElement('span'); number.className = 'preview-number';
      const label = doc.createElement('span');
      const response = doc.createElement('span'); response.hidden = true;
      button.append(number, label, response); container.appendChild(button);
      card = { button, number, label, response, top: 0 };
      cards.set(key, card);
      return card;
    }
    function resetSearch() {
      cancelBrowse(searchBrowse, searchDock);
      searchOpen = searchSubmitted = false; searchMatches = []; searchQuery = ''; searchIndex = searchWheel = searchWheelTime = 0;
      searchInput.value = ''; searchButtons.clear(); searchRows.replaceChildren(); searchList.scrollTop = 0;
      setAttribute(searchDock, 'hidden', '');
      setAttribute(searchDock, 'data-open', null); setAttribute(searchDock, 'data-results', null);
      setAttribute(preview, 'data-search-open', null);
    }
    function layoutSearch() {
      const right = win.innerWidth <= 760 ? 39 : 50;
      const space = Math.max(260, win.innerWidth - right - 16);
      const normalWidth = Math.min(300, Math.max(128, win.innerWidth - 90));
      const mainWidth = searchOpen ? Math.min(normalWidth, Math.max(128, space - 230)) : normalWidth;
      const width = searchOpen ? Math.min(300, Math.max(120, space - mainWidth - 10)) : 36;
      const metrics = previewMetrics(searchIndex, Math.max(1, searchMatches.length), true, SEARCH_HEADER);
      const height = !searchOpen ? 36 : searchSubmitted ? SEARCH_HEADER + metrics.height : 44;
      const center = Math.max(64 + height / 2, Math.min(win.innerHeight - 16 - height / 2, previewBoxTop + previewBoxHeight / 2));
      setStyle(preview, '--preview-width', `${mainWidth}px`);
      setStyle(searchDock, '--search-width', `${width}px`);
      setStyle(searchDock, '--search-height', `${height}px`);
      setStyle(searchDock, '--search-top', searchOpen ? `${center - previewBoxTop}px` : '50%');
      setAttribute(searchDock, 'hidden', previewExpanded || searchOpen ? null : '');
      setAttribute(searchDock, 'data-open', searchOpen ? '' : null);
      setAttribute(searchDock, 'data-results', searchSubmitted ? '' : null);
      setAttribute(searchToggle, 'hidden', searchOpen ? '' : null);
      setAttribute(searchForm, 'hidden', searchOpen ? null : '');
      setAttribute(searchCount, 'hidden', searchSubmitted ? null : '');
      setAttribute(searchList, 'hidden', searchSubmitted ? null : '');
      applyPreviewMetrics(searchList, metrics);
      setStyle(searchList, 'height', `${metrics.height - 2}px`);
    }
    function renderSearch() {
      if (!searchSubmitted) return;
      const metrics = previewMetrics(searchIndex, Math.max(1, searchMatches.length), true, SEARCH_HEADER);
      setAttribute(searchEmpty, 'hidden', searchMatches.length ? '' : null);
      setText(searchTotal, `${searchMatches.length} 个匹配节点`);
      setText(searchProgress, searchMatches.length ? `${searchIndex + 1} / ${searchMatches.length}` : '');
      renderPreviewCards(searchMatches, searchIndex, metrics, searchButtons, searchRows, true, true);
    }
    function selectSearch(index) {
      cancelBrowse(searchBrowse, searchDock);
      const next = Math.max(0, Math.min(searchMatches.length - 1, index));
      if (!searchMatches.length) return;
      beginBrowse(searchBrowse, searchDock);
      if (next === searchIndex) return;
      searchIndex = next;
      readPreview(searchMatches[next]);
      layoutSearch(); renderSearch();
    }
    function submitSearch(event) {
      event.preventDefault();
      cancelBrowse(searchBrowse, searchDock);
      const query = searchInput.value.slice(0, 160).trim();
      searchQuery = query;
      searchMatches = query ? searchNodes(items, query) : [];
      searchSubmitted = Boolean(query);
      if (query) stats.searches++;
      searchIndex = searchWheel = searchWheelTime = 0;
      readPreview(searchMatches[0]);
      searchButtons.clear(); searchRows.replaceChildren();
      layoutSearch(); renderSearch();
    }

    function beginBrowse(state, surface) {
      setAttribute(surface, 'data-browsing', '');
      win.clearTimeout(state.timer);
      state.timer = win.setTimeout(() => {
        state.timer = 0; setAttribute(surface, 'data-browsing', null);
      }, 180);
    }
    function cancelBrowse(state, surface) {
      win.cancelAnimationFrame(state.frame); win.clearTimeout(state.timer);
      state.frame = state.timer = 0; state.target = state.key = null;
      setAttribute(surface, 'data-browsing', null);
    }
    function queueBrowse(state, surface, index, entries, step, apply) {
      // Clamp each event before merging, so reversal at a boundary is preserved.
      const base = surface === preview && state.key ? indexes.get(state.key) ?? index : state.target ?? index;
      state.target = Math.max(0, Math.min(entries.length - 1, base + step));
      state.key = entries[state.target]?.key || null;
      beginBrowse(state, surface);
      if (!state.frame) state.frame = win.requestAnimationFrame(() => {
        state.frame = 0;
        const target = state.target, key = state.key; state.target = state.key = null;
        if (!stopped && target !== null) apply(target, key);
      });
    }

    // Both panels share a stable seven-entry window, including at the ends.
    function previewMetrics(index, count, expanded, header = 0) {
      const available = Math.max(140, win.innerHeight - 80 - PANEL_INSET * 2 - 2 - header);
      const centerHeight = Math.round(Math.min(118, Math.max(74, available * .36)) * 100) / 100;
      const rowHeight = Math.round(Math.min(40, Math.max(11, (available - centerHeight) / 6)) * 100) / 100;
      const size = Math.min(7, count), start = Math.max(0, Math.min(index - 3, count - size));
      const before = index - start, after = size - before - 1;
      const centerTop = PANEL_INSET + (expanded ? before * rowHeight : 0);
      const height = centerHeight + PANEL_INSET * 2 + 2 + (expanded ? (before + after) * rowHeight : 0);
      return { before, after, centerTop, centerHeight, rowHeight, height };
    }
    function applyPreviewMetrics(container, metrics) {
      const { centerHeight, rowHeight } = metrics;
      setStyle(container, '--preview-center-height', `${centerHeight}px`);
      setStyle(container, '--preview-row-height', `${rowHeight}px`);
      const labelLines = rowHeight >= 34 ? 2 : 1;
      setStyle(container, '--preview-label-lines', String(labelLines));
      setStyle(container, '--preview-row-padding', `${Math.max(0, Math.min(5, (rowHeight - labelLines * 15) / 2))}px`);
    }
    function renderPreviewCards(entries, index, metrics, cards, container, expanded, searching = false) {
      const { before, after, centerTop, centerHeight, rowHeight } = metrics;
      const needed = new Set();
      if (entries.length) for (let slot = -before; slot <= after; slot++) {
        const item = entries[index + slot]; needed.add(item.key);
        const card = previewCard(item.key, cards, container, searching), central = slot === 0;
        const ordinal = (searching ? indexes.get(item.key) ?? index + slot : index + slot) + 1;
        setAttribute(card.button, 'data-center', central ? '' : null);
        if (searching) setAttribute(card.button, 'data-search-index', String(index + slot));
        setAttribute(card.button, 'aria-label', `跳到第 ${ordinal} 轮：${item.prompt || '尚未加载的提问'}`);
        setAttribute(card.button, 'tabindex', central || expanded ? '0' : '-1');
        setAttribute(card.button, 'aria-hidden', central || expanded ? null : 'true');
        setText(card.number, String(ordinal));
        setAttribute(card.label, 'class', central ? 'prompt' : 'preview-label');
        setText(card.label, item.prompt || '尚未加载的提问');
        setAttribute(card.response, 'class', central ? 'answer' : 'preview-response');
        setAttribute(card.response, 'hidden', central ? null : '');
        setText(card.response, central ? item.answer || '点击定位这一轮。' : '');
        card.top = Math.round((slot < 0 ? centerTop + slot * rowHeight : slot > 0 ? centerTop + centerHeight + (slot - 1) * rowHeight : centerTop) * 100) / 100;
        setStyle(card.button, 'top', `${card.top}px`);
      }
      for (const [key, card] of cards) if (!needed.has(key)) { card.button.remove(); cards.delete(key); }
    }
    function renderPreview() {
      const index = indexes.get(previewKey);
      if (index === undefined || preview.hidden) return;
      const metrics = previewMetrics(index, items.length, previewExpanded);
      applyPreviewMetrics(preview, metrics);
      setStyle(preview, '--preview-height', `${metrics.height}px`);
      previewBoxHeight = metrics.height;
      previewBoxTop = Math.max(64, Math.min(win.innerHeight - metrics.height - 16, previewFixedTop ?? previewAnchor - metrics.centerTop));
      previewFixedTop = previewExpanded ? previewBoxTop : null;
      setStyle(host, '--preview-top', `${previewBoxTop}px`);
      layoutSearch(); renderSearch();
      renderPreviewCards(items, index, metrics, previewCards, previewWindow, previewExpanded);
    }
    function expandPreview(event) {
      if (preview.hidden) return;
      if (event?.type === 'pointerenter') previewPointer = true;
      win.clearTimeout(previewCloseTimer); previewCloseTimer = 0;
      previewInside = hovered = true;
      if (!previewKey || previewExpanded) return;
      previewExpanded = true;
      setAttribute(preview, 'data-expanded', '');
      renderPreview();
    }
    function shiftPreview(delta) {
      cancelBrowse(previewBrowse, preview);
      const index = indexes.get(previewKey);
      if (index === undefined) return;
      const next = Math.max(0, Math.min(items.length - 1, index + delta));
      beginBrowse(previewBrowse, preview);
      if (next === index) return;
      setAttribute(buttons.get(previewKey) || preview, 'data-preview', null);
      previewKey = items[next].key;
      readPreview(items[next]); renderPreview();
      stopRailMotion();
      // Browse the rail along with the panel, without moving the transcript.
      const top = (next + (indexButton.hidden ? 0 : 1)) * pitch;
      if (top < rail.scrollTop || top + pitch > rail.scrollTop + railHeight) rail.scrollTop = snapRail(Math.max(0, top - railHeight / 2));
      render();
    }
    function showPreview(button, keyboard = false) {
      if (!button || profileBlocked) return;
      const item = cache.get(button.dataset.key);
      if (button !== indexButton && !item) return;
      if (button === indexButton && searchOpen) return;
      win.clearTimeout(previewCloseTimer); previewCloseTimer = 0;
      previewKeyboard = keyboard;
      if (previewKey !== item?.key) {
        cancelBrowse(previewBrowse, preview); previewFixedTop = null;
        setAttribute(buttons.get(previewKey) || preview, 'data-preview', null);
        previewWheel = 0;
      }
      previewKey = item?.key || null;
      previewExpanded = searchOpen;
      if (!previewExpanded) previewFixedTop = null;
      setAttribute(preview, 'data-expanded', previewExpanded ? '' : null);
      const rect = button.getBoundingClientRect();
      previewAnchor = Math.max(64, Math.min(win.innerHeight - 134, rect.top - 35));
      preview.hidden = false;
      if (button === indexButton) {
        previewCards.clear(); previewWindow.replaceChildren();
        const metrics = previewMetrics(0, 1, false);
        applyPreviewMetrics(preview, metrics);
        const card = previewCard('history', previewCards, previewWindow, false);
        card.button.removeAttribute('data-key'); card.button.dataset.history = '';
        card.button.setAttribute('data-center', ''); card.button.style.top = `${metrics.centerTop}px`;
        card.label.className = 'prompt'; card.response.className = 'answer';
        card.label.textContent = scan ? '正在加载过去的对话，点击取消' : '点击加载过去的对话';
        card.number.textContent = ''; card.response.textContent = ''; card.response.hidden = true;
        setAttribute(searchDock, 'hidden', '');
        setStyle(preview, '--preview-height', `${metrics.height}px`);
        setStyle(host, '--preview-top', `${previewAnchor}px`);
      } else {
        readPreview(item); renderPreview();
        setAttribute(button, 'data-preview', '');
      }
    }

    // Observe direct structural containers only. Token text and answer descendants are not watched.
    const structure = new win.MutationObserver(() => {
      if (checkRoute()) return;
      schedule();
    });
    const lifecycle = new win.MutationObserver(() => {
      if (checkRoute()) return;
      bind();
    });
    const resize = new win.ResizeObserver(() => { if (content?.isConnected) schedule(); else bind(); });
    const boot = new win.MutationObserver(() => bind());
    const theme = new win.MutationObserver(() => syncTheme());
    const profileObserver = new win.MutationObserver(() => syncProfile());

    function syncProfile() {
      if (stopped) return;
      const panels = isDots() ? [...doc.querySelectorAll('[data-orbit-profile], [data-orbit-profile-trigger]')] : [];
      // The floating pane is outside the message list. Watch this small branch,
      // including dialog unmount/closing state, rather than the whole transcript.
      const candidates = isDots() ? [...doc.querySelectorAll('[class*="thread-floating-content-top-inset"][class*="right-0"]'), ...panels] : [];
      const targets = candidates.filter(node => !candidates.some(parent => parent !== node && parent.contains(node)));
      if (targets.length !== profileTargets.length || targets.some((node, i) => node !== profileTargets[i])) {
        profileObserver.disconnect();
        for (const node of targets) {
          const trigger = node.hasAttribute('data-orbit-profile-trigger');
          profileObserver.observe(node, { childList:!trigger, subtree:!trigger, attributes:true,
            attributeFilter:['data-state', 'hidden', 'aria-hidden', 'aria-expanded'] });
        }
        profileTargets = targets;
      }
      const blocked = panels.some(panel => {
        const open = panel.hasAttribute('data-orbit-profile-trigger')
          ? panel.getAttribute('aria-expanded') === 'true'
          : panel.getAttribute('data-state') !== 'closed';
        return open && !panel.closest('[hidden], [aria-hidden="true"], [data-app-shell-active-page="false"]');
      });
      if (blocked === profileBlocked) return;
      profileBlocked = blocked;
      setAttribute(host, 'data-profile-open', blocked ? '' : null);
      if (blocked) {
        hidePreview(); navInside = hovered = false;
        stopRailMotion(); cancelScan(true); cancelJump(true);
        if (nav.contains(shadow.activeElement)) shadow.activeElement.blur();
      }
      render();
    }

    function syncTheme() {
      const html = doc.documentElement;
      host.toggleAttribute('data-dark', html.classList.contains('dark') ||
        html.dataset.theme === 'dark' || html.dataset.colorScheme === 'dark');
    }

    function watch() {
      const targets = new Map([[content, !loaded.length]]);
      for (const element of [...loaded, ...pending]) {
        let parent = element;
        while (parent && parent !== content) {
          if (!targets.has(parent)) targets.set(parent, false);
          parent = parent.parentElement;
        }
      }
      // Resize/stream updates usually keep the same observer topology.
      // Reconnect only when mounted wrappers, ancestors or subtree modes change.
      for (const target of pending) targets.set(target, true);
      if (targets.size !== observedStructure.size || [...targets].some(([target, subtree]) => observedStructure.get(target) !== subtree)) {
        structure.disconnect();
        for (const [target, subtree] of targets) structure.observe(target, { childList: true, subtree,
          ...(isDots() && target.matches('article.message-row[data-message-id]')
            ? { attributes:true, attributeFilter:['data-message-id'] } : {}) });
        observedStructure = targets;
      }
      const parents = [];
      for (let parent = content.parentElement; parent; parent = parent.parentElement) parents.push(parent);
      if (parents.length !== observedParents.length || parents.some((parent, i) => parent !== observedParents[i])) {
        lifecycle.disconnect();
        for (const parent of parents) lifecycle.observe(parent, { childList: true });
        observedParents = parents;
      }
    }

    function discover() {
      if (isDots()) {
        mounted = [...content.querySelectorAll('article.message-row[data-message-id]')];
        pending = [];
        const found = [], keys = new Set();
        let userTurn = null;
        for (const element of mounted) {
          if (element.closest('[hidden], [aria-hidden="true"]')) continue;
          if (element.classList.contains('self')) {
            userTurn = null;
            const user = element.querySelector('.message-text'), key = nodeKey(element);
            if (!user) { pending.push(element); continue; }
            if (!key || keys.has(key)) continue;
            keys.add(key);
            userTurn = { key, element, user, responseElement: null };
            found.push(userTurn);
          } else if (userTurn && !userTurn.responseElement) {
            userTurn.responseElement = element.querySelector('.message-text');
          }
        }
        return found;
      }
      const candidates = [...content.querySelectorAll(TURN)];
      mounted = candidates;
      pending = [];
      const next = [];
      const keys = new Set();
      for (const element of candidates) {
        if (element.closest('[hidden], [aria-hidden="true"]')) continue;
        if (element.parentElement?.closest(TURN)) continue;
        const user = element.querySelector(USER);
        const oldUser = element.getAttribute('data-turn') === 'user';
        if (!user && !oldUser) {
          if (element.hasAttribute('data-turn-key')) pending.push(element);
          continue;
        }
        const id = element.getAttribute('data-turn-key') || element.getAttribute('data-testid');
        const key = `turn:${id}`;
        if (keys.has(key)) continue;
        keys.add(key);
        next.push({ key, element, user });
      }
      // Legacy pages without wrappers still expose message roles.
      if (!candidates.length) {
        for (const user of content.querySelectorAll(USER)) {
          if (user.parentElement?.closest(USER)) continue;
          const id = user.getAttribute('data-message-id');
          if (id) next.push({ key: `message:${id}`, element: user, user });
        }
      }
      if (!candidates.length) mounted = next.map(item => item.element);
      return next;
    }

    function refresh() {
      // Explicit loads/calibration may refresh before an observer's timer fires.
      win.clearTimeout(timer);
      timer = 0;
      if (stopped || doc.hidden || !content?.isConnected) return;
      if (checkRoute()) return;
      if (preferredRoot() !== content) { bind(); return; }
      const found = discover().filter(item => {
        const owner = staleElements?.get(item.element);
        // A previous route can stay mounted during a slow or mixed transition.
        // Changed IDs on reused elements and fresh mounts remain eligible.
        return !owner || owner.route === route || owner.key !== item.key;
      });
      stats.refreshes += 1;
      const previousComplete = historyComplete;
      const previousHead = chronology[0];
      let changed = false, added = false;
      measure();
      const scrollRect = viewport();
      // Read geometry together, before rendering or updating any navigation DOM.
      const measured = found.map(item => {
        const rect = item.element.getBoundingClientRect();
        return { ...item, top: rect.top - scrollRect.top + position(), bottom: rect.bottom - scrollRect.top + position() };
      }).filter(item => item.bottom > item.top);
      positionedTailKey = null;
      if (!measured.length && mounted.length) {
        for (const item of positioned) {
          const record = cache.get(item.key);
          if (record) { record.element = null; record.responseElement = null; }
        }
        loaded = positioned = [];
        watch();
        return;
      }
      const rootRect = content.getBoundingClientRect();
      const end = rootRect.bottom - scrollRect.top + position();
      const last = measured.at(-1);
      if (isDots() && last && !pending.length) {
        // Answers are separate articles, potentially far below the last prompt.
        // Reserved virtual space after the final article must not count as tail.
        const tailRect = mounted.at(-1)?.getBoundingClientRect();
        if (tailRect?.height > 0 && Math.abs(tailRect.bottom - scrollRect.top + position() - end) <= 96) positionedTailKey = last.key;
      }
      const atDotsEnd = Boolean(positionedTailKey && Math.abs(position() - geometry.max) <= 2);
      const overlapping = measured.find(item => cache.has(item.key));
      // Older server pages prepend to a transcript whose latest end was known.
      // An overlapping anchor gives a better translation once it mounts again.
      const shift = overlapping ? overlapping.top - cache.get(overlapping.key).top
        : tailKnown && transcriptEnd !== null ? end - transcriptEnd : 0;
      const previousPositioned = positioned;
      positioned = measured;
      const live = new Set(measured.map(item => item.key));
      let retiredRecords = false;
      if (isDots() && measured.length && provisionalKeys.size) {
        for (const key of provisionalKeys) if (!live.has(key)) {
          const old = cache.get(key);
          // A temporary client UUID is valid only while mounted. Confirmed IDs
          // retain their chronology when virtualized; do not deduplicate message text.
          const replacement = measured.find(item => item.element === old?.element && !provisionalDotsKey(item.key));
          if (jump?.key === key) cancelJump(false);
          if (selectedKey === key) selectedKey = replacement?.key || null;
          if (activeKey === key) activeKey = replacement?.key || null;
          if (previewKey === key) hidePreview();
          scan?.pendingKeys.delete(key);
          cache.delete(key); provisionalKeys.delete(key);
          retiredRecords = changed = true;
        }
        if (retiredRecords) chronology = chronology.filter(key => cache.has(key));
      }

      if (Math.abs(shift) > 2) for (const item of cache.values()) {
        if (!live.has(item.key)) { item.top += shift; item.bottom += shift; }
      }
      transcriptEnd = end;
      if (measured.some(item => item.bottom >= end - 96)) tailKnown = true;
      // Only the preceding mounted window can have newly unmounted elements.
      for (const item of previousPositioned) if (!live.has(item.key)) {
        const record = cache.get(item.key);
        if (record) { record.element = null; record.responseElement = null; }
      }
      loaded = measured.map(item => item.element);
      for (const item of measured) {
        scan?.pendingKeys.delete(item.key);
        const previous = cache.get(item.key);
        // User previews are read once per mounted element, never on every scroll frame.
        if (!previous || previous.element !== item.element || previous.responseElement !== item.responseElement || !previous.prompt) {
          item.prompt = prefix(item.user || item.element, 180);
          item.answer = prefix(responseNode(item), 260);
        }
        if (!previous || item.prompt !== undefined && (item.prompt !== previous.prompt || (item.answer || '').slice(0, 140) !== (previous.answer || '').slice(0, 140))) changed = true;
        const { user, ...record } = item;
        if (previous) Object.assign(previous, record);
        else { cache.set(item.key, record); added = true; }
        if (isDots() && provisionalDotsKey(item.key)) provisionalKeys.add(item.key);
      }
      let previousIndex = -1, reordered = false;
      for (const item of measured) {
        const index = indexes.get(item.key);
        if (index === undefined) continue;
        if (index < previousIndex) { reordered = true; break; }
        previousIndex = index;
      }
      if (atDotsEnd && indexes.has(last.key) && indexes.get(last.key) !== items.length - 1) reordered = true;
      // Existing records retain their identity, so layout changes do not need
      // an O(total cached turns) order copy, array rebuild or key-index rebuild.
      if (added || retiredRecords || reordered) {
        chronology = mergeTimeline(chronology, measured, cache, scan?.anchor, scan?.atStart, atDotsEnd);
        items = chronology.map(key => cache.get(key));
        rebuildIndexes();
      }
      if (reordered) changed = true;
      // Only normal ChatGPT exposes a transcript end independent of paged Dots
      // windows. A missing tail, reserved virtual space or pending turn is not proof.
      if (!isDots() && last && mounted.at(-1) === last.element &&
          Math.abs(position() - geometry.max) <= 2 && last.bottom >= end - 96) {
        confirmedTailKey = last.key;
        const lastIndex = indexes.get(last.key);
        if (lastIndex < items.length - 1) {
          const removed = items.slice(lastIndex + 1);
          for (const item of removed) { cache.delete(item.key); provisionalKeys.delete(item.key); }
          if (jump && !cache.has(jump.key)) cancelJump(false);
          if (selectedKey && !cache.has(selectedKey)) selectedKey = null;
          if (activeKey && !cache.has(activeKey)) activeKey = null;
          if (previewKey && !cache.has(previewKey)) hidePreview();
          chronology = chronology.slice(0, lastIndex + 1);
          items = items.slice(0, lastIndex + 1);
          historyComplete = false;
          retiredRecords = changed = true;
          rebuildIndexes();
        }
      }
      if ((retiredRecords || reordered) && searchSubmitted) {
        cancelBrowse(searchBrowse, searchDock);
        const key = searchMatches[searchIndex]?.key, previousIndex = searchIndex;
        const matches = new Map(searchMatches.filter(item => cache.has(item.key)).map(item => [item.key, item]));
        // Only the mounted window is checked for newly confirmed matches.
        // Preserve the submitted query even if the input now contains an unsubmitted edit.
        for (const item of searchNodes(measured.map(item => cache.get(item.key)), searchQuery)) matches.set(item.key, item);
        searchMatches = [...matches.values()].sort((a, b) => indexes.get(a.key) - indexes.get(b.key));
        const retained = searchMatches.findIndex(item => item.key === key);
        searchIndex = retained >= 0 ? retained : Math.max(0, Math.min(previousIndex, searchMatches.length - 1));
        layoutSearch(); renderSearch();
      }
      if (previousHead && chronology[0] !== previousHead) historyComplete = false;
      if (scan) {
        if (measured.length) scan.anchor = measured.at(-1).key;
        for (const element of pending) {
          const key = nodeKey(element);
          if (!cache.has(key)) scan.pendingKeys.add(key);
        }
      }
      updateHistoryState();
      if (changed || historyComplete !== previousComplete) markDirty();
      watch();
      correctJump();
      if (!scan) syncActive();
      render();
      follow();
      if (previewExpanded) renderPreview();
    }

    function schedule() {
      if (!timer && !doc.hidden && !stopped) timer = win.setTimeout(refresh, 180);
    }

    function checkRoute() {
      const identity = pageIdentity(), next = identity.route;
      if (next === route) return false;
      flushSaved();
      staleElements ||= new WeakMap();
      for (const item of positioned) staleElements.set(item.element, { route, key: item.key });
      route = next;
      savedThread = identity.thread;
      waitingKey = null;
      cancelRestore();
      stopRailMotion();
      historyComplete = false;
      chronology = []; transcriptEnd = null; tailKnown = false; confirmedTailKey = null;
      cancelScan(false);
      cancelJump(false);
      cache.clear(); provisionalKeys.clear();
      indexes.clear();
      items = [];
      activeKey = selectedKey = null; loaded = positioned = [];
      hidePreview();
      toast('');
      hydrate();
      render();
      schedule();
      return true;
    }

    function preferredRoot() {
      if (isDots()) return dotsRoot();
      for (const selector of ROOTS) {
        const node = [...doc.querySelectorAll(selector)].find(renderedRoot);
        if (node) return node;
      }
      return null;
    }

    function bind() {
      if (stopped) return;
      checkRoute();
      syncProfile();
      const next = preferredRoot();
      if (!next) {
        const resumeKey = jump?.key || waitingKey;
        detach();
        waitingKey = resumeKey;
        // Cached SPA pages may become visible by CSS alone. Observe their
        // boxes while waiting; do not poll or watch every class mutation.
        const candidates = isDots()
          ? doc.querySelectorAll('[data-role="messages-scroll"] .message-list')
          : doc.querySelectorAll(ROOTS.join(','));
        for (const node of candidates) resize.observe(node);
        boot.observe(doc.body, { childList: true, subtree: true });
        return;
      }
      boot.disconnect();
      if (next === content && content.isConnected) return;
      const nextScroller = findScroller(next);
      const resumeJump = jump && jump.route === route && jump.container === nextScroller;
      const resumeKey = jump?.key || waitingKey;
      const resumePreview = Boolean(jump?.keepPreview || searchOpen && searchSubmitted);
      // Paging may replace the message wrapper inside the same scrollport.
      // Keep one load job, its original anchor and its overall deadline.
      detach(Boolean(resumeJump));
      waitingKey = resumeJump ? null : resumeKey;
      content = next;
      scroller = nextScroller;
      scroller.addEventListener('scroll', onScroll, { passive: true });
      resize.observe(content);
      resize.observe(scroller);
      watch();
      refresh();
      if (waitingKey) { const key = waitingKey; waitingKey = null; navigate(key, resumePreview); }
    }

    function detach(preserveJump = false) {
      confirmedTailKey = positionedTailKey = null;
      stopRailMotion();
      cancelScan(false);
      if (!preserveJump) cancelJump(false);
      structure.disconnect();
      lifecycle.disconnect();
      observedStructure.clear(); observedParents = [];
      resize.disconnect();
      scroller?.removeEventListener('scroll', onScroll);
      for (const item of positioned) {
        const record = cache.get(item.key);
        if (record) { record.element = null; record.responseElement = null; }
      }
      loaded = pending = mounted = positioned = [];
      content = scroller = null;
      render();
    }

    function navigate(key, keepPreview = false) {
      if (profileBlocked) return;
      // Never scroll a previous conversation after a client-side route change.
      if (checkRoute()) { bind(); return; }
      cancelScan(false);
      cancelJump(false);
      if (!keepPreview) hidePreview();
      const item = cache.get(key);
      if (!item) return;
      cancelRestore();
      const originalSelection = selectedKey;
      selectedKey = key;
      setActive(key);
      if (!scroller) { waitingKey = key; toast('正在等待对话页面加载…', true); return; }
      measure();
      const first = loaded.find(element => element.getBoundingClientRect().bottom > viewport().top);
      const anchorKey = items.find(record => record.element === first)?.key;
      const job = { key, keepPreview, attempts: 0, timer: 0, route, container: scroller,
        stage: item.element?.isConnected ? 'calibrate' : 'load', saved: position(), anchorKey, originalSelection,
        atBottom: Math.abs(position() - geometry.max) <= 2,
        offset: first ? first.getBoundingClientRect().top - viewport().top : 0 };
      jump = job;
      if (job.stage === 'load') loadTarget(job);
      else { move(item.top - 24); correctJump(); }
    }

    function cancelJump(restorePosition) {
      const job = jump;
      waitingKey = null;
      if (!job) return;
      win.clearTimeout(job.timer);
      jump = null;
      if (job.stage === 'load') {
        if (restorePosition) { selectedKey = null; restore(job); }
        toast('已停止加载目标节点。');
      } else toast('');
    }

    function correctJump() {
      const job = jump;
      if (!job || job.stage !== 'calibrate' || job.route !== route) return;
      win.clearTimeout(job.timer);
      const item = cache.get(job.key);
      if (!item) { jump = null; return; }
      if (item.element?.isConnected) {
        const delta = item.element.getBoundingClientRect().top - viewport().top - 24;
        const destination = Math.max(0, Math.min(geometry.max, position() + delta));
        if (Math.abs(destination - position()) > 3) move(destination);
        else { jump = null; toast(''); return; }
      } else move(item.top - 24);
      if (++job.attempts >= 12) {
        jump = null;
        toast('目标位置仍在调整，可稍后重试。');
      } else job.timer = win.setTimeout(() => {
        if (jump !== job) return;
        refresh();
      }, 180);
    }

    async function loadTarget(job) {
      const started = Date.now();
      let steps = 0, covered = 0, previousPage = null, lastProgress = started, estimated = false;
      toast('正在加载目标节点… · Esc 或再次点击可取消', true);
      try {
        while (jump === job && job.route === route && job.container === scroller &&
               scroller?.isConnected && !doc.hidden && steps++ < 600 && Date.now() - started < (options.loadTimeout || 120000)) {
          refresh();
          if (jump !== job) return;
          const item = cache.get(job.key);
          if (item?.element?.isConnected) {
            job.stage = 'calibrate'; correctJump(); return;
          }
          const targetIndex = indexes.get(job.key);
          if (targetIndex === undefined) break;
          const first = positioned[0], last = positioned.at(-1);
          const firstIndex = indexes.get(first?.key), lastIndex = indexes.get(last?.key);
          const pendingTarget = mounted.some(element => nodeKey(element) === job.key);
          const older = item.top < 0 || firstIndex !== undefined && targetIndex < firstIndex && position() <= 2;
          if (older && !pendingTarget) {
            // Dots can page without a loading sentinel. Stable height for a few
            // frames is not completion: keep this target until paging progresses
            // or the bounded no-progress/global timeout expires.
            const page = { first:first?.key, last:last?.key, count:mounted.length, end:transcriptEnd, max:geometry.max };
            if (!previousPage || page.first !== previousPage.first || page.last !== previousPage.last ||
                page.count !== previousPage.count || Math.abs(page.end - previousPage.end) > 2 ||
                Math.abs(page.max - previousPage.max) > 2 || earlierLoading()) lastProgress = Date.now();
            previousPage = page;
            if (Date.now() - lastProgress >= 15000) break;
            toast(`正在加载更早的历史以定位第 ${targetIndex + 1} 轮… · Esc 可取消`, true);
            move(0);
            await pause(300);
            if (jump !== job) return;
            estimated = false;
            continue;
          }
          previousPage = null;
          if (pendingTarget) { covered = 0; await pause(180); continue; }
          const step = Math.max(120, geometry.height * .65);
          let destination;
          if (!estimated) { destination = Math.max(0, item.top - 24); estimated = true; }
          else if (firstIndex !== undefined && targetIndex < firstIndex) destination = Math.max(0, position() - step);
          else if (lastIndex !== undefined && targetIndex > lastIndex) destination = Math.min(geometry.max, position() + step);
          else {
            // Neighbouring mounted IDs bracket the target: allow hydration to settle,
            // then report a missing/changed branch instead of loading the entire transcript.
            if (++covered >= 12) break;
            destination = Math.max(0, item.top - 24);
          }
          move(destination);
          await pause(240);
        }
        if (jump === job) {
          // A final page may commit during the last wait, just as a limit expires.
          // Give its mounted target precedence over restoring the old viewport.
          refresh();
          if (jump !== job) return;
          if (cache.get(job.key)?.element?.isConnected) { job.stage = 'calibrate'; correctJump(); return; }
          jump = null; selectedKey = null;
          restore(job);
          toast('暂未找到该节点，可能仍在加载或当前分支已变化；缓存节点已保留，可重试。');
        }
      } catch {
        if (jump === job) { jump = null; selectedKey = null; restore(job); toast('目标加载中断，可稍后重试。'); }
      }
    }

    const pause = ms => new Promise(resolve => {
      const timer = win.setTimeout(() => { pauses.delete(timer); resolve(); }, ms);
      pauses.set(timer, resolve);
    });
    function cancelPauses() {
      for (const [timer, resolve] of pauses) { win.clearTimeout(timer); resolve(); }
      pauses.clear();
    }
    function earlierLoading() {
      const leading = content?.firstElementChild;
      if (!leading || !leading.matches('[role="status"]') && !leading.querySelector('[role="status"]')) return false;
      return /loading\s+(earlier|older|previous)|加载.*(更早|历史|之前)|(更早|历史|之前).*加载/i.test(leading.textContent.slice(0, 180));
    }
    function updateHistoryState() {
      // Loading already cached pages does not mean the index is incomplete.
      // A sentinel above the oldest known mounted ID does signal unknown history.
      if (earlierLoading()) {
        if (positioned.some(item => item.key === chronology[0])) historyComplete = false;
        return;
      }
      if (!items.length || historyComplete) return;
      // Dots may have paged older messages despite mounting every current article.
      // Only an explicit history scan can establish completeness for this surface.
      if (isDots()) return;
      // Cached intervals survive virtual unmounts. An uninterrupted range from
      // transcript start to end means there are no undiscovered history nodes.
      if (pending.some(element => !cache.has(nodeKey(element)))) return;
      if (!content.querySelector('[data-turn-key]')) { historyComplete = true; return; }
      const rect = content.getBoundingClientRect();
      const origin = rect.top - viewport().top + position();
      let end = origin;
      for (const item of items) {
        if (item.top > end + 96) return;
        end = Math.max(end, item.bottom);
      }
      if (end >= origin + rect.height - 96) historyComplete = true;
    }

    async function buildIndex() {
      if (profileBlocked) return;
      if (scan) { cancelScan(true); return; }
      if (!scroller || doc.hidden) return;
      const originalSelection = selectedKey;
      releaseSelection();
      measure();
      const first = loaded.find(element => element.getBoundingClientRect().bottom > viewport().top);
      const anchorKey = items.find(item => item.element === first)?.key;
      const job = { route, container: scroller, saved: position(), anchorKey, originalSelection,
        atBottom: Math.abs(position() - geometry.max) <= 2,
        offset: first ? first.getBoundingClientRect().top - viewport().top : 0,
        cancelled: false, started: Date.now(), pendingKeys: new Set(), atStart: true, anchor: null };
      scan = job;
      indexButton.setAttribute('aria-busy', 'true');
      indexButton.setAttribute('aria-label', '正在加载过去的对话，点击取消');
      render();
      hidePreview();
      let y = 0, steps = 0, bottomPasses = 0, historyTimedOut = false;
      try {
        while (scan === job && !job.cancelled && job.route === pageIdentity().route && job.container.isConnected && !doc.hidden) {
          job.atStart = y === 0;
          measure();
          move(y);
          await pause(240);
          if (scan !== job) break;
          refresh();
          if (y === 0) {
            // Current ChatGPT also pages older history from the server. Keep the top
            // sentinel visible until paging settles; never report that a partial page is complete.
            const deadline = Date.now() + 30000;
            let stable = 0, previousMax = geometry.max;
            while (scan === job && stable < 4 && Date.now() < deadline) {
              const loading = earlierLoading();
              stable = !loading && Math.abs(geometry.max - previousMax) < 2 ? stable + 1 : 0;
              previousMax = geometry.max;
              if (loading) toast(`正在加载更早的历史：已发现 ${items.length} 轮 · 可取消`, true);
              move(0);
              await pause(300);
              if (scan !== job) break;
              refresh();
            }
            if (scan !== job) break;
            if (earlierLoading()) { historyTimedOut = true; break; }
          }
          // Server paging can mount the entire transcript at once. Once all
          // intervals are covered, there is nothing left to discover by
          // walking every screen of already indexed answers.
          if (historyComplete && !job.pendingKeys.size) { bottomPasses = 2; break; }
          // Scroll events and virtual DOM commits can lag behind scrollTop. Wait for
          // actual message content at this viewport before advancing (only while indexing).
          for (let retry = 0; retry < (y >= geometry.max - 2 ? 20 : 12); retry++) {
            const view = viewport();
            const ready = mounted.some(element => {
              if (!element.isConnected || !element.querySelector(isDots() ? ".message-text" : `${USER}, ${RESPONSE}`)) return false;
              const rect = element.getBoundingClientRect();
              return rect.height > 0 && rect.bottom > view.top && rect.top < view.bottom;
            });
            const missingTail = y >= geometry.max - 2 && pending.some(element => !cache.has(nodeKey(element)));
            if (ready && !missingTail || scan !== job) break;
            await pause(150);
            if (scan !== job) break;
            refresh();
          }
          // Lazy heights may shift after mounting. Do not advance past a viewport we missed.
          for (let retry = 0; retry < 3 && Math.abs(position() - Math.min(y, geometry.max)) > geometry.height * .2; retry++) {
            move(y);
            await pause(240);
            if (scan !== job) break;
            refresh();
          }
          if (scan !== job) break;
          toast(`正在扫描历史消息：${items.length} 轮 · 完成后返回原位置 · Esc 取消`, true);
          if (++steps >= 600 || Date.now() - job.started > 120000) break;
          if (y >= geometry.max - 2) {
            if (++bottomPasses >= 2) break;
            y = geometry.max;
          } else {
            bottomPasses = 0;
            y = Math.min(geometry.max, y + Math.max(200, geometry.height * .7));
          }
        }
      } finally {
        if (scan === job) {
          scan = null;
          if (bottomPasses >= 2) {
            historyComplete = !earlierLoading() && !job.pendingKeys.size;
            markDirty();
            // Unmounting and delayed hydration are not proof that a turn was deleted.
            // Retain discovered entries; a real conversation switch clears the cache.
            refresh();
          }
          restore(job);
          toast(`已索引 ${items.length} 轮${historyTimedOut || job.pendingKeys.size ? '（部分历史仍在加载，请稍后再次补全）' : steps >= 600 || Date.now() - job.started > 120000 ? '（达到扫描上限，可继续补全）' : ''}`);
        }
      }
    }

    function restore(job) {
      cancelRestore();
      indexButton.removeAttribute('aria-busy');
      indexButton.setAttribute('aria-label', '点击加载过去的对话');
      render();
      if (job.route !== pageIdentity().route || job.container !== scroller || !scroller?.isConnected) return;
      selectedKey = cache.has(job.originalSelection) ? job.originalSelection : null;
      measure();
      move(job.atBottom ? geometry.max : (cache.get(job.anchorKey)?.top ?? job.saved + job.offset) - job.offset);
      // Keep the original viewport, including when its virtualized anchor remounts.
      restoreJob = job;
      restoreTimer = win.setTimeout(() => {
        restoreTimer = 0;
        if (restoreJob !== job) return;
        restoreJob = null;
        if (job.route !== route || job.container !== scroller || stopped) return;
        refresh();
        const anchor = cache.get(job.anchorKey)?.element;
        if (job.atBottom) move(geometry.max);
        else if (anchor?.isConnected) {
          const delta = anchor.getBoundingClientRect().top - viewport().top - job.offset;
          move(position() + delta);
        }
        onScroll();
        follow(true, true);
      }, 280);
    }

    function cancelRestore() {
      win.clearTimeout(restoreTimer); restoreTimer = 0;
      restoreJob = null;
    }

    function cancelScan(restorePosition) {
      if (!scan) return;
      const job = scan;
      job.cancelled = true;
      scan = null;
      indexButton.removeAttribute('aria-busy');
      indexButton.setAttribute('aria-label', '点击加载过去的对话');
      render();
      if (restorePosition) restore(job);
      toast('索引已停止，已发现的节点仍可使用。');
    }

    function interrupt(event) {
      if (event.composedPath().includes(host) && event.key !== "Escape") return;
      if (event.type === 'keydown' && !['Escape', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      const restorePosition = event.type === 'keydown' && event.key === 'Escape';
      hidePreview();
      cancelJump(restorePosition);
      if (!restorePosition) releaseSelection();
      cancelScan(restorePosition);
    }
    function releaseSelection() {
      stopRailMotion();
      cancelRestore();
      selectedKey = null;
      cancelJump(false);
    }
    function pointerIntent(event) {
      if (!event.composedPath().includes(host)) { hidePreview(); releaseSelection(); }
    }
    function visible() {
      if (doc.hidden) { hidePreview(); flushSaved(); releaseSelection(); cancelScan(false); return; }
      bind();
      schedule();
    }

    rail.addEventListener('wheel', stopRailMotion, { passive: true });
    rail.addEventListener('touchstart', stopRailMotion, { passive: true });
    rail.addEventListener('scroll', () => { if (!railMotion) render(); if (!previewExpanded && !previewKeyboard && !searchOpen) hidePreview(); }, { passive: true });
    nav.addEventListener('pointerenter', () => { previewPointer = true; navInside = hovered = true; win.clearTimeout(previewCloseTimer); });
    nav.addEventListener('pointerleave', () => { navInside = false; hovered = previewInside; delayHidePreview(); });
    preview.addEventListener('pointerenter', expandPreview);
    preview.addEventListener('pointerleave', () => { previewInside = false; hovered = navInside; delayHidePreview(); });
    preview.addEventListener('focusin', expandPreview);
    preview.addEventListener('focusout', delayHidePreview);
    preview.addEventListener('click', event => {
      if (searchDock.contains(event.target)) return;
      const button = event.target.closest('button');
      if (button?.hasAttribute('data-history')) buildIndex();
      else if (button?.dataset.key) navigate(button.dataset.key);
    });
    preview.addEventListener('wheel', event => {
      if (searchDock.contains(event.target)) return;
      event.preventDefault();
      if (!previewKey || !event.deltaY) return;
      expandPreview();
      if (event.timeStamp - previewWheelTime > 160) previewWheel = 0;
      previewWheelTime = event.timeStamp;
      previewWheel += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 80 : 1);
      if (Math.abs(previewWheel) < 36) return;
      const step = Math.sign(previewWheel); previewWheel = 0;
      queueBrowse(previewBrowse, preview, indexes.get(previewKey), items, step, (index, key) => {
        const target = indexes.get(key), current = indexes.get(previewKey);
        if (target !== undefined && current !== undefined) shiftPreview(target - current);
      });
    }, { passive: false });
    preview.addEventListener('keydown', event => {
      if (searchDock.contains(event.target)) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); expandPreview(); shiftPreview(event.key === 'ArrowDown' ? 1 : -1);
        previewCards.get(previewKey)?.button.focus({ preventScroll: true });
      }
    });
    searchToggle.addEventListener('click', () => {
      expandPreview(); searchOpen = true;
      setAttribute(preview, 'data-search-open', '');
      layoutSearch(); searchInput.focus({ preventScroll: true });
    });
    searchForm.addEventListener('submit', submitSearch);
    searchDock.addEventListener('wheel', event => {
      event.stopPropagation(); event.preventDefault();
      if (!searchList.contains(event.target) || !searchMatches.length || !event.deltaY) return;
      if (event.timeStamp - searchWheelTime > 160) searchWheel = 0;
      searchWheelTime = event.timeStamp;
      searchWheel += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 80 : 1);
      if (Math.abs(searchWheel) < 36) return;
      const step = Math.sign(searchWheel); searchWheel = 0;
      queueBrowse(searchBrowse, searchDock, searchIndex, searchMatches, step, selectSearch);
    }, { passive: false });
    searchRows.addEventListener('click', event => {
      const button = event.target.closest('.search-result');
      if (button?.dataset.key) {
        selectSearch(Number(button.dataset.searchIndex));
        navigate(button.dataset.key, true);
      }
    });
    searchRows.addEventListener('keydown', event => {
      const button = event.target.closest('.search-result');
      if (!button) return;
      let next = Number(button.dataset.searchIndex);
      if (event.key === 'ArrowDown') next++;
      else if (event.key === 'ArrowUp') next--;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = searchMatches.length - 1;
      else return;
      event.preventDefault();
      selectSearch(next);
      searchButtons.get(searchMatches[searchIndex]?.key)?.button.focus({ preventScroll: true });
    });
    marks.addEventListener('pointerover', event => showPreview(event.target.closest('button')));
    marks.addEventListener('focusin', event => showPreview(event.target.closest('button'), true));
    marks.addEventListener('focusout', delayHidePreview);
    marks.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button === indexButton) buildIndex();
      else if (jump?.stage === 'load' && jump.key === button?.dataset.key) cancelJump(true);
      else navigate(button?.dataset.key);
    });
    marks.addEventListener('keydown', event => {
      const button = event.target.closest('button');
      const i = indexes.get(button?.dataset.key) ?? -1;
      let next = i;
      if (event.key === 'ArrowDown') next++;
      else if (event.key === 'ArrowUp') next--;
      else if (event.key === 'Home') next = indexButton.hidden ? 0 : -1;
      else if (event.key === 'End') next = items.length - 1;
      else if (event.key === 'PageDown') next += Math.max(1, Math.floor(railHeight / pitch) - 2);
      else if (event.key === 'PageUp') next -= Math.max(1, Math.floor(railHeight / pitch) - 2);
      else return;
      event.preventDefault();
      next = Math.max(indexButton.hidden ? 0 : -1, Math.min(items.length - 1, next));
      animateRail(Math.max(0, (next + (indexButton.hidden ? 0 : 1)) * pitch - railHeight / 2));
      render(next);
      (next < 0 ? indexButton : buttons.get(items[next]?.key))?.focus({ preventScroll: true });
    });
    doc.addEventListener('keydown', interrupt, true);
    doc.addEventListener('wheel', interrupt, { passive: true, capture: true });
    doc.addEventListener('touchstart', interrupt, { passive: true, capture: true });
    doc.addEventListener('pointerdown', pointerIntent, true);
    doc.addEventListener('visibilitychange', visible);
    win.addEventListener('resize', schedule, { passive: true });
    win.addEventListener('popstate', bind);
    win.addEventListener('pagehide', flushSaved);
    const routeSignal = () => { if (!stopped && checkRoute()) bind(); };
    // SPA history changes need not emit popstate or mutate the watched transcript.
    // Preserve existing wrappers and restore only our own hooks on teardown.
    const historyHooks = ['pushState', 'replaceState'].map(name => {
      const original = win.history[name];
      const wrapper = function (...args) {
        const result = original.apply(this, args);
        routeSignal();
        return result;
      };
      win.history[name] = wrapper;
      return { name, original, wrapper };
    });
    win.navigation?.addEventListener('navigatesuccess', routeSignal);
    theme.observe(doc.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-scheme'] });
    syncTheme();
    hydrate();
    render();
    bind();

    // Returned controller is used by the local browser fixture; no page globals or diagnostics loop.
    return {
      stats,
      flush: flushSaved,
      snapshot: () => ({ count: items.length, activeKey, selectedKey, mountedMarks: buttons.size, indexing: Boolean(scan), loadingTarget: jump?.stage === "load", animating: Boolean(railMotion), historyComplete,
        entries: items.map(({ key, top, prompt }) => ({ key, top, prompt })) }),
      stop() {
        if (stopped) return;
        flushSaved();
        stopped = true;
        hidePreview();
        detach();
        boot.disconnect();
        theme.disconnect();
        pixelQuery?.removeEventListener?.('change', schedule); pixelQuery = null;
        profileObserver.disconnect(); profileTargets = [];
        win.clearTimeout(timer);
        win.clearTimeout(statusTimer);
        win.cancelAnimationFrame(frame);
        cancelRestore();
        cancelPauses();
        doc.removeEventListener('keydown', interrupt, true);
        doc.removeEventListener('wheel', interrupt, true);
        doc.removeEventListener('touchstart', interrupt, true);
        doc.removeEventListener('pointerdown', pointerIntent, true);
        doc.removeEventListener('visibilitychange', visible);
        win.removeEventListener('resize', schedule);
        win.removeEventListener('popstate', bind);
        win.removeEventListener('pagehide', flushSaved);
        win.navigation?.removeEventListener('navigatesuccess', routeSignal);
        for (const { name, original, wrapper } of historyHooks) if (win.history[name] === wrapper) win.history[name] = original;
        cache.clear(); indexes.clear(); provisionalKeys.clear(); buttons.clear();
        items = chronology = []; staleElements = null;
        activeKey = selectedKey = waitingKey = null;
        host.remove();
      },
    };
  }
  return { activeAt, railRange, prefix, threadIdentity, mergeTimeline, decodeSaved, encodeSaved, createIndexStore, cacheKey, mergeSaved, searchNodes, start };
});
