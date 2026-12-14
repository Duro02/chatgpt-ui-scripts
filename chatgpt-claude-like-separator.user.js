// ==UserScript==
// @name         ChatGPT Claude-like Separators
// @namespace    codex.local
// @version      0.1.2
// @description  Marks text-only separator paragraphs in ChatGPT so the Claude-like UserStyle can render them as warm grey rules.
// @author       duro
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function (root, factory) {
  const api = factory();

  if (
    typeof process === 'object' &&
    process.versions &&
    process.versions.node &&
    typeof module === 'object' &&
    module.exports
  ) {
    module.exports = api;
    return;
  }

  api.start(root.document);
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const SEPARATOR_CLASS = 'claude-like-separator';
  // Dots uses the same markdown style for both sides of a conversation.
  const MARKDOWN_SELECTOR = ':is(.markdown, .prose, [data-markdown-text-style="assistant-message"]) p:not(.message-row.self *, [data-user-message-bubble] *, [data-message-author-role="user"] *, [contenteditable="true"] *)';
  const BLOCKED_INLINE_SELECTOR = 'a, button, code, kbd, math, img, picture, pre, svg, table';

  function isSeparatorText(text) {
    const normalized = String(text || '').trim().replace(/\s+/g, '');

    if (normalized.length < 2 || normalized.length > 80) {
      return false;
    }

    return /^[━─—-]+$/.test(normalized);
  }

  function isPlainTextParagraph(paragraph) {
    return Boolean(paragraph) && !paragraph.querySelector(BLOCKED_INLINE_SELECTOR);
  }

  function updateParagraph(paragraph) {
    const shouldMark = isSeparatorText(paragraph.textContent) && isPlainTextParagraph(paragraph);
    if (shouldMark === paragraph.classList.contains(SEPARATOR_CLASS)) {
      return false;
    }
    paragraph.classList.toggle(SEPARATOR_CLASS, shouldMark);
    return true;
  }

  function markSeparatorParagraphs(documentRoot) {
    if (!documentRoot || !documentRoot.querySelectorAll) {
      return 0;
    }

    let changed = 0;
    const paragraphs = documentRoot.querySelectorAll(MARKDOWN_SELECTOR);

    paragraphs.forEach((paragraph) => {
      if (updateParagraph(paragraph)) {
        changed += 1;
      }
    });

    return changed;
  }

  function start(documentRoot) {
    if (!documentRoot || !documentRoot.documentElement) {
      return;
    }

    markSeparatorParagraphs(documentRoot);

    // Streaming text and menu changes must not rescan every mounted reply.
    const observer = new documentRoot.defaultView.MutationObserver((records) => {
      const pending = new Set();
      for (const { target, addedNodes } of records) {
        const element = target.nodeType === 1 ? target : target.parentElement;
        const paragraph = element?.closest('p');
        if (paragraph) pending.add(paragraph);
        for (const node of addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches('p')) pending.add(node);
          else node.querySelectorAll('p').forEach((p) => pending.add(p));
        }
      }
      for (const paragraph of pending) {
        if (!paragraph.isConnected) continue;
        if (paragraph.matches(MARKDOWN_SELECTOR)) updateParagraph(paragraph);
        // Removing an absent token can still rewrite class and retrigger an editor.
        else if (paragraph.classList.contains(SEPARATOR_CLASS)) paragraph.classList.remove(SEPARATOR_CLASS);
      }
    });
    observer.observe(documentRoot.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return { stop: () => observer.disconnect() };
  }

  return {
    isSeparatorText,
    markSeparatorParagraphs,
    start,
  };
});
