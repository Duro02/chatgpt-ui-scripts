const assert = require('assert');
const { JSDOM } = require('jsdom');

const {
  isSeparatorText,
  markSeparatorParagraphs,
  start,
} = require('../chatgpt-claude-like-separator.user.js');

function createParagraph(textContent, hasBlockedInline = false) {
  const classes = new Set();

  return {
    textContent,
    querySelector: () => (hasBlockedInline ? {} : null),
    classList: {
      contains: (className) => classes.has(className),
      toggle: (className, force) => {
        if (force) {
          classes.add(className);
        } else {
          classes.delete(className);
        }
      },
    },
  };
}

assert.strictEqual(isSeparatorText('━━━━━━━━━━━━'), true);
assert.strictEqual(isSeparatorText('────────────'), true);
assert.strictEqual(isSeparatorText('---'), true);
assert.strictEqual(isSeparatorText('——'), true);
assert.strictEqual(isSeparatorText('———'), true);
assert.strictEqual(isSeparatorText('━ ━ ━ ━'), true);

assert.strictEqual(isSeparatorText('这是普通段落'), false);
assert.strictEqual(isSeparatorText('Phase 1 —— 有效'), false);
assert.strictEqual(isSeparatorText(''), false);
assert.strictEqual(isSeparatorText('━━ ok ━━'), false);

const separatorParagraph = createParagraph('━━━━━━━━━━━━');
const shortSeparatorParagraph = createParagraph('——');
const normalParagraph = createParagraph('这是普通段落');
const codeParagraph = createParagraph('---', true);

assert.strictEqual(
  markSeparatorParagraphs({
    querySelectorAll: () => [separatorParagraph, shortSeparatorParagraph, normalParagraph, codeParagraph],
  }),
  2
);
assert.strictEqual(separatorParagraph.classList.contains('claude-like-separator'), true);
assert.strictEqual(shortSeparatorParagraph.classList.contains('claude-like-separator'), true);
assert.strictEqual(normalParagraph.classList.contains('claude-like-separator'), false);
assert.strictEqual(codeParagraph.classList.contains('claude-like-separator'), false);

// The signed-in renderer no longer wraps answers in .markdown or .prose.
const dom = new JSDOM(`<main>
  <div data-markdown-text-style="assistant-message">
    <p id="rule">───</p><p><a href="#">---</a></p><p><code>---</code></p>
    <p><math>---</math></p><p>---<img alt=""></p>
  </div>
  <div contenteditable="true"><p>---</p></div>
  <article class="message-row self"><div data-markdown-text-style="assistant-message"><p>---</p></div></article>
</main>`);
const doc = dom.window.document;
markSeparatorParagraphs(doc);
assert.deepStrictEqual([...doc.querySelectorAll('.claude-like-separator')].map(p => p.id), ['rule']);
doc.querySelector('#rule').textContent = '普通正文';
markSeparatorParagraphs(doc);
assert.strictEqual(doc.querySelector('.claude-like-separator'), null);
async function checkStreamingReply() {
  const controller = start(doc);
  // An editor may rebuild a decorated paragraph when its class is touched.
  // Even writing the same class back can feed that update back to the script.
  const editor = doc.querySelector('[contenteditable] p');
  editor.className = 'placeholder';
  const editorChanges = new dom.window.MutationObserver(() => {});
  editorChanges.observe(editor, { attributes: true, attributeFilter: ['class'] });
  editor.textContent = '正在输入';
  await Promise.resolve();
  assert.strictEqual(editorChanges.takeRecords().length, 0, 'typing must not mutate editor classes');
  editorChanges.disconnect();
  const answer = doc.querySelector('[data-markdown-text-style]');
  answer.insertAdjacentHTML('beforeend', '<div><p>───</p></div>');
  const paragraph = answer.lastElementChild.firstElementChild;
  await Promise.resolve();
  assert.ok(paragraph.classList.contains('claude-like-separator'));
  paragraph.firstChild.appendData(' 正文');
  await Promise.resolve();
  assert.ok(!paragraph.classList.contains('claude-like-separator'));
  paragraph.textContent = '——';
  await Promise.resolve();
  assert.ok(paragraph.classList.contains('claude-like-separator'));
  paragraph.append(doc.createElement('img'));
  await Promise.resolve();
  assert.ok(!paragraph.classList.contains('claude-like-separator'));
  paragraph.textContent = '——';
  await Promise.resolve();
  editor.parentNode.append(paragraph);
  await Promise.resolve();
  assert.ok(!paragraph.classList.contains('claude-like-separator'));
  controller.stop();
  dom.window.close();
}

checkStreamingReply().then(() => console.log('chatgpt-claude-like-separator tests passed'));
