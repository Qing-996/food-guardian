/**
 * 食安小卫士 - 应用交互逻辑
 * 纯前端：配料解析 + 知识库解读 + 过敏原筛查 + 营销话术点评 + 科普问答 + OCR(可选)
 */

/* ---------------- 首页轮播控制器 ---------------- */
const Carousel = {
  index: 0,
  slides: [],
  dots: [],
  timer: null,
  progressTimer: null,
  DURATION: 5000,
  paused: false,
  startAt: 0,

  init() {
    this.slides = Array.from(document.querySelectorAll('.carousel-slide'));
    const dotsEl = document.getElementById('carouselDots');
    if (!this.slides.length || !dotsEl) return;
    this.slides.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'carousel-dot' + (i === 0 ? ' active' : '');
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-label', '第 ' + (i + 1) + ' 张');
      b.onclick = () => this.go(i);
      dotsEl.appendChild(b);
      this.dots.push(b);
    });
    document.addEventListener('keydown', (e) => {
      if (App.state.currentView !== 'home') return;
      if (e.key === 'ArrowLeft') this.prev();
      if (e.key === 'ArrowRight') this.next();
    });
    this.go(0, true);
    this.resume();
  },

  go(i, silent) {
    if (!this.slides.length) return;
    this.index = (i + this.slides.length) % this.slides.length;
    this.slides.forEach((s, n) => s.classList.toggle('active', n === this.index));
    this.dots.forEach((d, n) => {
      d.classList.toggle('active', n === this.index);
      d.setAttribute('aria-selected', n === this.index ? 'true' : 'false');
    });
    if (!silent) this.restartTimer();
  },
  next() { this.go(this.index + 1); },
  prev() { this.go(this.index - 1); },
  pause() {
    this.paused = true;
    clearInterval(this.timer);
    clearInterval(this.progressTimer);
    const bar = document.getElementById('carouselProgress');
    if (bar) bar.style.width = '0%';
  },
  resume() {
    if (this.paused) { this.paused = false; this.restartTimer(); }
  },
  restartTimer() {
    clearInterval(this.timer);
    clearInterval(this.progressTimer);
    const bar = document.getElementById('carouselProgress');
    if (bar) bar.style.width = '0%';
    if (this.paused) return;
    this.startAt = Date.now();
    this.progressTimer = setInterval(() => {
      const p = Math.min((Date.now() - this.startAt) / this.DURATION * 100, 100);
      if (bar) bar.style.width = p + '%';
    }, 80);
    this.timer = setInterval(() => this.next(), this.DURATION);
  }
};

const App = {
  state: {
    currentView: 'home',
    ingredients: [],      // 当前解析结果 [{original, name, role, safety, reason, crowd, tip, known}]
    currentClaims: [],    // 当前话术点评
    reportText: '',       // 用于复制/问答的纯文本报告
    imageDataUrl: '',
    history: [],
    ocrLoaded: false,
    ocrBusy: false
  },

  DEMO_TEXT: '水、白砂糖、全脂乳粉、麦芽糊精、食用盐、羧甲基纤维素钠、柠檬黄、阿斯巴甜、山梨酸钾、食用香精、花生酱、维生素C',
  DEMO_CLAIMS: '零添加、不含防腐剂、儿童专用',

  /* ---------------- 初始化 ---------------- */
  init() {
    this.loadHistory();
    Carousel.init();
    const fi = document.getElementById('fileInput');
    if (fi) fi.addEventListener('change', (e) => this.onFileChange(e));
    const ta = document.getElementById('ingredientInput');
    if (ta) ta.addEventListener('input', () => this.updateCharCount());
    this.updateCharCount();
  },

  /* ---------------- 视图切换 ---------------- */
  // 带简洁转场的功能卡跳转：旧视图淡出缩放 → 切换 → 新视图入场动画
  goFeature(view) {
    const cur = document.querySelector('.view.active');
    if (!cur || !document.getElementById('view-' + view)) { this.go(view); return; }
    cur.classList.add('view-leaving');
    window.setTimeout(() => {
      cur.classList.remove('view-leaving');
      this.go(view);
    }, 170);
  },

  go(view) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById('view-' + view);
    if (target) target.classList.add('active');
    this.state.currentView = view;

    // 导航高亮
    const navMap = {
      home: 'home', scan: 'scan', qa: 'qa', report: 'scan',
      'f-scan': 'scan', 'f-explain': 'home', 'f-allergen': 'home', 'f-qa': 'qa'
    };
    document.querySelectorAll('.topnav button').forEach(b => {
      b.classList.toggle('active', b.dataset.nav === (navMap[view] || view));
    });

    // 步骤指示器
    const stepMap = { scan: 1, report: 3, qa: 4 };
    this.setStepper(stepMap[view] || 0);
    // 专题页用瞬时回顶，避免淡入过程中滚动造成视觉跳动
    const isFeature = view.indexOf('f-') === 0;
    window.scrollTo({ top: 0, behavior: isFeature ? 'auto' : 'smooth' });
  },

  setStepper(step) {
    const el = document.getElementById('stepper');
    if (!el) return;
    el.style.display = step ? 'block' : 'none';
    el.querySelectorAll('.step').forEach(s => {
      const n = parseInt(s.dataset.step, 10);
      s.classList.toggle('active', n === step);
      s.classList.toggle('done', n < step);
    });
    el.querySelectorAll('.step-line').forEach((l, i) => {
      l.classList.toggle('done', i + 1 < step);
    });
    // 已完成步骤可点击
    el.querySelectorAll('.step').forEach(s => {
      const n = parseInt(s.dataset.step, 10);
      s.classList.toggle('clickable', n < step);
      s.setAttribute('role', n < step ? 'button' : '');
      s.setAttribute('tabindex', n < step ? '0' : '-1');
    });
  },

  /* 点击已完成步骤回退 */
  stepTo(step) {
    const map = { 1: 'scan', 2: 'scan', 3: 'report', 4: 'qa' };
    const target = map[step];
    if (target) this.go(target);
  },

  /* ---------------- 文件/图片处理 ---------------- */
  onFileChange(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { this.toast('请选择图片文件'); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      this.state.imageDataUrl = ev.target.result;
      const preview = document.getElementById('uploadPreview');
      const img = document.getElementById('previewImg');
      if (img) img.src = this.state.imageDataUrl;
      if (preview) preview.style.display = 'inline-block';
      const ocrBtn = document.getElementById('ocrBtn');
      if (ocrBtn) ocrBtn.style.display = 'inline-flex';
      this.setOcrStatus('图片已就绪，可点击「识别图中文字」');
    };
    reader.readAsDataURL(file);
  },

  clearImage() {
    this.state.imageDataUrl = '';
    document.getElementById('fileInput').value = '';
    const preview = document.getElementById('uploadPreview');
    if (preview) preview.style.display = 'none';
    const ocrBtn = document.getElementById('ocrBtn');
    if (ocrBtn) ocrBtn.style.display = 'none';
    this.setOcrStatus('');
  },

  setOcrStatus(msg) {
    const el = document.getElementById('ocrStatus');
    if (el) el.textContent = msg;
  },

  /* ---------------- OCR（Tesseract.js，可选增强） ---------------- */
  loadTesseract() {
    return new Promise((resolve, reject) => {
      if (window.Tesseract) return resolve(window.Tesseract);
      const urls = [
        'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
        'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
      ];
      let i = 0;
      const tryNext = () => {
        if (i >= urls.length) return reject(new Error('OCR 组件加载失败'));
        const s = document.createElement('script');
        s.src = urls[i++];
        s.onload = () => window.Tesseract ? resolve(window.Tesseract) : tryNext();
        s.onerror = tryNext;
        document.head.appendChild(s);
      };
      tryNext();
    });
  },

  async runOCR() {
    if (!this.state.imageDataUrl) { this.toast('请先上传图片'); return; }
    if (this.state.ocrBusy) return;
    this.state.ocrBusy = true;
    this.setOcrStatus('正在加载识别组件…');
    try {
      const Tesseract = await this.loadTesseract();
      this.setOcrStatus('正在识别文字（首次需加载语言包）…');
      const result = await Tesseract.recognize(this.state.imageDataUrl, 'chi_sim', {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            this.setOcrStatus('识别中 ' + Math.round(m.progress * 100) + '%');
          }
        }
      });
      let text = (result.data && result.data.text) || '';
      text = this.cleanOCRText(text);
      if (!text.trim()) {
        this.setOcrStatus('未能识别出文字，请手动输入配料表');
      } else {
        const ta = document.getElementById('ingredientInput');
        const existing = ta.value.trim();
        ta.value = existing ? existing + '\n' + text : text;
        this.updateCharCount();
        this.setOcrStatus('识别完成，请在右侧校对文字');
        this.toast('识别完成，请核对文字是否准确');
      }
    } catch (err) {
      this.setOcrStatus('OCR 不可用（可能未联网），请手动输入配料表');
      this.toast('OCR 组件加载失败，可手动输入配料表');
    } finally {
      this.state.ocrBusy = false;
    }
  },

  cleanOCRText(text) {
    // 保留换行与分隔，去掉明显噪声符号
    return text
      .replace(/[|｜]/g, '，')
      .replace(/[。;；]/g, '，')
      .replace(/[ \t]+/g, ' ')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .join('\n');
  },

  /* ---------------- 输入辅助 ---------------- */
  updateCharCount() {
    const ta = document.getElementById('ingredientInput');
    const el = document.getElementById('charCount');
    if (ta && el) el.textContent = ta.value.length + ' 字';
  },

  loadDemo() {
    const ta = document.getElementById('ingredientInput');
    if (ta) {
      ta.value = this.DEMO_TEXT;
      this.updateCharCount();
    }
    const claim = document.getElementById('claimInput');
    if (claim) claim.value = this.DEMO_CLAIMS;
    if (this.state.currentView !== 'scan') this.go('scan');
    this.toast('已填入示例配料表');
  },

  clearInput() {
    const ta = document.getElementById('ingredientInput');
    if (ta) { ta.value = ''; ta.focus(); }
    this.updateCharCount();
  },

  /* ---------------- 配料解析 ---------------- */
  parseIngredients(raw) {
    // 去掉引导词
    let text = raw.replace(/配料表[:：]?/g, '')
                  .replace(/配料[:：]?/g, '')
                  .replace(/ ingredients?[:：]?/gi, '');
    // 按常见分隔符切分：顿号、逗号、分号、换行、斜杠、制表
    const parts = text.split(/[、,，;；\/\n\r\t]+/);
    const seen = new Set();
    const list = [];
    parts.forEach(p => {
      let name = p.trim()
        .replace(/[（(][^）)]*[）)]$/g, '')  // 去尾部括号说明
        .replace(/^\d+[.、]\s*/, '')          // 去序号
        .replace(/[:：]$/, '')
        .trim();
      if (!name || name.length > 24) return;
      // 过滤无意义片段
      if (/^(及|和|与|等|或|g|kg|ml|%$)$/i.test(name)) return;
      if (seen.has(name)) return;
      seen.add(name);
      list.push(name);
    });
    return list;
  },

  /* ---------------- 匹配知识库 ---------------- */
  lookup(name) {
    const key = name.toLowerCase().replace(/\s+/g, '');
    // 1) 精确匹配
    if (ALIAS_INDEX[key]) return FOOD_KB[ALIAS_INDEX[key]];
    // 2) 别名包含匹配（取最长别名优先）
    let best = null, bestLen = 0;
    Object.keys(FOOD_KB).forEach(k => {
      const item = FOOD_KB[k];
      item.aliases.forEach(a => {
        const al = a.toLowerCase().replace(/\s+/g, '');
        if (al && al.length > bestLen && (key.indexOf(al) !== -1 || al.indexOf(key) !== -1) && al.length >= 2) {
          best = item; bestLen = al.length;
        }
      });
    });
    return best;
  },

  /* ---------------- 核心：解读分析 ---------------- */
  analyze() {
    const ta = document.getElementById('ingredientInput');
    const raw = ta ? ta.value.trim() : '';
    if (!raw) { this.toast('请先输入或识别配料表'); if (ta) ta.focus(); return; }

    this.showLoading('AI 正在用大白话解读配料表…');
    setTimeout(() => {
      try {
        const names = this.parseIngredients(raw);
        if (!names.length) { this.hideLoading(); this.toast('未识别到有效配料，请检查输入'); return; }

        this.state.ingredients = names.map(original => {
          const hit = this.lookup(original);
          if (hit) {
            return {
              original, name: hit.name, role: hit.role, safety: hit.safety,
              reason: hit.reason, crowd: hit.crowd, tip: hit.tip, known: true
            };
          }
          return {
            original, name: original, role: '常见配料（暂未收录详细资料）',
            safety: 'caution', reason: '该配料暂未收录于本地知识库，无法给出可靠分级，建议自行核实。',
            crowd: '一般人群', tip: '知识库未收录不代表不安全，只是本项目资料暂未覆盖，建议查阅权威渠道。', known: false
          };
        });

        const claimInput = document.getElementById('claimInput');
        const claimText = claimInput ? claimInput.value : '';
        this.state.currentClaims = this.detectClaims(claimText);
        this.renderReport();
        this.hideLoading();
        this.go('report');
        this.updateChatContext();
        this.toast('解读完成，共分析 ' + names.length + ' 种配料');
      } catch (err) {
        this.hideLoading();
        this.toast('解读出错，请重试');
        console.error(err);
      }
    }, 650);
  },

  /* ---------------- 营销话术识别 ---------------- */
  detectClaims(text) {
    const found = [];
    CLAIM_PATTERNS.forEach(([key, kws]) => {
      if (kws.some(k => text.toLowerCase().indexOf(k.toLowerCase()) !== -1)) {
        found.push({ key, text: CLAIMS_KB[key] });
      }
    });
    return found;
  },

  /* ---------------- 渲染报告 ---------------- */
  renderReport() {
    const ings = this.state.ingredients;
    const counts = { safe: 0, caution: 0, sensitive: 0 };
    ings.forEach(i => { if (counts[i.safety] !== undefined) counts[i.safety]++; });

    // 过敏原筛查
    const allergenHits = this.screenAllergens(ings);
    document.getElementById('allergenAlert').innerHTML = this.renderAllergenAlert(allergenHits);
    this.state.allergenHits = allergenHits;
    this.state.allergenFilter = null;

    // 总览卡：一句话结论 + 分段风险条
    document.getElementById('sumTotal').textContent = ings.length;
    let verdict, advice;
    if (counts.sensitive > 0) {
      verdict = counts.sensitive + ' 种成分需要特别留意';
      advice = '建议关注下方「需避开」分组，特殊人群请谨慎选择。';
    } else if (counts.caution > 0) {
      verdict = '整体尚可，' + counts.caution + ' 种成分建议适量';
      advice = '留意下方「适量注意」分组，控制食用量即可。';
    } else {
      verdict = '全部配料在安全范围内';
      advice = '这份配料表整体比较干净，正常食用不用担心。';
    }
    document.getElementById('overviewVerdict').textContent = verdict;
    document.getElementById('overviewAdvice').textContent = advice;

    const total = ings.length || 1;
    const bar = document.getElementById('riskBar');
    bar.innerHTML =
      `<span class="rb-seg rb-safe" style="width:${counts.safe/total*100}%" title="安全 ${counts.safe}"></span>` +
      `<span class="rb-seg rb-caution" style="width:${counts.caution/total*100}%" title="适量注意 ${counts.caution}"></span>` +
      `<span class="rb-seg rb-sensitive" style="width:${counts.sensitive/total*100}%" title="敏感谨慎 ${counts.sensitive}"></span>`;
    document.getElementById('riskLegend').innerHTML =
      `<span><i class="dot-green"></i>安全 ${counts.safe}</span>` +
      `<span><i class="dot-yellow"></i>注意 ${counts.caution}</span>` +
      `<span><i class="dot-red"></i>谨慎 ${counts.sensitive}</span>`;

    // 当前时间
    const now = new Date();
    document.getElementById('reportTime').textContent =
      '生成于 ' + now.toLocaleString('zh-CN', { hour12: false }) + ' · 基于本地知识库 · 仅供参考';

    // 分组渲染：风险优先
    const groups = [
      { key: 'sensitive', label: '需避开', hint: '特定人群请谨慎', icon: '!', cls: 'grp-red', open: true },
      { key: 'caution', label: '适量注意', hint: '控制摄入量', icon: '·', cls: 'grp-yellow', open: true },
      { key: 'safe', label: '可放心', hint: '常规使用无需担心', icon: '✓', cls: 'grp-green', open: false }
    ];
    const wrap = document.getElementById('groupedIngredients');
    wrap.innerHTML = groups.map(g => {
      const list = ings.filter(i => i.safety === g.key);
      if (!list.length) return '';
      const items = list.map((i, idx) => this.ingItemHTML(i, g.key, idx)).join('');
      const foldable = !g.open;
      return `
        <div class="ing-group ${g.cls}" data-group="${g.key}">
          <div class="group-head" ${foldable ? `onclick="App.toggleGroup('${g.key}')"` : ''}>
            <span class="group-icon">${g.icon}</span>
            <div class="group-title"><strong>${g.label}</strong><span>${g.hint}</span></div>
            <span class="group-count">${list.length} 项</span>
            ${foldable ? '<span class="group-chevron">∨</span>' : ''}
          </div>
          <div class="group-body" id="group-${g.key}" style="${foldable ? 'display:none' : ''}">${items}</div>
        </div>`;
    }).join('');

    // 话术点评
    const claimsEl = document.getElementById('claimsList');
    if (this.state.currentClaims.length) {
      claimsEl.innerHTML = this.state.currentClaims.map(c =>
        `<div class="claim-item"><h4>${this.esc(c.key)}</h4><p>${this.esc(c.text)}</p></div>`
      ).join('');
    } else {
      claimsEl.innerHTML = '<div class="claim-empty">本次未在文字中发现明显的营销话术。若包装上有「零添加」「纯天然」等宣传语，可将其加入输入文字后重新解读。</div>';
    }

    // 生成纯文本报告（用于复制/问答）
    this.buildReportText(allergenHits);
  },

  /* 单条配料卡片（含"问问AI"入口） */
  ingItemHTML(i, safety, idx) {
    const s = SAFETY_MAP[safety] || SAFETY_MAP.caution;
    return `
      <div class="ing-item ${safety}" data-name="${this.esc(i.original)}" style="animation-delay:${idx*40}ms">
        <div class="ing-top">
          <span class="ing-name">${this.esc(i.name)}</span>
          ${i.original !== i.name ? `<span class="ing-original">原文：${this.esc(i.original)}</span>` : ''}
          <span class="badge ${safety}">${s.icon} ${s.label}</span>
        </div>
        <div class="ing-role"><b>作用：</b>${this.esc(i.role)}</div>
        <div class="ing-meta">
          <div><span class="meta-label">分级依据：</span><b>${this.esc(i.reason)}</b></div>
          <div><span class="meta-label">注意人群：</span><b>${this.esc(i.crowd)}</b></div>
        </div>
        ${i.tip ? `<div class="ing-tip"><b>小知识：</b>${this.esc(i.tip)}</div>` : ''}
        <button class="ing-ask" onclick="App.askAboutIngredient('${this.esc(i.original).replace(/'/g,"\\'")}')">问问 AI 这个成分 →</button>
      </div>`;
  },

  /* 折叠/展开分组 */
  toggleGroup(key) {
    const body = document.getElementById('group-' + key);
    const head = document.querySelector(`.ing-group[data-group="${key}"] .group-head`);
    const chevron = head ? head.querySelector('.group-chevron') : null;
    if (!body) return;
    const show = body.style.display === 'none';
    body.style.display = show ? '' : 'none';
    if (chevron) chevron.textContent = show ? '∧' : '∨';
  },

  /* 就整份报告提问 */
  askAboutReport() {
    this.go('qa');
    document.getElementById('chatInput').value = '这份食品整体安全吗？';
    this.sendChat();
  },

  /* 就某个配料提问 */
  askAboutIngredient(name) {
    this.go('qa');
    document.getElementById('chatInput').value = '「' + name + '」是什么？有什么作用？';
    this.sendChat();
  },

  /* 点击过敏原标签：高亮对应配料并滚动 */
  filterByAllergen(sourceName, btn) {
    const items = document.querySelectorAll('.ing-item');
    let first = null;
    items.forEach(el => {
      const match = el.dataset.name && sourceName.indexOf(el.dataset.name) !== -1;
      el.classList.toggle('allergen-highlight', !!match);
      if (match && !first) first = el;
    });
    document.querySelectorAll('.alert-tag').forEach(t => t.classList.remove('active'));
    if (btn) btn.classList.add('active');
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // 若在折叠的安全组内，先展开
    if (first) {
      const groupBody = first.closest('.group-body');
      if (groupBody && groupBody.style.display === 'none') {
        const key = groupBody.id.replace('group-', '');
        this.toggleGroup(key);
      }
    }
  },

  /* ---------------- 过敏原筛查 ---------------- */
  screenAllergens(ings) {
    const hits = [];
    Object.keys(ALLERGENS).forEach(allergen => {
      const info = ALLERGENS[allergen];
      const matched = [];
      ings.forEach(i => {
        const hay = (i.original + ' ' + i.name).toLowerCase();
        if (info.aliases.some(a => hay.indexOf(a.toLowerCase()) !== -1)) matched.push(i.original);
      });
      if (matched.length) hits.push({ allergen, level: info.level, tip: info.tip, sources: matched });
    });
    return hits;
  },

  renderAllergenAlert(hits) {
    if (!hits.length) {
      return `<div class="allergen-alert safe-alert">
        <h4>✓ 未发现常见过敏原</h4>
        <p style="font-size:13px;color:var(--ink-2)">本次配料中未匹配到九大常见过敏原。但仍建议过敏体质者仔细核对包装上的官方过敏原提示。</p>
      </div>`;
    }
    const tags = hits.map(h => {
      const src = h.sources[0] || '';
      return `<button class="alert-tag" onclick="App.filterByAllergen('${this.esc(src).replace(/'/g,"\\'")}',this)" title="点击定位到对应配料">⚠ ${this.esc(h.allergen)}（来自：${this.esc(h.sources.join('、'))}）</button>`;
    }).join('');
    const warnings = `
      <div class="alert-warning"><b>婴幼儿：</b><span>含过敏原成分，首次食用请少量观察，确认无不适再正常食用。</span></div>
      <div class="alert-warning"><b>孕　妇：</b><span>注意自身过敏史，避免已知过敏原；如有疑虑咨询医生。</span></div>
      <div class="alert-warning"><b>过敏体质：</b><span>对以上成分过敏者请严格避开，并留意交叉污染风险。</span></div>`;
    return `<div class="allergen-alert">
      <h4>⚠ 检出 ${hits.length} 类常见过敏原</h4>
      <div class="alert-tags">${tags}</div>
      ${warnings}
    </div>`;
  },

  buildReportText(allergenHits) {
    const lines = ['【食安小卫士 · 解读报告】', ''];
    lines.push('配料共 ' + this.state.ingredients.length + ' 种：');
    this.state.ingredients.forEach((i, idx) => {
      const s = SAFETY_MAP[i.safety] || SAFETY_MAP.caution;
      lines.push(`${idx + 1}. ${i.name} [${s.label}] — ${i.role}；依据：${i.reason}；注意人群：${i.crowd}`);
    });
    lines.push('');
    if (allergenHits.length) {
      lines.push('过敏原提示：检出 ' + allergenHits.map(h => h.allergen).join('、'));
    } else {
      lines.push('过敏原提示：未发现常见过敏原');
    }
    if (this.state.currentClaims.length) {
      lines.push('');
      lines.push('营销话术点评：');
      this.state.currentClaims.forEach(c => lines.push('· ' + c.key + '：' + c.text));
    }
    lines.push('', '（本解读仅供科普参考，不构成专业建议）');
    this.state.reportText = lines.join('\n');
  },

  /* ---------------- 报告操作 ---------------- */
  copyReport() {
    if (!this.state.reportText) { this.toast('暂无报告可复制'); return; }
    this.copyText(this.state.reportText).then(ok => {
      this.toast(ok ? '报告已复制到剪贴板' : '复制失败，请手动选择文字');
    });
  },

  copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => this.fallbackCopy(text));
    }
    return Promise.resolve(this.fallbackCopy(text));
  },

  fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  },

  saveReport() {
    if (!this.state.ingredients.length) { this.toast('暂无报告可保存'); return; }
    const now = new Date();
    const record = {
      id: Date.now(),
      time: now.toLocaleString('zh-CN', { hour12: false }),
      title: this.state.ingredients.slice(0, 3).map(i => i.original).join('、') +
             (this.state.ingredients.length > 3 ? ' 等' + this.state.ingredients.length + '种' : ''),
      summary: `安全 ${this.state.ingredients.filter(i => i.safety === 'safe').length} · 注意 ${this.state.ingredients.filter(i => i.safety === 'caution').length} · 谨慎 ${this.state.ingredients.filter(i => i.safety === 'sensitive').length}`,
      ingredients: this.state.ingredients,
      claims: this.state.currentClaims,
      text: this.state.reportText
    };
    this.state.history.unshift(record);
    if (this.state.history.length > 50) this.state.history = this.state.history.slice(0, 50);
    this.persistHistory();
    this.toast('报告已保存到本地');
  },

  /* ---------------- 历史记录 ---------------- */
  loadHistory() {
    try {
      const data = localStorage.getItem('food_guardian_history');
      this.state.history = data ? JSON.parse(data) : [];
    } catch (e) { this.state.history = []; }
  },

  persistHistory() {
    try { localStorage.setItem('food_guardian_history', JSON.stringify(this.state.history)); }
    catch (e) { this.toast('本地存储空间不足'); }
  },

  openHistory() {
    const list = document.getElementById('historyList');
    if (!this.state.history.length) {
      list.innerHTML = '<div class="history-empty">暂无历史报告<br>解读后点击「保存报告」即可存到这里</div>';
    } else {
      list.innerHTML = this.state.history.map(h => `
        <div class="history-item" onclick="App.viewHistory(${h.id})">
          <div class="h-title">${this.esc(h.title)}</div>
          <div class="h-meta">${this.esc(h.time)} · ${this.esc(h.summary)}</div>
        </div>`).join('');
    }
    document.getElementById('drawerOverlay').classList.add('show');
    document.getElementById('historyDrawer').classList.add('show');
  },

  closeHistory() {
    document.getElementById('drawerOverlay').classList.remove('show');
    document.getElementById('historyDrawer').classList.remove('show');
  },

  viewHistory(id) {
    const h = this.state.history.find(x => x.id === id);
    if (!h) return;
    this.state.ingredients = h.ingredients;
    this.state.currentClaims = h.claims || [];
    this.state.reportText = h.text;
    this.renderReport();
    this.closeHistory();
    this.go('report');
    this.updateChatContext();
  },

  clearHistory() {
    if (!this.state.history.length) { this.toast('历史记录已是空的'); return; }
    if (!confirm('确定清空全部历史报告吗？此操作不可恢复。')) return;
    this.state.history = [];
    this.persistHistory();
    this.openHistory();
    this.toast('已清空历史记录');
  },

  /* ---------------- 科普问答 ---------------- */
  updateChatContext() {
    const el = document.getElementById('chatContextText');
    if (!el) return;
    if (this.state.ingredients.length) {
      const names = this.state.ingredients.map(i => i.original).slice(0, 5).join('、');
      el.textContent = `当前报告：${names}${this.state.ingredients.length > 5 ? ' 等' + this.state.ingredients.length + '种配料' : ''}`;
    } else {
      el.textContent = '尚未生成报告，以下为通用科普问答';
    }
  },

  askQuick(q) {
    const input = document.getElementById('chatInput');
    if (input) input.value = q;
    this.go('qa');
    this.sendChat();
  },

  sendChat() {
    const input = document.getElementById('chatInput');
    const q = (input ? input.value : '').trim();
    if (!q) { this.toast('请输入问题'); return; }
    if (input) input.value = '';

    const msgs = document.getElementById('chatMessages');
    msgs.insertAdjacentHTML('beforeend', `
      <div class="chat-msg user">
        <div class="msg-avatar">我</div>
        <div class="msg-bubble">${this.esc(q)}</div>
      </div>`);
    msgs.scrollTop = msgs.scrollHeight;

    // 模拟思考
    const typingId = 'typing_' + Date.now();
    msgs.insertAdjacentHTML('beforeend', `
      <div class="chat-msg bot" id="${typingId}">
        <div class="msg-avatar bot-avatar"><svg viewBox="0 0 48 48" width="24" height="24"><use href="#ic-bot"/></svg></div>
        <div class="msg-bubble">正在思考…</div>
      </div>`);
    msgs.scrollTop = msgs.scrollHeight;

    setTimeout(() => {
      const answer = this.answerQuestion(q);
      const typingEl = document.getElementById(typingId);
      if (typingEl) {
        typingEl.querySelector('.msg-bubble').textContent = answer;
      }
      msgs.scrollTop = msgs.scrollHeight;
    }, 450);
  },

  answerQuestion(q) {
    const ings = this.state.ingredients;
    const lower = q.toLowerCase();

    // 1) 过敏原相关
    if (/过敏原|过敏|能吃吗|乳糜泻|麸质/.test(q)) {
      const hits = this.screenAllergens(ings);
      // 针对某个具体配料的过敏问题
      const specific = ings.find(i => q.indexOf(i.original) !== -1 || q.indexOf(i.name) !== -1);
      if (specific && /过敏|能吃/.test(q)) {
        const allergen = this.getAllergenFor(specific);
        if (allergen) {
          return `「${specific.name}」属于${allergen}类过敏原。${ALLERGENS[allergen].tip}\n\n如果你或家人对该类食物过敏，建议严格避开。${this.suffix()}`;
        }
        return `从已知信息看，「${specific.name}」${specific.safety === 'sensitive' ? '属于敏感人群需谨慎的成分' : '未被列入常见过敏原'}。不过过敏因人而异，若有明确过敏史请以医生建议为准。${this.suffix()}`;
      }
      if (hits.length) {
        return `这份配料里检出了 ${hits.length} 类常见过敏原：${hits.map(h => h.allergen + '（来自' + h.sources.join('、') + '）').join('；')}。\n\n${hits[0].tip}\n\n婴幼儿首次食用请少量观察，过敏体质者请严格避开已知过敏原。${this.suffix()}`;
      }
      if (ings.length) return '这份配料中未匹配到九大常见过敏原。但过敏体质者仍建议核对包装上的官方过敏原提示，因为交叉污染也可能带来风险。' + this.suffix();
      return '请先生成一份解读报告，我就能帮你筛查里面的过敏原啦。' + this.suffix();
    }

    // 2) 小孩/孕妇/老人能吃吗
    if (/小孩|儿童|宝宝|婴幼儿|孕妇|老人|孩子|能吃什么|能不能吃/.test(q)) {
      const cautious = ings.filter(i => i.safety === 'sensitive' || (i.safety === 'caution' && /儿童|孕妇|婴幼儿/.test(i.crowd)));
      if (cautious.length) {
        const list = cautious.slice(0, 4).map(i => `「${i.name}」（${i.crowd}）`).join('、');
        return `这份配料里有几类需要留意的人群限制：${list}。\n\n给孩子、孕妇选零食时，建议尽量避开含这些成分的产品，或少量偶尔食用。${this.suffix()}`;
      }
      if (ings.length) return '从分级看，这份配料没有标注明确的婴幼儿/孕妇禁忌成分，整体相对温和。不过儿童零食仍建议控制糖、盐和人工色素的总摄入。' + this.suffix();
      return '生成解读报告后，我可以帮你判断哪些成分对小孩、孕妇需要留意。' + this.suffix();
    }

    // 3) 整体安全吗
    if (/整体|安全吗|怎么样|能不能吃|好不好|健康吗|推荐/.test(q)) {
      if (!ings.length) return '请先上传或输入配料表生成报告，我才能给出针对性判断。' + this.suffix();
      const counts = { safe: 0, caution: 0, sensitive: 0 };
      ings.forEach(i => counts[i.safety]++);
      let verdict = '';
      if (counts.sensitive > 0) verdict = `含有 ${counts.sensitive} 种「敏感人群谨慎」成分，建议特定人群避开`;
      else if (counts.caution > counts.safe) verdict = '「适量注意」的成分偏多，建议控制食用量、别长期大量吃';
      else verdict = '整体以安全成分为主，正常食用问题不大';
      return `这份配料共 ${ings.length} 种：安全 ${counts.safe} 种、适量注意 ${counts.caution} 种、敏感谨慎 ${counts.sensitive} 种。\n\n综合看，${verdict}。日常挑选时建议配料表越短越好，尽量选前几位是天然原料的产品。${this.suffix()}`;
    }

    // 4) 什么是XX / XX是什么 / XX的作用
    let matched = null;
    const m1 = q.match(/什么是(.+?)[？?吗]?$/);
    const m2 = q.match(/(.+?)(是什么|有什么用|干什么|的作用|是啥)/);
    const term = m1 ? m1[1] : (m2 ? m2[1] : null);
    if (term) {
      matched = ings.find(i => term.indexOf(i.original) !== -1 || term.indexOf(i.name) !== -1)
             || this.lookup(term.trim());
    }
    if (!matched && ings.length) {
      matched = ings.find(i => q.indexOf(i.name) !== -1 || q.indexOf(i.original) !== -1);
    }
    if (matched) {
      const kb = matched.known ? matched : this.lookup(matched.name);
      const s = SAFETY_MAP[matched.safety] || SAFETY_MAP.caution;
      return `「${matched.name}」${matched.role}。\n\n安全分级为「${s.label}」：${matched.reason}\n\n${matched.tip || ''} ${this.suffix()}`.trim();
    }

    // 5) 营销话术
    if (/零添加|纯天然|不含防腐剂|无糖|营销|宣传/.test(q)) {
      const claim = Object.keys(CLAIMS_KB).find(k => q.indexOf(k) !== -1);
      if (claim) return `${CLAIMS_KB[claim]}\n\n${this.suffix()}`;
      return '像「零添加」「纯天然」「不含防腐剂」这类话术，更多是营销表达，判断食品好不好还是要回到配料表和营养成分表本身。想了解某句具体话术，可以直接告诉我。' + this.suffix();
    }

    // 6) 通用兜底
    return '这个问题超出了我能可靠回答的范围。我可以基于当前报告，帮你解释配料作用、安全分级、过敏原风险和适宜人群。如果你想了解健康或疾病相关问题，建议咨询医生或专业机构。' + this.suffix();
  },

  getAllergenFor(ing) {
    const hay = (ing.original + ' ' + ing.name).toLowerCase();
    let found = null;
    Object.keys(ALLERGENS).forEach(allergen => {
      const info = ALLERGENS[allergen];
      if (info.aliases.some(a => hay.indexOf(a.toLowerCase()) !== -1)) found = allergen;
    });
    return found;
  },

  suffix() {
    return '\n\n（仅供参考，如有疑虑请咨询医生或专业机构）';
  },

  /* ---------------- 工具 ---------------- */
  esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  },

  showLoading(text) {
    const el = document.getElementById('loadingMask');
    const t = document.getElementById('loadingText');
    if (t) t.textContent = text || '处理中…';
    if (el) el.classList.add('show');
  },
  hideLoading() {
    const el = document.getElementById('loadingMask');
    if (el) el.classList.remove('show');
  },

  toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }
};

// 启动
document.addEventListener('DOMContentLoaded', () => App.init());
