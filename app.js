/* muzamin app v2: single-output flow. Depends on MuzaminCore. */
(function () {
  'use strict';
  var C = window.MuzaminCore;
  var $ = function (id) { return document.getElementById(id); };

  var state = { model: 'v4', rate: 2.4 };
  try {
    var saved = JSON.parse(localStorage.getItem('muzamin') || '{}');
    if (saved.rate) state.rate = saved.rate;
    if (saved.model) state.model = saved.model;
  } catch (e) {}
  function persist() {
    try { localStorage.setItem('muzamin', JSON.stringify({ rate: state.rate, model: state.model })); } catch (e) {}
  }

  // ---------- model switch ----------
  function setModel(m) {
    state.model = m; persist();
    $('modelV4').classList.toggle('active', m === 'v4');
    $('modelV3').classList.toggle('active', m === 'v3');
    $('modelV2').classList.toggle('active', m === 'v2');
    $('speedLine').style.display = m === 'v4' ? 'none' : '';
    $('v4Note').style.display = m === 'v4' ? '' : 'none';
  }
  $('modelV4').onclick = function () { setModel('v4'); };
  $('modelV3').onclick = function () { setModel('v3'); };
  $('modelV2').onclick = function () { setModel('v2'); };
  setModel(state.model);

  // ---------- calibration ----------
  $('settingsToggle').onclick = function () { $('settingsPanel').hidden = !$('settingsPanel').hidden; };
  $('rateNow').textContent = state.rate.toFixed(2);
  $('calApply').onclick = function () {
    var w = parseFloat($('calWords').value), s = parseFloat($('calSecs').value);
    if (w > 0 && s > 0) {
      state.rate = w / s; persist();
      $('rateNow').textContent = state.rate.toFixed(2);
      refreshEstimates();
    }
  };

  // ---------- Gemini AI mode ----------
  var AI_LS = 'muzamin.gemini';
  var ai = { key: '', enabled: false };
  try {
    var aSaved = JSON.parse(localStorage.getItem(AI_LS) || '{}');
    if (aSaved.key) ai.key = aSaved.key;
    ai.enabled = !!(aSaved.enabled && aSaved.key);
  } catch (e) {}
  function persistAi() {
    try { localStorage.setItem(AI_LS, JSON.stringify({ key: ai.key, enabled: ai.enabled })); } catch (e) {}
  }
  function aiStatus(msg, ok) {
    var el = $('aiStatus');
    el.innerHTML = msg;
    el.style.color = ok === true ? 'var(--ok)' : ok === false ? 'var(--bad)' : '';
  }
  function refreshAiUi() {
    $('aiEnabled').checked = ai.enabled;
    $('aiBody').hidden = !ai.enabled;
    $('aiKey').value = ai.key;
    if (ai.key) aiStatus('مفتاح محفوظ (مخفي). النموذج الافتراضي: <span dir="ltr">gemini-4-hydrogen</span> — حسب الطبقة المجانية من Google إن توفرت لحسابك.', true);
    else aiStatus('لا يوجد مفتاح محفوظ.');
  }
  $('aiEnabled').onchange = function () {
    ai.enabled = this.checked;
    $('aiBody').hidden = !ai.enabled;
    persistAi();
  };
  $('aiSave').onclick = function () {
    var k = $('aiKey').value.trim();
    if (!k) { aiStatus('الصق المفتاح أولاً.', false); return; }
    ai.key = k; ai.enabled = true; persistAi(); refreshAiUi();
    aiStatus('حُفظ المفتاح في متصفحك فقط ✓ — اضغط «اختبار المفتاح» للتأكد.', true);
  };
  $('aiClear').onclick = function () {
    ai.key = ''; ai.enabled = false; persistAi(); refreshAiUi();
    aiStatus('مُسح المفتاح من المتصفح.');
  };
  $('aiTest').onclick = function () {
    var k = $('aiKey').value.trim();
    if (!k) { aiStatus('أدخل المفتاح أولاً.', false); return; }
    aiStatus('يجرى الاختبار…');
    var prevKey = ai.key; ai.key = k;
    callGemini('Answer with one word.', 'Say: تم', C.GEMINI_MODELS).then(function (r) {
      aiStatus('المفتاح يعمل ✓ (النموذج: <span dir="ltr">' + r.model + '</span>)', true);
    }).catch(function (e) {
      aiStatus('فشل الاختبار: ' + (e.message || e), false);
    }).then(function () { ai.key = prevKey; });
  };
  refreshAiUi();

  // Gemini Interactions API: key travels in the x-goog-api-key header, never in the URL (per ai.google.dev/api/rest)
  function extractInteractionText(data) {
    if (!data) return '';
    if (typeof data.output_text === 'string' && data.output_text) return data.output_text;
    var steps = data.steps || [];
    for (var s = steps.length - 1; s >= 0; s--) {
      var st = steps[s];
      if (typeof st.text === 'string' && st.text) return st.text;
      var c = st.content;
      if (typeof c === 'string' && c) return c;
      if (Array.isArray(c)) {
        var texts = c.filter(function (p) { return p && p.type === 'text' && typeof p.text === 'string'; })
                     .map(function (p) { return p.text; });
        if (texts.length) return texts.join('');
      }
    }
    return '';
  }
  function callGemini(systemInstruction, userPrompt, models) {
    var i = 0;
    function attempt() {
      if (i >= models.length) return Promise.reject(new Error('تعذّر الوصول إلى نماذج Gemini'));
      var model = models[i++];
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, 30000);
      return fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ai.key },
        body: JSON.stringify({ model: model, system_instruction: systemInstruction, input: userPrompt }),
        signal: ctrl.signal
      }).then(function (resp) {
        clearTimeout(timer);
        return resp.json().then(function (data) {
          if (!resp.ok) {
            var msg = (data && data.error && data.error.message) ? data.error.message : ('HTTP ' + resp.status);
            var err = new Error(msg); err.status = resp.status; throw err;
          }
          var text = extractInteractionText(data);
          if (!text) { var e2 = new Error('رد فارغ من النموذج'); e2.status = 200; throw e2; }
          return { text: text, model: model, status: data.status };
        });
      }).catch(function (e) {
        clearTimeout(timer);
        if (e.name === 'AbortError') throw new Error('انتهت مهلة الاتصال بـ Gemini');
        if (e.status === 401 || e.status === 403) throw new Error('المفتاح غير صالح أو مرفوض (' + e.status + ')');
        if (i < models.length && (e.status === 404 || e.status === 429 || e.status >= 500 || e.status === 200)) return attempt();
        throw e;
      });
    }
    return attempt();
  }

  var lastResult = null;

  // ---------- build ----------
  function setBusy(on) {
    $('buildBtn').disabled = on;
    $('buildBtn').textContent = on ? 'يحلّل Gemini…' : 'جهّز السكريبت';
  }
  function finishBuild(r) {
    lastResult = r;
    $('output').value = r.tagged;
    $('step2').hidden = false;
    renderSummary(r);
    $('step2').scrollIntoView({ behavior: 'smooth' });
  }
  function doBuild() {
    var text = $('fullText').value.trim();
    if (!text) { alert('الصق النص أولاً'); return; }
    var target = C.parseDuration($('totalTarget').value);
    if (!target || target <= 0) { alert('أدخل المدة المطلوبة، مثال: 2:00'); return; }
    var opts = { rate: state.rate, model: state.model, stripTashkeel: $('stripTashkeel').checked };
    if (ai.enabled && ai.key && state.model === 'v4' && window.fetch) {
      setBusy(true);
      var srcText = opts.stripTashkeel ? C.stripDiacritics(text) : text;
      var pr = C.buildGeminiPrompt(srcText, target, { rate: state.rate });
      callGemini(pr.systemInstruction, pr.userPrompt, pr.models).then(function (resp) {
        var tagged = C.cleanGeminiScript(resp.text);
        if (tagged.indexOf('<break') >= 0) throw new Error('رد Gemini احتوى وسوم break غير مدعومة في v4');
        if (!C.wordsPreserved(srcText, tagged)) throw new Error('Gemini غيّر كلمات النص');
        var est = C.estimateSeconds(tagged, state.rate, 1, 'v4');
        var delta = Math.round(state.rate * (target - est.totalSec));
        var warnings = [];
        if (Math.abs(est.totalSec - target) > 3) warnings.push(delta < 0 ? 'too-long' : 'too-short');
        var tags = tagged.match(/\[[^\]\n]{1,60}\]/g) || [];
        finishBuild({
          tagged: tagged, speed: null, estSec: est.totalSec, pauseSec: est.pauseSec,
          words: C.countWords(tagged), topic: C.detectTopic(srcText), tagsUsed: tags,
          warnings: warnings, wordDelta: warnings.length ? delta : 0, model: 'v4',
          source: 'gemini', aiModel: resp.model
        });
      }).catch(function (err) {
        var r = C.buildScript(text, target, opts);
        r.source = 'rules';
        r.aiError = err && err.message ? err.message : String(err);
        finishBuild(r);
      }).then(function () { setBusy(false); });
    } else {
      var r = C.buildScript(text, target, opts);
      r.source = 'rules';
      finishBuild(r);
    }
  }
  $('buildBtn').onclick = doBuild;

  function renderSummary(r) {
    var topicTxt = r.topic.label + (r.topic.confident ? '' : ' (تخمين، عدّل الوسوم كما يناسبك)');
    var tagsTxt = r.tagsUsed.length ? r.tagsUsed.join(' ') : 'بدون وسوم مشاعر';
    var warnTxt = '';
    var v4 = r.model === 'v4';
    if (r.warnings.indexOf('too-long') >= 0) {
      warnTxt = v4
        ? '<span style="color:var(--warn)">⚠ النص أطول من المدة (لا يوجد ضبط سرعة في v4). احذف نحو ' + Math.abs(r.wordDelta) + ' كلمة.</span>'
        : '<span style="color:var(--warn)">⚠ النص أطول من المدة حتى بأسرع سرعة. احذف نحو ' + Math.abs(r.wordDelta) + ' كلمة.</span>';
    } else if (r.warnings.indexOf('too-short') >= 0) {
      warnTxt = v4
        ? '<span style="color:var(--warn)">⚠ النص أقصر من المدة حتى مع أكبر وقفات. أضف نحو ' + Math.abs(r.wordDelta) + ' كلمة.</span>'
        : '<span style="color:var(--warn)">⚠ النص أقصر من المدة حتى بأبطأ سرعة وأكبر وقفات. أضف نحو ' + Math.abs(r.wordDelta) + ' كلمة.</span>';
    } else {
      warnTxt = '<span style="color:var(--ok)">المدة المتوقعة مطابقة للهدف ✓</span>';
    }
    var srcTxt = r.source === 'gemini'
      ? '<span style="color:var(--ok)">التجهيز: الذكاء الاصطناعي Gemini (<span dir="ltr">' + (r.aiModel || '') + '</span>)</span>'
      : (r.aiError
        ? '<span style="color:var(--warn)">التجهيز: القواعد المحلية — تعذّر Gemini (' + r.aiError + ')</span>'
        : '<span>التجهيز: القواعد المحلية</span>');
    $('summaryBar').innerHTML =
      srcTxt +
      '<span>الأسلوب المكتشف: <b>' + topicTxt + '</b></span>' +
      '<span>الوسوم: <b dir="ltr">' + tagsTxt + '</b></span>' +
      '<span>الكلمات: <b>' + r.words + '</b></span>' +
      '<span>الوقفات: <b>' + r.pauseSec.toFixed(1) + 'ث</b></span>' +
      '<span>المتوقع: <b id="estNow">' + C.formatDuration(r.estSec) + '</b></span>' +
      warnTxt;
    if (r.speed != null) $('speedBadge').textContent = 'Speed ' + r.speed.toFixed(2);
    $('estV4').textContent = C.formatDuration(r.estSec);

    var toks = C.latinTokens($('fullText').value);
    $('latinWarn').innerHTML = toks.length
      ? '⚠ أسماء إنجليزية قد تُلفظ خطأ: ' + toks.map(function (t) { return '<code>' + t + '</code>'; }).join(' ') + '. يُفضّل كتابتها عربياً كما تُنطق (مثال: ElevenLabs ← إليفن لابس).'
      : '';
  }

  // live re-estimate on edits
  var estTimer = null;
  function refreshEstimates() {
    if ($('step2').hidden) return;
    var target = C.parseDuration($('totalTarget').value) || 0;
    if (!target) return;
    var r = C.refit($('output').value, target, state.rate, state.model);
    $('estNow').textContent = C.formatDuration(r.estSec);
    if (r.speed != null) {
      $('speedBadge').textContent = 'Speed ' + r.speed.toFixed(2);
      $('speedBadge').classList.toggle('out', r.clamped);
      $('speedBadge').classList.toggle('ok', !r.clamped);
    } else {
      $('estV4').textContent = C.formatDuration(r.estSec);
      $('estV4').classList.toggle('out', r.clamped);
      $('estV4').classList.toggle('ok', !r.clamped);
    }
  }
  $('output').addEventListener('input', function () {
    clearTimeout(estTimer);
    estTimer = setTimeout(refreshEstimates, 250);
  });

  // ---------- copy / download ----------
  function copyText(text, btn, label) {
    function done() {
      btn.textContent = '✓ نُسخ';
      setTimeout(function () { btn.textContent = label; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta); done();
    }
  }
  $('promptBtn').onclick = function () {
    var text = $('fullText').value.trim();
    if (!text) { alert('الصق النص أولاً'); return; }
    var target = C.parseDuration($('totalTarget').value);
    if (!target || target <= 0) { alert('أدخل المدة المطلوبة، مثال: 2:00'); return; }
    var src = $('stripTashkeel').checked ? C.stripDiacritics(text) : text;
    var pr = C.buildGeminiPrompt(src, target, { rate: state.rate });
    copyText(pr.systemInstruction + '\n\n' + pr.userPrompt, this, 'انسخ البرومبت (بدون مفتاح)');
  };
  $('copyBtn').onclick = function () { copyText($('output').value, this, 'نسخ السكريبت كاملاً'); };
  $('downloadTxt').onclick = function () {
    var blob = new Blob([$('output').value], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'muzamin-script.txt';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  };

  // ---------- demo mode ----------
  if (/[?&]demo=1/.test(location.search)) {
    $('fullText').value = 'في أعماق المحيط الهندي، تقع جزيرة نائية لا تظهر على كثير من الخرائط. مياهها فيروزية، وشعابها المرجانية من الأكثر نقاءً في العالم.\n\nهناك كهف مخفي لا يعرفه إلا الصيادون القدماء. يحكى أن داخله بحيرة صغيرة، يتجمع فيها ضوء الشمس بطريقة عجيبة.\n\nهل تعلم أن بعض أنواع الأسماك هنا لا توجد في أي مكان آخر على الأرض؟ لكن هذا الجمال الهادئ يخفي خطراً حقيقياً.\n\nفجأة، تتغير الرياح، وتتحول الرحلة الحالمة إلى اختبار صعب. هكذا تعلمنا الطبيعة أن أجمل الأماكن لا تُمنح بسهولة.';
    $('totalTarget').value = '0:50';
    $('buildBtn').click();
  }

  // ---------- self test ----------
  if (/[?&]selftest=1/.test(location.search)) {
    var out = [];
    function t(name, cond) { out.push((cond ? 'PASS' : 'FAIL') + ' ' + name); }
    try {
      t('countWords ignores punctuation tokens', C.countWords('مرحبا … بالعالم ، اختبار') === 3);
      t('parseDuration 1:00', C.parseDuration('1:00') === 60);
      var nature = C.detectTopic('جزيرة في المحيط وشعاب مرجانية وكهف وبحر');
      t('detects nature documentary', nature.key === 'nature');
      var ad = C.detectTopic('عرض خاص وخصم كبير، اطلب الآن من متجرنا');
      t('detects ad', ad.key === 'ad');
      var sample = 'في أعماق المحيط تقع جزيرة نائية. مياهها فيروزية وشعابها نادرة.\n\nهناك كهف مخفي لا يعرفه أحد. هل تعلم ماذا يخفي؟\n\nفجأة تتغير الرياح، وتبدأ رحلة صعبة نحو المجهول.';
      var r = C.buildScript(sample, 20, { rate: 2.4, model: 'v3' });
      t('estimate within 1.5s of target', Math.abs(r.estSec - 20) <= 1.5);
      t('speed within ElevenLabs range', r.speed >= 0.7 && r.speed <= 1.2);
      t('style prefix applied', r.tagged.indexOf('[') === 0);
      t('pauses inserted', (r.tagged.match(/…/g) || []).length > 0);
      var r4 = C.buildScript(sample, 14, { rate: 2.4, model: 'v4' });
      t('v4 estimate within 1.5s of target', Math.abs(r4.estSec - 14) <= 1.5);
      t('v4 has no speed value', r4.speed === null);
      t('v4 style prefix is descriptive', r4.tagged.indexOf('[calm, curious narration]') === 0);
      t('v4 emits no SSML break tags', r4.tagged.indexOf('<break') < 0);
      t('v4 uses ellipses for pauses', (r4.tagged.match(/…/g) || []).length > 0);
      var r4long = C.buildScript(sample, 10, { rate: 2.4, model: 'v4' });
      t('v4 too-long warns with word delta', r4long.warnings.indexOf('too-long') >= 0 && r4long.wordDelta < 0);
      // original words preserved in order
      var origWords = sample.replace(/\s+/g, ' ').split(' ');
      var taggedFlat = r.tagged.replace(/\[[^\]]*\]/g, ' ').replace(/…/g, ' ').replace(/\s+/g, ' ');
      var pos = 0, okOrder = true;
      origWords.forEach(function (w) {
        var idx = taggedFlat.indexOf(w.replace(/[.,!?؟،]/g, ''));
        var cleanW = w.replace(/[.,!?؟،]/g, '');
        var at = taggedFlat.indexOf(cleanW, pos);
        if (cleanW && at < 0) okOrder = false; else pos = Math.max(pos, at);
      });
      t('original words preserved in order', okOrder);
      var r2 = C.buildScript(sample, 120, { rate: 2.4, model: 'v3' });
      t('too-short warns with word delta', r2.warnings.indexOf('too-short') >= 0 && r2.wordDelta > 0);
      var r3 = C.buildScript(sample, 10, { rate: 2.4, model: 'v3' });
      t('too-long warns with word delta', r3.warnings.indexOf('too-long') >= 0 && r3.wordDelta < 0);
      var rv2 = C.buildScript(sample, 30, { rate: 2.4, model: 'v2' });
      t('v2 emits break tags not audio tags', rv2.tagged.indexOf('<break') >= 0 && !/\[(calmly|curious|whispers)\]/.test(rv2.tagged));
      // UI smoke
      $('fullText').value = sample;
      $('totalTarget').value = '0:20';
      $('buildBtn').click();
      t('output rendered', !$('step2').hidden && $('output').value.length > 0);
      t('summary rendered', $('summaryBar').textContent.indexOf('الأسلوب المكتشف') >= 0);
      setModel('v3');
      $('buildBtn').click();
      t('speed badge rendered', /Speed \d/.test($('speedBadge').textContent));
      setModel('v4');
      // Gemini pure helpers
      var gp = C.buildGeminiPrompt('نص تجريبي قصير.', 30, { rate: 2.4 });
      t('prompt builder: models + text + no-break rule', gp.models.length >= 1 && gp.userPrompt.indexOf('نص تجريبي قصير') >= 0 && gp.systemInstruction.indexOf('break') >= 0);
      t('prompt defaults to a free-tier model', gp.models[0] === 'gemini-4-hydrogen');
      t('wordsPreserved accepts tags+ellipses', C.wordsPreserved('جملة أولى قصيرة. جملة ثانية فيها فضول؟', '[curious] جملة أولى قصيرة… جملة ثانية فيها فضول؟'));
      t('wordsPreserved rejects changed words', !C.wordsPreserved('جملة أولى قصيرة.', 'جملة أولى مختلفة.'));
      t('cleanGeminiScript strips fences', C.cleanGeminiScript('```\n[calm] مرحبا\n```') === '[calm] مرحبا');
    } catch (err) {
      out.push('FAIL exception: ' + err.message);
    }
    function renderOut() {
      var pre = $('selftest-result');
      pre.hidden = false;
      pre.textContent = 'SELFTEST\n' + out.join('\n') + '\n' + (out.every(function (l) { return l.indexOf('PASS') === 0 || l.indexOf('SKIP') === 0; }) ? 'ALL PASS' : 'HAS FAILURES');
    }
    renderOut();

    // async Gemini-flow tests with a stubbed fetch (no real key, no network)
    (function asyncAiTests() {
      if (!window.fetch || !window.Promise) { out.push('SKIP fetch/promise unavailable'); renderOut(); return; }
      var realFetch = window.fetch;
      var prevKey = ai.key, prevEnabled = ai.enabled;
      var sampleAi = 'جملة أولى قصيرة. جملة ثانية فيها فضول؟';
      ai.key = 'TESTKEY-NOT-REAL'; ai.enabled = true;
      window.fetch = function (url, init) {
        var headerOk = !!(init && init.headers && init.headers['x-goog-api-key'] === 'TESTKEY-NOT-REAL');
        var urlHasKey = String(url).indexOf('TESTKEY') >= 0 || String((init && init.body) || '').indexOf('TESTKEY') >= 0;
        out.push((headerOk && !urlHasKey ? 'PASS' : 'FAIL') + ' key sent in header, never in URL/body');
        return Promise.resolve({
          ok: true,
          json: function () {
            return Promise.resolve({ status: 'completed', steps: [{ content: [{ type: 'text', text: '[curious] جملة أولى قصيرة… جملة ثانية فيها فضول؟' }] }] });
          }
        });
      };
      $('fullText').value = sampleAi;
      $('totalTarget').value = '0:10';
      setModel('v4');
      doBuild();
      setTimeout(function () {
        t('gemini path output used', $('output').value.indexOf('[curious]') === 0);
        t('gemini path labeled in summary', $('summaryBar').textContent.indexOf('Gemini') >= 0);
        window.fetch = function () { return Promise.reject(new Error('network down')); };
        doBuild();
        setTimeout(function () {
          t('fallback to rules on failure', $('output').value.length > 0 && $('summaryBar').textContent.indexOf('القواعد') >= 0);
          window.fetch = realFetch;
          ai.key = prevKey; ai.enabled = prevEnabled;
          setBusy(false);
          renderOut();
        }, 700);
      }, 700);
    })();
  }
})();
