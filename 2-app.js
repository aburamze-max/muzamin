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

  var lastResult = null;

  // ---------- build ----------
  $('buildBtn').onclick = function () {
    var text = $('fullText').value.trim();
    if (!text) { alert('الصق النص أولاً'); return; }
    var target = C.parseDuration($('totalTarget').value);
    if (!target || target <= 0) { alert('أدخل المدة المطلوبة، مثال: 2:00'); return; }
    lastResult = C.buildScript(text, target, {
      rate: state.rate,
      model: state.model,
      stripTashkeel: $('stripTashkeel').checked
    });
    $('output').value = lastResult.tagged;
    $('step2').hidden = false;
    renderSummary(lastResult);
    $('step2').scrollIntoView({ behavior: 'smooth' });
  };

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
    $('summaryBar').innerHTML =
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
      var r4 = C.buildScript(sample, 20, { rate: 2.4, model: 'v4' });
      t('v4 estimate within 1.5s of target', Math.abs(r4.estSec - 20) <= 1.5);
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
    } catch (err) {
      out.push('FAIL exception: ' + err.message);
    }
    var pre = $('selftest-result');
    pre.hidden = false;
    pre.textContent = 'SELFTEST\n' + out.join('\n') + '\n' + (out.every(function (l) { return l.indexOf('PASS') === 0; }) ? 'ALL PASS' : 'HAS FAILURES');
  }
})();
