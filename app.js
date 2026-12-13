(() => {
  'use strict';
  const DB_NAME = 'goroku-v1';
  const DB_VERSION = 1;
  const STORE = 'words';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const formFields = ['word', 'ruby', 'meaning', 'synonyms', 'antonyms', 'example', 'note'];
  let db;
  let words = [];
  let activeWord = null;
  let pendingImport = null;
  let reviewMode = 'meaning';
  let lastReviewId = null;
  let toastTimer;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('word', 'word', { unique: false });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('データベースを開けませんでした。'));
      request.onblocked = () => reject(new Error('別のタブを閉じてから、もう一度お試しください。'));
    });
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('保存に失敗しました。'));
    });
  }

  function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('保存に失敗しました。'));
      transaction.onabort = () => reject(transaction.error || new Error('保存が中断されました。'));
    });
  }

  async function getAllWords() {
    const tx = db.transaction(STORE, 'readonly');
    return requestResult(tx.objectStore(STORE).getAll());
  }

  async function saveWord(entry) {
    const tx = db.transaction(STORE, 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore(STORE).put(entry);
    await done;
  }

  async function deleteWord(id) {
    const tx = db.transaction(STORE, 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore(STORE).delete(id);
    await done;
  }

  function today() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  function dateLabel(value) {
    if (!value) return '';
    const [y, m, d] = value.split('-').map(Number);
    return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
  }

  function sortedEntries(mode = 'newest', data = words) {
    const entries = [...data];
    if (mode === 'oldest') return entries.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    if (mode === 'kana') return entries.sort((a, b) => a.ruby.localeCompare(b.ruby, 'ja') || a.word.localeCompare(b.word, 'ja'));
    return entries.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }

  async function refresh() {
    words = await getAllWords();
    renderHome();
    renderShelf();
    renderReview();
    renderStats();
  }

  function navigate(page) {
    $$('.page').forEach((item) => item.classList.toggle('active', item.id === `page-${page}`));
    $$('.nav-item[data-page]').forEach((item) => item.classList.toggle('active', item.dataset.page === page));
    window.location.hash = page;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderHome() {
    const now = new Date();
    $('#today-label').textContent = new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(now);
    $('#total-count').textContent = words.length.toLocaleString('ja-JP');
    $('#month-count').textContent = words.filter((entry) => entry.date.slice(0, 7) === today().slice(0, 7)).length.toLocaleString('ja-JP');
    const currentDate = today();
    const monthDay = currentDate.slice(5);
    $('#anniversary-label').textContent = `${Number(monthDay.slice(0, 2))}月${Number(monthDay.slice(3, 5))}日`;
    const anniversaries = sortedEntries('newest', words.filter((entry) => entry.date < currentDate && entry.date.slice(5) === monthDay)).slice(0, 3);
    $('#anniversary-list').innerHTML = anniversaries.length
      ? anniversaries.map((entry) => `<button class="recent-item" data-open="${escapeHTML(entry.id)}"><span><span class="word-main">${escapeHTML(entry.word)}</span><span class="word-ruby">${escapeHTML(entry.ruby)}</span><span class="recent-meaning">${escapeHTML(entry.meaning)}</span></span><span class="date-label">${dateLabel(entry.date)}</span></button>`).join('')
      : '<p class="muted anniversary-empty">同じ日に登録した過去の言葉が、ここに並びます。</p>';
    const recent = sortedEntries().slice(0, 3);
    $('#recent-list').innerHTML = recent.length ? recent.map((entry) => `<button class="recent-item" data-open="${escapeHTML(entry.id)}"><span><span class="word-main">${escapeHTML(entry.word)}</span><span class="word-ruby">${escapeHTML(entry.ruby)}</span><span class="recent-meaning">${escapeHTML(entry.meaning)}</span></span><span class="date-label">${dateLabel(entry.date)}</span></button>`).join('') : '<p class="muted">最初の言葉を登録すると、ここに並びます。</p>';
  }

  function renderShelf() {
    const query = $('#search-input').value.trim().toLocaleLowerCase('ja');
    const filtered = words.filter((entry) => !query || [entry.word, entry.ruby, entry.meaning, entry.synonyms, entry.antonyms, entry.example, entry.note].some((value) => (value || '').toLocaleLowerCase('ja').includes(query)));
    const entries = sortedEntries($('#sort-select').value, filtered);
    const isCards = $('.segmented button.selected').dataset.view === 'cards';
    const list = $('#word-list');
    list.className = `word-list ${isCards ? 'cards-view' : 'list-view'}`;
    list.innerHTML = entries.map((entry) => isCards
      ? `<button class="word-card" data-open="${escapeHTML(entry.id)}"><span class="word-main">${escapeHTML(entry.word)}</span><span class="word-ruby">${escapeHTML(entry.ruby)}</span><span class="word-meaning">${escapeHTML(entry.meaning)}</span></button>`
      : `<button class="word-row" data-open="${escapeHTML(entry.id)}"><span class="date-label">${dateLabel(entry.date)}</span><span class="word-main">${escapeHTML(entry.word)}</span><span class="word-ruby">${escapeHTML(entry.ruby)}</span><span class="word-meaning">${escapeHTML(entry.meaning)}</span></button>`).join('');
    $('#result-count').textContent = query ? `${entries.length}件の検索結果` : `${entries.length}語を収録`;
    $('#empty-state').hidden = words.length > 0;
    $('#word-list').hidden = words.length === 0;
    $('#result-count').hidden = words.length === 0;
    if (words.length && entries.length === 0) list.innerHTML = '<p class="muted">一致する言葉が見つかりません。</p>';
    $('#clear-search').hidden = !query;
  }

  function openForm(entry = null) {
    activeWord = entry;
    $('#word-form').reset();
    $('#form-error').textContent = '';
    $('#optional-fields').hidden = true;
    $('#detail-toggle').textContent = '＋ 詳細項目を追加';
    $('#word-id').value = entry?.id || '';
    $('#form-title').textContent = entry ? '言葉を編集' : '言葉を登録';
    $('#form-eyebrow').textContent = entry ? 'EDIT ENTRY' : 'NEW ENTRY';
    $('#entry-date').value = entry?.date || today();
    for (const key of formFields) if (entry) $(`#${key}`).value = entry[key] || '';
    if (entry && (entry.synonyms || entry.antonyms || entry.example || entry.note)) {
      $('#optional-fields').hidden = false;
      $('#detail-toggle').textContent = '− 詳細項目を閉じる';
    }
    $('#word-dialog').showModal();
    setTimeout(() => $('#word').focus({ preventScroll: true }), 100);
  }

  function openDetail(entry) {
    activeWord = entry;
    const fields = [['意味', entry.meaning], ['似た言葉', entry.synonyms], ['対義語', entry.antonyms], ['例文', entry.example], ['備考', entry.note], ['登録日', dateLabel(entry.date)]];
    const reverse = words.filter((other) => other.id !== entry.id && [...relationParts(other.synonyms), ...relationParts(other.antonyms)].includes(entry.word));
    const reverseLinks = reverse.length ? `<div class="detail-field"><span class="detail-label">この語につながる言葉</span><div class="relation-links">${reverse.map((other) => `<button type="button" class="relation-link" data-open="${escapeHTML(other.id)}">${escapeHTML(other.word)}</button>`).join('')}</div></div>` : '';
    $('#detail-content').innerHTML = `<h2 class="detail-title">${escapeHTML(entry.word)}</h2><p class="detail-ruby">${escapeHTML(entry.ruby)}</p>${fields.filter(([, value]) => value).map(([label, value]) => `<div class="detail-field"><span class="detail-label">${label}</span><div class="detail-value">${label === '似た言葉' || label === '対義語' ? relationMarkup(value) : escapeHTML(value)}</div></div>`).join('')}${reverseLinks}`;
    if (!$('#detail-dialog').open) $('#detail-dialog').showModal();
  }

  function relationParts(value) {
    return String(value || '').split(/[、,，;；/\n]+/).map((item) => item.trim()).filter(Boolean);
  }

  function relationMarkup(value) {
    return `<div class="relation-links">${relationParts(value).map((part) => {
      const match = sortedEntries().find((entry) => entry.word === part);
      return match ? `<button type="button" class="relation-link" data-open="${escapeHTML(match.id)}">${escapeHTML(part)}</button>` : `<span>${escapeHTML(part)}</span>`;
    }).join('<span class="relation-separator"> · </span>')}</div>`;
  }

  async function handleSave(event) {
    event.preventDefault();
    const entry = Object.fromEntries(formFields.map((key) => [key, $(`#${key}`).value.trim()]));
    if (!entry.word || !entry.ruby || !entry.meaning) {
      $('#form-error').textContent = '言葉・ルビ・意味を入力してください。';
      return;
    }
    const id = $('#word-id').value;
    const duplicate = words.find((item) => item.word === entry.word && item.id !== id);
    if (duplicate && !window.confirm(`「${duplicate.word}」はすでに登録されています。\n\n以前の登録内容\n読み：${duplicate.ruby}\n意味：${duplicate.meaning}\n登録日：${dateLabel(duplicate.date)}\n\n重複を承知で登録を続けますか？`)) return;
    const stamp = new Date().toISOString();
    const saved = { ...entry, id: id || crypto.randomUUID(), date: $('#entry-date').value || today(), createdAt: activeWord?.createdAt || stamp, updatedAt: stamp };
    try {
      await saveWord(saved);
      $('#word-dialog').close();
      await refresh();
      showToast(id ? '変更を保存しました' : '言葉を本棚に追加しました');
      if (!id) navigate('shelf');
    } catch (error) {
      $('#form-error').textContent = `保存できませんでした。${error.message || ''}`;
    }
  }

  function renderReview() {
    const container = $('#review-card');
    const candidates = reviewMode === 'ruby' ? words.filter(isRubyQuizEligible) : words;
    if (!candidates.length) {
      const message = reviewMode === 'ruby'
        ? (words.length ? '漢字を含む言葉が登録されると、ルビ当てに出題されます。カタカナだけの言葉は対象外です。' : '言葉を登録すると、ここでルビを復習できます。')
        : '言葉を登録すると、ここで意味を復習できます。';
      container.innerHTML = `<p class="muted">${message}</p>${words.length ? '' : '<button class="primary-button" data-action="new">言葉を登録する</button>'}`;
      return;
    }
    const pool = candidates.length > 1 ? candidates.filter((entry) => entry.id !== lastReviewId) : candidates;
    const entry = pool[Math.floor(Math.random() * pool.length)];
    lastReviewId = entry.id;
    const isRuby = reviewMode === 'ruby';
    container.innerHTML = `<span class="eyebrow">${isRuby ? 'READ THE WORD' : 'TODAY\'S WORD'}</span><span class="review-word">${escapeHTML(entry.word)}</span>${isRuby ? '<span class="review-ruby-hint">読みを思い出してください</span>' : `<span class="review-ruby">${escapeHTML(entry.ruby)}</span>`}<div id="revealed-answer" hidden class="review-meaning">${escapeHTML(isRuby ? entry.ruby : entry.meaning)}</div><div class="review-actions"><button class="secondary-button" id="reveal-review-answer">${isRuby ? 'ルビを表示する' : '意味を表示する'}</button></div>`;
    $('#reveal-review-answer').addEventListener('click', () => {
      $('#revealed-answer').hidden = false;
      $('.review-actions').innerHTML = '<button class="primary-button" id="next-review">次の言葉へ</button>';
      $('#next-review').addEventListener('click', renderReview);
    }, { once: true });
  }

  function isRubyQuizEligible(entry) {
    return /\p{Script=Han}/u.test(entry.word) && normalizeReading(entry.word) !== normalizeReading(entry.ruby);
  }

  function renderStats() {
    $('#stats-total').textContent = words.length.toLocaleString('ja-JP');
    const grouped = (length, format) => {
      const counts = new Map();
      for (const entry of words) {
        const key = entry.date.slice(0, length);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return [...counts].sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([key, count]) => ({ label: format(key), count }));
    };
    renderChart($('#monthly-chart'), grouped(7, (key) => key.slice(2).replace('-', '/')));
    renderChart($('#yearly-chart'), grouped(4, (key) => key));
    renderPdfOptions();
    let lastBackup = null;
    try { lastBackup = localStorage.getItem('goroku-last-backup'); } catch {}
    $('#backup-reminder').textContent = !lastBackup ? 'まだバックアップがありません。大切な記録を守るため、JSONを保存しましょう。' : `最終バックアップ：${dateLabel(lastBackup)}${Math.floor((Date.now() - new Date(lastBackup).getTime()) / 86400000) > 30 ? ' — そろそろ新しいバックアップをおすすめします。' : ''}`;
  }

  function renderChart(container, data) {
    if (!data.length) { container.innerHTML = '<span class="muted">登録すると、ここに記録が表示されます。</span>'; return; }
    const max = Math.max(...data.map((item) => item.count));
    container.innerHTML = data.map((item) => `<div class="chart-column" title="${item.label}：${item.count}語"><span class="chart-count">${item.count}</span><span class="chart-bar" style="height:${Math.max(5, item.count / max * 55)}px"></span><span class="chart-label">${escapeHTML(item.label)}</span></div>`).join('');
  }

  function renderPdfOptions() {
    const select = $('#pdf-scope');
    if (!select) return;
    const previous = select.value || 'all';
    const years = [...new Set(words.map((entry) => entry.date.slice(0, 4)))].sort((a, b) => b.localeCompare(a));
    select.innerHTML = '<option value="all">全件</option>' + years.map((year) => `<option value="${escapeHTML(year)}">${escapeHTML(year)}年だけ</option>`).join('');
    if (previous === 'all' || years.includes(previous)) select.value = previous;
  }

  function normalizeReading(value) {
    return String(value || '').normalize('NFKC').replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
  }

  function kanaRow(reading) {
    const first = normalizeReading(reading).match(/[\u3041-\u3096]/)?.[0];
    const rows = [
      ['あ行', 'あいうえおぁぃぅぇぉ'], ['か行', 'かきくけこがぎぐげご'], ['さ行', 'さしすせそざじずぜぞ'],
      ['た行', 'たちつてとだぢづでどっ'], ['な行', 'なにぬねの'], ['は行', 'はひふへほばびぶべぼぱぴぷぺぽ'],
      ['ま行', 'まみむめも'], ['や行', 'やゆよゃゅょ'], ['ら行', 'らりるれろ'], ['わ行', 'わをん']
    ];
    return rows.find(([, letters]) => first && letters.includes(first))?.[0] || 'その他';
  }

  function exportPDF() {
    const scope = $('#pdf-scope').value;
    const entries = sortedEntries('kana', scope === 'all' ? words : words.filter((entry) => entry.date.slice(0, 4) === scope));
    if (!entries.length) { showToast('PDFにする言葉がありません'); return; }
    const groups = new Map();
    for (const entry of entries) {
      const row = kanaRow(entry.ruby);
      if (!groups.has(row)) groups.set(row, []);
      groups.get(row).push(entry);
    }
    const rangeLabel = scope === 'all' ? '全収録語' : `${scope}年版`;
    const exportDate = new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date());
    const groupContents = [...groups].map(([row, groupEntries]) => `<section class="pdf-kana-section"><h2 class="pdf-kana-heading">${row}</h2>${groupEntries.map((entry) => {
      const fields = [['意味', entry.meaning], ['例文', entry.example], ['似た言葉', entry.synonyms], ['対義語', entry.antonyms], ['備考', entry.note]].filter(([, value]) => value);
      return `<article class="pdf-word"><h3>${escapeHTML(entry.word)}</h3><p class="pdf-word-ruby">${escapeHTML(entry.ruby)} <span class="pdf-word-date">${dateLabel(entry.date)}</span></p>${fields.map(([label, value]) => `<div class="pdf-word-field"><span class="pdf-word-label">${label}</span><span class="pdf-word-text">${escapeHTML(value)}</span></div>`).join('')}</article>`;
    }).join('')}</section>`).join('');
    $('#print-document').innerHTML = `<header class="pdf-cover"><p class="pdf-cover-kicker">GOROKU · MY WORD BOOK</p><h1>私の語彙辞典</h1><p class="pdf-cover-subtitle">${rangeLabel}</p><span class="pdf-cover-rule"></span><p class="pdf-cover-meta">収録語数　${entries.length.toLocaleString('ja-JP')}語<br>作成日　${exportDate}</p></header><section class="pdf-intro"><h2>この巻について</h2><p>日々出会った言葉を集めた、私だけの日本語辞典です。</p><p>収録範囲：${rangeLabel}　／　${entries.length.toLocaleString('ja-JP')}語</p><h2>五十音案内</h2><div class="pdf-toc">${[...groups].map(([row, items]) => `<span>${row}　${items.length}語</span>`).join('')}</div></section>${groupContents}<footer class="pdf-running-footer"><span>GOROKU · ${rangeLabel}</span><span class="pdf-page-number"></span></footer>`;
    $('#print-document').setAttribute('aria-hidden', 'false');
    window.print();
  }

  async function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const isAppleTouchDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isAppleTouchDevice && navigator.share && typeof File !== 'undefined') {
      try {
        const file = new File([blob], filename, { type });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return true;
        }
      } catch (error) {
        if (error.name === 'AbortError') return false;
      }
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  }

  async function exportJSON() {
    const backup = { app: 'GOROKU', version: 1, exportedAt: new Date().toISOString(), words: sortedEntries('oldest') };
    try {
      if (await downloadFile(`goroku-backup-${today()}.json`, JSON.stringify(backup, null, 2), 'application/json;charset=utf-8')) {
        try { localStorage.setItem('goroku-last-backup', today()); } catch {}
        renderStats();
        showToast('JSONバックアップを作成しました');
      }
    } catch (error) { showToast(`書き出せませんでした：${error.message || ''}`); }
  }

  function csvCell(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }
  function exportCSV() {
    const headers = ['id', 'date', 'word', 'ruby', 'meaning', 'synonyms', 'antonyms', 'example', 'note', 'createdAt', 'updatedAt'];
    const lines = [headers, ...sortedEntries('oldest').map((entry) => headers.map((key) => entry[key] || ''))].map((row) => row.map(csvCell).join(',')).join('\r\n');
    downloadFile(`goroku-words-${today()}.csv`, `\uFEFF${lines}`, 'text/csv;charset=utf-8').then((saved) => { if (saved) showToast('CSVを書き出しました'); }).catch((error) => showToast(`書き出せませんでした：${error.message || ''}`));
  }

  function isValidBackup(value) {
    return value && value.app === 'GOROKU' && Number.isInteger(value.version) && value.version === 1 && Array.isArray(value.words) && value.words.every((entry) => entry && typeof entry.id === 'string' && entry.id.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && typeof entry.word === 'string' && entry.word.trim().length > 0 && typeof entry.ruby === 'string' && entry.ruby.trim().length > 0 && typeof entry.meaning === 'string' && entry.meaning.trim().length > 0 && typeof entry.createdAt === 'string' && typeof entry.updatedAt === 'string');
  }

  async function importJSON(file) {
    if (!file) return;
    try {
      const text = typeof file.text === 'function' ? await file.text() : await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('ファイルを読み込めませんでした。'));
        reader.readAsText(file, 'UTF-8');
      });
      const parsed = JSON.parse(String(text).replace(/^\uFEFF/, ''));
      if (!isValidBackup(parsed)) throw new Error('GOROKUのバックアップ形式ではありません。データは変更されていません。');
      pendingImport = parsed;
      $('#import-summary').textContent = `バックアップには${parsed.words.length}件の語が含まれています。復元方法を選んでください。`;
      $('#backup-error').textContent = '';
      $('#import-dialog').showModal();
    } catch (error) {
      $('#backup-error').textContent = `${error.message || 'ファイルを読み込めませんでした。'} データは変更されていません。`;
    } finally { $('#import-file').value = ''; }
  }

  async function applyImport(strategy) {
    if (!pendingImport) return;
    if (strategy === 'replace' && !window.confirm('現在の記録をすべて置き換えます。この操作を続けますか？')) return;
    try {
      const parsed = pendingImport;
      const tx = db.transaction(STORE, 'readwrite');
      const done = transactionDone(tx);
      const store = tx.objectStore(STORE);
      let imported = 0;
      if (strategy === 'replace') {
        store.clear();
        const ids = new Set();
        for (const entry of parsed.words) {
          if (ids.has(entry.id)) continue;
          ids.add(entry.id);
          store.put({ synonyms: '', antonyms: '', example: '', note: '', ...entry });
          imported++;
        }
      } else {
        const existingRequest = store.getAll();
        existingRequest.onsuccess = () => {
          const knownIds = new Set(existingRequest.result.map((entry) => entry.id));
          imported = 0;
          for (const entry of parsed.words) {
            if (knownIds.has(entry.id)) continue;
            knownIds.add(entry.id);
            store.put({ synonyms: '', antonyms: '', example: '', note: '', ...entry });
            imported++;
          }
        };
      }
      await done;
      await refresh();
      $('#backup-error').textContent = '';
      $('#import-dialog').close();
      pendingImport = null;
      showToast(strategy === 'add' ? `${imported}件を追加しました（同じIDは除外）` : `${imported}件を読み込みました`);
    } catch (error) {
      $('#backup-error').textContent = `${error.message || '復元できませんでした。'} データは変更されていません。`;
    }
  }

  function applyTheme(theme) {
    document.body.classList.toggle('dark', theme === 'dark');
    $('#theme-select').value = theme;
    $('#theme-toggle').textContent = theme === 'dark' ? '☀' : '☾';
    try { localStorage.setItem('goroku-theme', theme); } catch {}
  }

  function bindEvents() {
    document.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      const page = event.target.closest('[data-page]')?.dataset.page;
      const openId = event.target.closest('[data-open]')?.dataset.open;
      if (action === 'new') openForm();
      if (page) navigate(page);
      if (openId) { const entry = words.find((item) => item.id === openId); if (entry) openDetail(entry); }
    });
    $$('.close-dialog').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
    $('#word-form').addEventListener('submit', handleSave);
    $('#detail-toggle').addEventListener('click', () => {
      $('#optional-fields').hidden = !$('#optional-fields').hidden;
      $('#detail-toggle').textContent = $('#optional-fields').hidden ? '＋ 詳細項目を追加' : '− 詳細項目を閉じる';
    });
    $('#edit-word').addEventListener('click', () => { $('#detail-dialog').close(); openForm(activeWord); });
    $('#delete-word').addEventListener('click', async () => {
      if (!activeWord || !window.confirm(`「${activeWord.word}」を削除します。この操作は取り消せません。`)) return;
      try { await deleteWord(activeWord.id); $('#detail-dialog').close(); await refresh(); showToast('言葉を削除しました'); }
      catch (error) { window.alert(`削除できませんでした。${error.message || ''}`); }
    });
    $('#search-input').addEventListener('input', renderShelf);
    $('#clear-search').addEventListener('click', () => { $('#search-input').value = ''; renderShelf(); $('#search-input').focus(); });
    $('#sort-select').addEventListener('change', renderShelf);
    $$('.segmented button').forEach((button) => button.addEventListener('click', () => { $$('.segmented button').forEach((item) => item.classList.toggle('selected', item === button)); renderShelf(); }));
    $$('[data-review-mode]').forEach((button) => button.addEventListener('click', () => {
      reviewMode = button.dataset.reviewMode;
      lastReviewId = null;
      $$('[data-review-mode]').forEach((item) => item.classList.toggle('selected', item === button));
      renderReview();
    }));
    $('#export-json').addEventListener('click', exportJSON);
    $('#export-csv').addEventListener('click', exportCSV);
    $('#export-pdf').addEventListener('click', exportPDF);
    $('#import-file').addEventListener('change', (event) => importJSON(event.target.files?.[0]));
    $('#import-add').addEventListener('click', () => applyImport('add'));
    $('#import-replace').addEventListener('click', () => applyImport('replace'));
    $('#theme-select').addEventListener('change', (event) => applyTheme(event.target.value));
    $('#theme-toggle').addEventListener('click', () => applyTheme(document.body.classList.contains('dark') ? 'light' : 'dark'));
  }

  async function start() {
    let savedTheme = 'light';
    try { savedTheme = localStorage.getItem('goroku-theme') || 'light'; } catch {}
    applyTheme(savedTheme);
    bindEvents();
    try {
      db = await openDatabase();
      await refresh();
    } catch (error) {
      $('#main-content').insertAdjacentHTML('afterbegin', `<div class="storage-error" role="alert">このブラウザで保存領域を開けませんでした。${escapeHTML(error.message || '')} Safariの設定をご確認ください。</div>`);
    }
    const initialPage = location.hash.slice(1);
    if (['home', 'shelf', 'review', 'stats'].includes(initialPage)) navigate(initialPage);
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./service-worker.js').catch(() => {});
  }

  document.addEventListener('DOMContentLoaded', start);
})();
