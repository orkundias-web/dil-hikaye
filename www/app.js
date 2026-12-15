(() => {
  'use strict';

  // =========================================================================
  // 1. SABİTLER VE YEREL TARİH YARDIMCISI
  // =========================================================================
  const STORAGE_KEY = 'lang_story_v1';
  const SCHEMA_VERSION = 1;
  const SRS_INTERVALS = [1, 3, 7, 14, 30];
  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const TENSES = [
    { key: 'past', label: 'Geçmiş' },
    { key: 'present', label: 'Şimdiki' },
    { key: 'future', label: 'Gelecek' }
  ];

  function getLocalDateStr(offsetDays = 0) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + Number(offsetDays || 0));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isValidDateStr(v) {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  }

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // =========================================================================
  // 2. SRS & STATE YÖNETİMİ (TRY/CATCH KORUMALI)
  // =========================================================================
  function createEmptyLog(today = getLocalDateStr(0)) {
    return { date: today, newIds: [], reviewIds: [] };
  }

  function createDefaultState() {
    const today = getLocalDateStr(0);
    return {
      schemaVersion: SCHEMA_VERSION,
      lang: 'en',
      dailyGoal: 2,
      activeChapter: 1,
      speedSlow: false,
      progress: { en: {}, de: {} },
      dailyLog: { en: createEmptyLog(today), de: createEmptyLog(today) }
    };
  }

  function sanitizeProgress(raw) {
    const clean = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
    for (const [id, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== 'object') continue;
      const step = Number.isFinite(Number(entry.step))
        ? Math.max(0, Math.min(SRS_INTERVALS.length - 1, Math.floor(Number(entry.step))))
        : 0;
      const doneCount = Number.isFinite(Number(entry.doneCount))
        ? Math.max(0, Math.floor(Number(entry.doneCount)))
        : 0;
      const nextDue = isValidDateStr(entry.nextDue) ? entry.nextDue : getLocalDateStr(SRS_INTERVALS[step]);
      clean[id] = { step, nextDue, doneCount };
    }
    return clean;
  }

  function sanitizeLog(raw, today) {
    if (!raw || typeof raw !== 'object' || raw.date !== today) return createEmptyLog(today);
    return {
      date: today,
      newIds: Array.isArray(raw.newIds) ? [...new Set(raw.newIds)] : [],
      reviewIds: Array.isArray(raw.reviewIds) ? [...new Set(raw.reviewIds)] : []
    };
  }

  function normalizeState(raw) {
    const fb = createDefaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fb;
    const today = getLocalDateStr(0);
    const lang = raw.lang === 'de' ? 'de' : 'en';
    const dailyGoal = [1, 2, 3].includes(Number(raw.dailyGoal)) ? Number(raw.dailyGoal) : 2;
    const ch = Number(raw.activeChapter);
    const activeChapter = Number.isInteger(ch) && ch >= 1 && ch <= 6 ? ch : 1;
    return {
      schemaVersion: SCHEMA_VERSION,
      lang,
      dailyGoal,
      activeChapter,
      speedSlow: Boolean(raw.speedSlow),
      progress: {
        en: sanitizeProgress(raw.progress && raw.progress.en),
        de: sanitizeProgress(raw.progress && raw.progress.de)
      },
      dailyLog: {
        en: sanitizeLog(raw.dailyLog && raw.dailyLog.en, today),
        de: sanitizeLog(raw.dailyLog && raw.dailyLog.de, today)
      }
    };
  }

  function loadState() {
    try {
      const txt = window.localStorage.getItem(STORAGE_KEY);
      if (!txt) return createDefaultState();
      return normalizeState(JSON.parse(txt));
    } catch (_) {
      return createDefaultState();
    }
  }

  function saveState(st) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeState(st)));
    } catch (_) {
      // Bellek içi state ile devam et
    }
  }

  function ensureLog(st) {
    const today = getLocalDateStr(0);
    if (!st.dailyLog[st.lang] || st.dailyLog[st.lang].date !== today) {
      st.dailyLog[st.lang] = createEmptyLog(today);
    }
    return st.dailyLog[st.lang];
  }

  function getUnstudiedOrdered(st, allCards, excludeIds = new Set()) {
    const prog = st.progress[st.lang] || {};
    const rank = (ch) => (ch === st.activeChapter ? 0 : ch > st.activeChapter ? ch - st.activeChapter : 6 + ch);
    return allCards
      .filter((c) => !prog[c.id] && !excludeIds.has(c.id))
      .sort((a, b) => rank(a.chapter) - rank(b.chapter) || a.id.localeCompare(b.id));
  }

  function buildTodayQueue(st, allCards) {
    const today = getLocalDateStr(0);
    const log = ensureLog(st);
    const prog = st.progress[st.lang] || {};

    const reviews = allCards
      .filter((c) => prog[c.id] && prog[c.id].nextDue <= today)
      .sort((a, b) => prog[a.id].nextDue.localeCompare(prog[b.id].nextDue))
      .map((card) => ({ card, type: 'review', requeued: false }));

    const remainingNew = Math.max(0, st.dailyGoal - log.newIds.length);
    const existing = new Set(reviews.map((x) => x.card.id));
    const newItems = remainingNew > 0
      ? getUnstudiedOrdered(st, allCards, existing).slice(0, remainingNew).map((card) => ({ card, type: 'new', requeued: false }))
      : [];

    return [...reviews, ...newItems];
  }

  function getDefaultTenseForCard(card, progEntry) {
    const orig = card.originalTense || 'past';
    if (!progEntry || progEntry.step <= 1) return orig;
    const others = ['past', 'present', 'future'].filter((t) => t !== orig);
    return others[(progEntry.step - 2) % others.length];
  }

  // =========================================================================
  // 3. GÜVENLİ SES MOTORU (AudioController)
  // =========================================================================
  const AudioController = {
    voices: [],
    currentUtterance: null,
    playbackToken: 0,
    isPlaying: false,
    activeMode: null,
    activeKey: null,
    onToast: null,

    init(toastFn) {
      this.onToast = toastFn;
      if (this.isSupported()) {
        this._loadVoices();
        if (typeof window.speechSynthesis.addEventListener === 'function') {
          window.speechSynthesis.addEventListener('voiceschanged', () => this._loadVoices());
        } else {
          window.speechSynthesis.onvoiceschanged = () => this._loadVoices();
        }
      }
      window.addEventListener('pagehide', () => this.stop());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.stop();
      });
    },

    isSupported() {
      return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
    },

    stripHtml(html) {
      const div = document.createElement('div');
      div.innerHTML = String(html || '');
      return (div.textContent || '').replace(/\s+/g, ' ').trim();
    },

    _loadVoices() {
      try {
        const list = window.speechSynthesis.getVoices();
        if (Array.isArray(list) && list.length) this.voices = list;
      } catch (_) {}
    },

    getVoice(lang) {
      if (!this.isSupported()) return null;
      if (!this.voices.length) this._loadVoices();
      const norm = (s) => String(s || '').replace(/_/g, '-').toLowerCase();
      const prefs = lang === 'de' ? ['de-de', 'de'] : ['en-us', 'en-gb', 'en'];
      for (const p of prefs) {
        const exact = this.voices.find((v) => norm(v.lang) === p);
        if (exact) return exact;
      }
      return this.voices.find((v) => norm(v.lang).startsWith(lang + '-')) || null;
    },

    stop() {
      this.playbackToken += 1;
      this.isPlaying = false;
      this.activeMode = null;
      this.activeKey = null;
      this.currentUtterance = null;
      if (this.isSupported()) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
      }
    },

    speakSingle(html, lang, slow, onState) {
      const plain = this.stripHtml(html);
      const key = `${lang}|${slow}|${plain}`;
      if (this.isPlaying && this.activeMode === 'single' && this.activeKey === key) {
        this.stop();
        if (onState) onState('idle');
        return;
      }
      this.stop();
      if (!this.isSupported()) {
        if (this.onToast) this.onToast('Bu tarayıcıda sesli okuma desteklenmiyor.');
        if (onState) onState('idle');
        return;
      }
      const voice = this.getVoice(lang);
      const token = ++this.playbackToken;
      const utt = new window.SpeechSynthesisUtterance(plain);
      if (voice) {
        utt.voice = voice;
        utt.lang = voice.lang;
      } else {
        utt.lang = lang === 'de' ? 'de-DE' : 'en-US';
      }
      utt.rate = slow ? 0.75 : 1.0;

      this.currentUtterance = utt;
      this.isPlaying = true;
      this.activeMode = 'single';
      this.activeKey = key;
      if (onState) onState('playing');

      utt.onend = () => {
        if (token !== this.playbackToken) return;
        this.isPlaying = false;
        this.activeMode = null;
        this.activeKey = null;
        this.currentUtterance = null;
        if (onState) onState('idle');
      };
      utt.onerror = (ev) => {
        if (token !== this.playbackToken) return;
        this.isPlaying = false;
        this.activeMode = null;
        this.activeKey = null;
        this.currentUtterance = null;
        if (ev && ev.error !== 'canceled' && ev.error !== 'interrupted' && this.onToast) {
          this.onToast('Sesli okuma başlatılamadı.');
        }
        if (onState) onState('idle');
      };

      try {
        window.speechSynthesis.speak(utt);
      } catch (_) {
        this.stop();
        if (this.onToast) this.onToast('Sesli okuma başlatılamadı.');
        if (onState) onState('idle');
      }
    },

    speakSequence(items, lang, slow, onItem, onFinish) {
      this.stop();
      if (!this.isSupported()) {
        if (this.onToast) this.onToast('Bu tarayıcıda sesli okuma desteklenmiyor.');
        if (onFinish) onFinish(false);
        return;
      }
      const voice = this.getVoice(lang);
      const token = ++this.playbackToken;
      this.isPlaying = true;
      this.activeMode = 'sequence';

      const next = (idx) => {
        if (token !== this.playbackToken) return;
        if (idx >= items.length) {
          this.isPlaying = false;
          this.activeMode = null;
          this.currentUtterance = null;
          if (onFinish) onFinish(true);
          return;
        }
        const item = items[idx];
        const plain = this.stripHtml(item.html);
        if (onItem) onItem(item.id);
        const utt = new window.SpeechSynthesisUtterance(plain);
        if (voice) {
          utt.voice = voice;
          utt.lang = voice.lang;
        } else {
          utt.lang = lang === 'de' ? 'de-DE' : 'en-US';
        }
        utt.rate = slow ? 0.75 : 1.0;
        this.currentUtterance = utt;

        utt.onend = () => {
          if (token !== this.playbackToken) return;
          next(idx + 1);
        };
        utt.onerror = () => {
          if (token !== this.playbackToken) return;
          this.isPlaying = false;
          this.activeMode = null;
          this.currentUtterance = null;
          if (onFinish) onFinish(false);
        };
        try {
          window.speechSynthesis.speak(utt);
        } catch (_) {
          this.stop();
          if (onFinish) onFinish(false);
        }
      };
      next(0);
    }
  };

  // =========================================================================
  // 4. UYGULAMA DURUMU VE DOM
  // =========================================================================
  const ALL_CARDS = Array.isArray(window.STORY_DATA) ? window.STORY_DATA : [];
  let state = loadState();
  let sessionQueue = buildTodayQueue(state, ALL_CARDS);

  const ui = {
    tab: 'study',
    revealed: false,
    activeTense: 'past',
    settingsOpen: false,
    resetArmed: false,
    resetTimer: null,
    openBookIds: new Set(),
    playingCard: false,
    playingChapter: null,
    speakingBookId: null
  };

  const dom = {
    btnSettings: document.getElementById('btn-settings'),
    langBadgeText: document.getElementById('lang-badge-text'),
    tabStudy: document.getElementById('tab-study'),
    tabBook: document.getElementById('tab-book'),
    progressText: document.getElementById('progress-text'),
    progressFill: document.getElementById('progress-fill'),
    viewStudy: document.getElementById('view-study'),
    studyCard: document.getElementById('study-card'),
    doneCard: document.getElementById('done-card'),
    bottomBar: document.getElementById('bottom-bar'),
    viewBook: document.getElementById('view-book'),
    settingsModal: document.getElementById('settings-modal'),
    toast: document.getElementById('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    if (!dom.toast) return;
    clearTimeout(toastTimer);
    dom.toast.textContent = msg;
    dom.toast.classList.add('is-visible');
    toastTimer = setTimeout(() => dom.toast.classList.remove('is-visible'), 2300);
  }

  function stopAudio() {
    AudioController.stop();
    ui.playingCard = false;
    ui.playingChapter = null;
    ui.speakingBookId = null;
  }

  function syncActiveCardTense() {
    const item = sessionQueue[0];
    if (!item) return;
    const prog = state.progress[state.lang][item.card.id];
    ui.activeTense = getDefaultTenseForCard(item.card, prog);
    ui.revealed = false;
  }

  // =========================================================================
  // 5. RENDER FONKSİYONLARI
  // =========================================================================
  function renderTopBar() {
    document.body.dataset.lang = state.lang;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', state.lang === 'de' ? '#C2410C' : '#0F766E');

    const level = LEVELS[state.activeChapter - 1] || 'A1';
    dom.langBadgeText.textContent = `${state.lang.toUpperCase()} • ${level}`;
    dom.btnSettings.setAttribute('aria-expanded', String(ui.settingsOpen));

    const isStudy = ui.tab === 'study';
    dom.tabStudy.classList.toggle('is-active', isStudy);
    dom.tabStudy.setAttribute('aria-selected', String(isStudy));
    dom.tabBook.classList.toggle('is-active', !isStudy);
    dom.tabBook.setAttribute('aria-selected', String(!isStudy));

    const log = ensureLog(state);
    const completedToday = log.newIds.length + log.reviewIds.length;
    const totalToday = Math.max(completedToday + sessionQueue.length, state.dailyGoal);
    const pct = totalToday > 0 ? Math.min(100, Math.round((completedToday / totalToday) * 100)) : 100;
    dom.progressText.textContent = `Bugün: ${completedToday} / ${totalToday}`;
    dom.progressFill.style.width = `${pct}%`;
  }

  function renderStudy() {
    const item = sessionQueue[0];
    if (!item) {
      dom.studyCard.hidden = true;
      dom.doneCard.hidden = false;
      dom.bottomBar.hidden = true;

      const hasMoreChapters = state.activeChapter < 6;
      const hasUnstudied = getUnstudiedOrdered(state, ALL_CARDS).length > 0;
      const log = ensureLog(state);
      const count = log.newIds.length + log.reviewIds.length;

      dom.doneCard.innerHTML = `
        <div class="done-badge" aria-hidden="true">✓</div>
        <h2 class="done-title">Bugünkü Hedefin Tamamlandı!</h2>
        <p class="done-text">Harika bir ritim yakaladın. Bugün <strong>${count}</strong> cümleyi başarıyla tamamladın.</p>
        <div class="done-actions">
          ${hasUnstudied
            ? `<button type="button" class="btn btn-primary" data-action="extra-card">+1 Cümle Daha Çalış</button>`
            : hasMoreChapters
              ? `<button type="button" class="btn btn-primary" data-action="next-chapter">Sonraki Bölüme Geç</button>`
              : `<button type="button" class="btn btn-primary" data-action="go-book">Hikâyeyi Kitapta Oku</button>`
          }
          ${hasUnstudied && hasMoreChapters
            ? `<button type="button" class="btn btn-secondary" data-action="next-chapter">Sonraki Bölüme Geç (${LEVELS[state.activeChapter]})</button>`
            : ''
          }
          <button type="button" class="btn-link" data-action="go-book">Kitapta Oku →</button>
        </div>
      `;
      return;
    }

    dom.studyCard.hidden = false;
    dom.doneCard.hidden = true;
    dom.bottomBar.hidden = false;

    const card = item.card;
    const tenseObj = card.tenses[ui.activeTense] || card.tenses.past;
    const targetHtml = tenseObj[state.lang] || '';
    const trText = tenseObj.tr || '';
    const statusLabel = item.requeued ? 'Tekrar Dene' : item.type === 'review' ? 'SRS Tekrarı' : 'Yeni Cümle';

    const pillsHtml = TENSES.map((t) => {
      const active = ui.activeTense === t.key;
      const star = card.originalTense === t.key ? ' ★' : '';
      return `<button type="button" class="tense-pill ${active ? 'is-active' : ''}" data-action="tense" data-tense="${t.key}" aria-pressed="${active}">${t.label}${star}</button>`;
    }).join('');

    dom.studyCard.innerHTML = `
      <div class="card-meta">
        <span>Bölüm ${card.chapter} · ${escapeHTML(card.level)} · ${escapeHTML(card.scene)}</span>
        <span class="card-meta-sub">${statusLabel}</span>
      </div>
      <p class="tr-text">${escapeHTML(trText)}</p>
      <hr class="card-divider">
      <div class="target-area">
        ${ui.revealed
          ? `
            <p class="target-sentence">${targetHtml}</p>
            <div class="tense-pills" role="group" aria-label="Zaman seçimi">${pillsHtml}</div>
            <div class="audio-controls">
              <button type="button" class="btn-audio ${ui.playingCard ? 'is-playing' : ''}" data-action="listen-card" aria-pressed="${ui.playingCard}">
                ${ui.playingCard ? '⏹ Durdur' : '🔊 Dinle'}
              </button>
              <button type="button" class="btn-audio ${state.speedSlow ? 'is-active' : ''}" data-action="toggle-speed" aria-pressed="${state.speedSlow}">
                0.75x
              </button>
            </div>
          `
          : `
            <button type="button" class="hidden-placeholder" data-action="reveal">
              <span>👁 Çeviriyi görmek için dokun</span>
              <span class="hidden-placeholder-hint">Önce cümleyi zihninde kurmayı dene</span>
            </button>
          `
        }
      </div>
    `;

    dom.bottomBar.innerHTML = ui.revealed
      ? `
        <button type="button" class="btn btn-secondary" data-action="hard">Zorlandım</button>
        <button type="button" class="btn btn-primary" data-action="easy">Tamamladım</button>
      `
      : `<button type="button" class="btn btn-primary" data-action="reveal">Çeviriyi Göster</button>`;
  }

  function renderBook() {
    const prog = state.progress[state.lang] || {};
    const chapters = [1, 2, 3, 4, 5, 6];
    const html = chapters.map((chNum) => {
      const cards = ALL_CARDS.filter((c) => c.chapter === chNum);
      if (!cards.length) return '';
      const first = cards[0];
      const isPlaying = ui.playingChapter === chNum;

      const sentencesHtml = cards.map((card) => {
        const orig = card.originalTense || 'past';
        const tObj = card.tenses[orig] || card.tenses.past;
        const studied = Boolean(prog[card.id] && prog[card.id].doneCount > 0);
        const isOpen = ui.openBookIds.has(card.id);
        const isSpeaking = ui.speakingBookId === card.id;
        return `
          <button type="button" class="book-sentence ${studied ? '' : 'is-unstudied'} ${isOpen ? 'is-open' : ''} ${isSpeaking ? 'is-speaking' : ''}" data-action="toggle-book" data-id="${card.id}" aria-expanded="${isOpen}">
            <span>${tObj[state.lang]}</span>
            ${isOpen ? `<span class="book-tr">${escapeHTML(tObj.tr)}</span>` : ''}
          </button>
        `;
      }).join('');

      return `
        <article class="chapter-block">
          <header class="chapter-header">
            <div>
              <span class="chapter-kicker">Bölüm ${chNum} · ${escapeHTML(first.level)}</span>
              <h2 class="chapter-title">${escapeHTML(first.chapterTitle)}</h2>
            </div>
            <button type="button" class="btn-listen-chapter ${isPlaying ? 'is-playing' : ''}" data-action="listen-chapter" data-chapter="${chNum}" aria-pressed="${isPlaying}">
              ${isPlaying ? '⏹ Durdur' : '🔊 Bölümü Dinle'}
            </button>
          </header>
          <div class="chapter-sentences">${sentencesHtml}</div>
        </article>
      `;
    }).join('');

    dom.viewBook.innerHTML = html;
  }

  function renderSettings() {
    dom.settingsModal.hidden = !ui.settingsOpen;
    dom.settingsModal.setAttribute('aria-hidden', String(!ui.settingsOpen));
    if (!ui.settingsOpen) {
      dom.settingsModal.innerHTML = '';
      return;
    }

    const chapterBtns = LEVELS.map((lvl, i) => {
      const ch = i + 1;
      const active = state.activeChapter === ch;
      return `<button type="button" class="chapter-option ${active ? 'is-active' : ''}" data-action="set-chapter" data-chapter="${ch}"><span>Bölüm ${ch}</span><span>${lvl}</span></button>`;
    }).join('');

    dom.settingsModal.innerHTML = `
      <div class="drawer-backdrop" data-action="close-settings"></div>
      <div class="settings-popover" role="dialog" aria-modal="true" aria-label="Ayarlar">
        <div class="settings-header">
          <h2 class="settings-title">Çalışma Ayarları</h2>
          <button type="button" class="settings-close" data-action="close-settings" aria-label="Kapat">✕</button>
        </div>

        <div class="settings-group">
          <span class="settings-label">Hedef Dil</span>
          <div class="segmented-group">
            <button type="button" class="seg-btn ${state.lang === 'en' ? 'is-active' : ''}" data-action="set-lang" data-lang="en">İngilizce (EN)</button>
            <button type="button" class="seg-btn ${state.lang === 'de' ? 'is-active' : ''}" data-action="set-lang" data-lang="de">Almanca (DE)</button>
          </div>
        </div>

        <div class="settings-group">
          <span class="settings-label">Günlük Yeni Cümle Hedefi</span>
          <div class="segmented-group">
            ${[1, 2, 3].map((g) => `<button type="button" class="seg-btn ${state.dailyGoal === g ? 'is-active' : ''}" data-action="set-goal" data-goal="${g}">${g} Cümle</button>`).join('')}
          </div>
        </div>

        <div class="settings-group">
          <span class="settings-label">Aktif Bölüm</span>
          <div class="chapter-grid">${chapterBtns}</div>
        </div>

        <div class="settings-footer">
          <button type="button" class="btn-reset ${ui.resetArmed ? 'is-armed' : ''}" data-action="reset-progress">
            ${ui.resetArmed ? 'Emin misin? Sıfırlamak için tekrar dokun' : 'Tüm İlerlemeyi Sıfırla'}
          </button>
        </div>
      </div>
    `;
  }

  function renderAll() {
    renderTopBar();
    dom.viewStudy.hidden = ui.tab !== 'study';
    dom.viewBook.hidden = ui.tab !== 'book';
    if (ui.tab === 'study') renderStudy();
    else renderBook();
    renderSettings();
  }

  // =========================================================================
  // 6. OLAY YÖNETİMİ (EVENT DELEGATION)
  // =========================================================================
  function bindEvents() {
    dom.btnSettings.addEventListener('click', () => {
      ui.settingsOpen = !ui.settingsOpen;
      ui.resetArmed = false;
      renderAll();
    });

    dom.tabStudy.addEventListener('click', () => {
      if (ui.tab === 'study') return;
      stopAudio();
      ui.tab = 'study';
      renderAll();
    });

    dom.tabBook.addEventListener('click', () => {
      if (ui.tab === 'book') return;
      stopAudio();
      ui.tab = 'book';
      renderAll();
    });

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;

      if (action === 'reveal') {
        ui.revealed = true;
        renderStudy();
      } else if (action === 'tense') {
        stopAudio();
        ui.activeTense = btn.dataset.tense;
        renderStudy();
      } else if (action === 'toggle-speed') {
        state.speedSlow = !state.speedSlow;
        saveState(state);
        stopAudio();
        renderStudy();
        showToast(state.speedSlow ? 'Yavaş okuma: 0.75x' : 'Normal okuma: 1.0x');
      } else if (action === 'listen-card') {
        const item = sessionQueue[0];
        if (!item) return;
        const html = (item.card.tenses[ui.activeTense] || item.card.tenses.past)[state.lang];
        AudioController.speakSingle(html, state.lang, state.speedSlow, (st) => {
          ui.playingCard = st === 'playing';
          renderStudy();
        });
      } else if (action === 'hard') {
        stopAudio();
        const item = sessionQueue.shift();
        if (!item) return;
        const prev = state.progress[state.lang][item.card.id];
        state.progress[state.lang][item.card.id] = {
          step: 0,
          nextDue: getLocalDateStr(1),
          doneCount: prev ? prev.doneCount : 0
        };
        sessionQueue.push({ ...item, requeued: true });
        saveState(state);
        syncActiveCardTense();
        showToast('Bu oturumun sonuna tekrar eklendi.');
        renderAll();
      } else if (action === 'easy') {
        stopAudio();
        const item = sessionQueue.shift();
        if (!item) return;
        const log = ensureLog(state);
        const prev = state.progress[state.lang][item.card.id];
        const newStep = item.requeued ? 0 : !prev ? 0 : Math.min(prev.step + 1, SRS_INTERVALS.length - 1);
        state.progress[state.lang][item.card.id] = {
          step: newStep,
          nextDue: getLocalDateStr(SRS_INTERVALS[newStep]),
          doneCount: (prev ? prev.doneCount : 0) + 1
        };
        if (item.type === 'review') {
          if (!log.reviewIds.includes(item.card.id)) log.reviewIds.push(item.card.id);
        } else {
          if (!log.newIds.includes(item.card.id)) log.newIds.push(item.card.id);
        }
        saveState(state);
        syncActiveCardTense();
        renderAll();
      } else if (action === 'extra-card') {
        const nextCards = getUnstudiedOrdered(state, ALL_CARDS);
        if (nextCards.length) {
          sessionQueue.push({ card: nextCards[0], type: 'extra', requeued: false });
          syncActiveCardTense();
          renderAll();
        }
      } else if (action === 'next-chapter') {
        if (state.activeChapter < 6) {
          state.activeChapter += 1;
          saveState(state);
          const nextCards = getUnstudiedOrdered(state, ALL_CARDS);
          if (nextCards.length) {
            sessionQueue.push({ card: nextCards[0], type: 'extra', requeued: false });
          }
          syncActiveCardTense();
          showToast(`Bölüm ${state.activeChapter} (${LEVELS[state.activeChapter - 1]}) açıldı.`);
          renderAll();
        }
      } else if (action === 'go-book') {
        stopAudio();
        ui.tab = 'book';
        renderAll();
      } else if (action === 'toggle-book') {
        const id = btn.dataset.id;
        if (ui.openBookIds.has(id)) ui.openBookIds.delete(id);
        else ui.openBookIds.add(id);
        renderBook();
      } else if (action === 'listen-chapter') {
        const ch = Number(btn.dataset.chapter);
        if (ui.playingChapter === ch) {
          stopAudio();
          renderBook();
          return;
        }
        const cards = ALL_CARDS.filter((c) => c.chapter === ch);
        const items = cards.map((c) => ({
          id: c.id,
          html: (c.tenses[c.originalTense || 'past'] || c.tenses.past)[state.lang]
        }));
        ui.playingChapter = ch;
        renderBook();
        AudioController.speakSequence(
          items,
          state.lang,
          state.speedSlow,
          (cardId) => {
            ui.speakingBookId = cardId;
            renderBook();
          },
          () => {
            ui.playingChapter = null;
            ui.speakingBookId = null;
            renderBook();
          }
        );
      } else if (action === 'close-settings') {
        ui.settingsOpen = false;
        ui.resetArmed = false;
        renderSettings();
        renderTopBar();
      } else if (action === 'set-lang') {
        const nextLang = btn.dataset.lang;
        if (nextLang === state.lang) return;
        stopAudio();
        state.lang = nextLang;
        ensureLog(state);
        saveState(state);
        sessionQueue = buildTodayQueue(state, ALL_CARDS);
        syncActiveCardTense();
        showToast(nextLang === 'de' ? 'Almanca (DE) seçildi' : 'İngilizce (EN) seçildi');
        renderAll();
      } else if (action === 'set-goal') {
        state.dailyGoal = Number(btn.dataset.goal);
        saveState(state);
        sessionQueue = buildTodayQueue(state, ALL_CARDS);
        syncActiveCardTense();
        showToast(`Günlük hedef: ${state.dailyGoal} cümle`);
        renderAll();
      } else if (action === 'set-chapter') {
        stopAudio();
        state.activeChapter = Number(btn.dataset.chapter);
        saveState(state);
        sessionQueue = buildTodayQueue(state, ALL_CARDS);
        syncActiveCardTense();
        showToast(`Bölüm ${state.activeChapter} (${LEVELS[state.activeChapter - 1]}) seçildi`);
        renderAll();
      } else if (action === 'reset-progress') {
        if (!ui.resetArmed) {
          ui.resetArmed = true;
          renderSettings();
          clearTimeout(ui.resetTimer);
          ui.resetTimer = setTimeout(() => {
            ui.resetArmed = false;
            renderSettings();
          }, 4000);
          return;
        }
        clearTimeout(ui.resetTimer);
        ui.resetArmed = false;
        stopAudio();
        state = createDefaultState();
        saveState(state);
        sessionQueue = buildTodayQueue(state, ALL_CARDS);
        syncActiveCardTense();
        ui.settingsOpen = false;
        showToast('Tüm ilerleme sıfırlandı.');
        renderAll();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.settingsOpen) {
        ui.settingsOpen = false;
        ui.resetArmed = false;
        renderSettings();
        renderTopBar();
      }
    });
  }

  // Service Worker (yalnızca http/https üzerinde)
  if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Başlat
  AudioController.init(showToast);
  syncActiveCardTense();
  bindEvents();
  renderAll();
})();
