/* muzamin core v2: auto style detection + auto tagging + duration fitting.
   Pure functions, no DOM. Browser (window.MuzaminCore) + Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MuzaminCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var AR_DIACRITICS = /[ً-ْٰـ]/g;
  var LATIN_TOKEN = /[A-Za-z][A-Za-z0-9&.'’-]*/g;
  var BREAK_TAG = /<break\s+time=["']([0-9.]+)s["']\s*\/?\s*>/gi;
  var TAG_RE = /\[[^\]\n]{1,40}\]/g;

  // ---------- basic text helpers ----------

  function countWords(text) {
    if (!text) return 0;
    var t = String(text).replace(BREAK_TAG, ' ').replace(TAG_RE, ' ').trim();
    if (!t) return 0;
    return t.split(/\s+/).filter(function (tok) { return /[\p{L}\p{N}]/u.test(tok); }).length;
  }
  function stripDiacritics(text) { return String(text).replace(AR_DIACRITICS, ''); }
  function latinTokens(text) {
    var m = String(text).match(LATIN_TOKEN);
    if (!m) return [];
    var seen = {}, out = [];
    m.forEach(function (w) { if (!seen[w]) { seen[w] = 1; out.push(w); } });
    return out;
  }
  function breakSeconds(text) {
    var total = 0, re = new RegExp(BREAK_TAG.source, 'gi'), m;
    while ((m = re.exec(String(text)))) total += parseFloat(m[1]) || 0;
    return total;
  }
  function punctuationPauses(text, c) {
    c = c || { ellipsis: 0.6, sentence: 0.25, comma: 0.12 };
    var t = String(text);
    var ell = (t.match(/…/g) || []).length;
    var sent = (t.match(/[.!?؟](?=\s|$)/g) || []).length;
    var com = (t.match(/[،,;؛:]/g) || []).length;
    return ell * c.ellipsis + sent * c.sentence + com * c.comma;
  }
  function parseDuration(str) {
    if (str == null) return null;
    var s = String(str).trim().replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var parts = s.split(':').map(function (p) { return parseFloat(p); });
    if (parts.some(isNaN)) return null;
    var v = 0;
    for (var i = 0; i < parts.length; i++) v = v * 60 + parts[i];
    return v;
  }
  function formatDuration(sec) {
    if (sec == null || !isFinite(sec)) return '--:--';
    var neg = sec < 0; if (neg) sec = -sec;
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return (neg ? '-' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }

  // ---------- topic & tone detection ----------

  // tags: Eleven v3 style. tagsV4: descriptive tags per the official Prompting Eleven v4 guide.
  var TOPICS = [
    { key: 'nature',  label: 'وثائقي طبيعة وجغرافيا', tags: ['[calmly]', '[curious]'], tagsV4: ['[calm, curious narration]'],
      words: ['جزيرة','محيط','بحر','كهف','جبل','جبال','صحراء','غابة','بحيرة','شلال','شلالات','قرية','حيوان','حيوانات','طبيعة','كوكب','أعماق','شعاب','نهر','بركان','غابات','واحة'] },
    { key: 'history', label: 'وثائقي تاريخ وحضارة', tags: ['[seriously]', '[calmly]'], tagsV4: ['[serious, measured narration]'],
      words: ['تاريخ','حضارة','حضارات','قديم','قدماء','مملكة','إمبراطورية','اكتشاف','أطلال','قرون','آثار','مدافن','معبد','قصر','حرب','معركة'] },
    { key: 'story',   label: 'سرد قصصي', tags: ['[calmly]', '[curious]'], tagsV4: ['[calm, curious narration]'],
      words: ['يحكى','حكاية','قصة','ذات يوم','مسافر','غريب','رجل','امرأة','طفل','فجأة','حلم','يعود','بدأت القصة'] },
    { key: 'ad',      label: 'إعلاني ترويجي', tags: ['[excited]'], tagsV4: ['[excited, energetic tone]'],
      words: ['عرض','خصم','الآن','منتج','جودة','اطلب','اشترِ','اشتر','محدود','عطر','عطور','متجر','توصيل','سعر','مجاناً','مجاني','جرب','جرّب'] },
    { key: 'explainer', label: 'معلوماتي توضيحي', tags: ['[seriously]'], tagsV4: ['[serious, clear tone]'],
      words: ['أعلنت','تقرير','دراسة','وفق','إحصائية','تطبيق','أداة','طريقة','خطوات','كيف','دليل','نصائح','أسباب','فوائد'] },
    { key: 'motivation', label: 'تحفيزي دافئ', tags: ['[calmly]'], tagsV4: ['[warm, calm tone]'],
      words: ['الله','الحمد','قلبك','لا تيأس','إيمان','دعاء','نجاح','حلمك','طموح','أمل','صبر','ثق بنفسك'] }
  ];

  function detectTopic(text) {
    var t = ' ' + String(text).replace(/\s+/g, ' ') + ' ';
    var best = null, bestScore = 0, scores = {};
    TOPICS.forEach(function (tp) {
      var s = 0;
      tp.words.forEach(function (w) { if (t.indexOf(w) >= 0) s++; });
      scores[tp.key] = s;
      if (s > bestScore) { bestScore = s; best = tp; }
    });
    if (!best) best = { key: 'doc', label: 'وثائقي عام', tags: ['[calmly]', '[curious]'], tagsV4: ['[calm, measured narration]'] };
    return { key: best.key, label: best.label, tags: best.tags, tagsV4: best.tagsV4, confident: bestScore >= 2, scores: scores };
  }

  // emotion cues per sentence: first match wins
  var CUES = [
    { tag: '[whispers]', words: ['سر ', 'أسرار', 'همس', 'خفية', 'خفي', 'لا يعرف', 'ممنوع'] },
    { tag: '[sighs]',    words: ['رحيل', 'مات ', 'ماتت', 'فقد', 'حزن', 'للأسف', 'انتهى', 'وداع'] },
    { tag: '[excited]',  words: ['مذهل', 'رائع', 'عظيم', 'أخيراً', 'مفاجأة', 'لأول مرة', 'الأكبر', 'الأول في العالم'] },
    { tag: '[curious]',  words: ['لماذا', 'كيف ', 'ماذا', 'هل تعلم', 'تخيل', 'هل سمعت'] },
    { tag: '[seriously]', words: ['لكن ', 'غير أن', 'خطير', 'الحقيقة', 'المهم', 'احذر', 'أزمة'] }
  ];

  // ---------- sentence model ----------

  // Split text into segments: keeps paragraph breaks as boundaries.
  function segmentText(text) {
    var paras = String(text).replace(/\r/g, '').split(/\n\s*\n/);
    var segs = [];
    paras.forEach(function (p, pi) {
      p.split('\n').forEach(function (line) {
        line = line.trim();
        if (!line) return;
        var parts = line.split(/(?<=[.!?؟…])\s+/);
        parts.forEach(function (s2, i) {
          if (s2.trim()) segs.push({ text: s2.trim(), paraEnd: false, paraStart: i === 0 && pi > 0 });
        });
      });
      if (segs.length) segs[segs.length - 1].paraEnd = true;
    });
    return segs;
  }

  // ---------- the fitter ----------

  var PUNCT_V3 = { ellipsis: 0.6, sentence: 0.25, comma: 0.12 };

  function estimateSeconds(text, rate, speed, model) {
    var words = countWords(text);
    var speech = rate > 0 ? words / (rate * (speed || 1)) : 0;
    // v4 (like v3) has no SSML break tags; pauses come from ellipses and punctuation.
    var pauses = (model === 'v4' || model === 'v3') ? punctuationPauses(text, PUNCT_V3) : breakSeconds(text) + punctuationPauses(text, { ellipsis: 0, sentence: 0.25, comma: 0.12 });
    return { words: words, speechSec: speech, pauseSec: pauses, totalSec: speech + pauses };
  }

  // Build the tagged script fitted to targetSec.
  // opts: {rate, model ('v4'|'v3'|'v2'), stripTashkeel}
  // Returns {tagged, speed (null for v4: no Speed setting), estSec, pauseSec, words, topic, tagsUsed, warnings[], wordDelta, model}
  function buildScript(text, targetSec, opts) {
    opts = opts || {};
    var rate = opts.rate || 2.4;
    var model = opts.model || 'v4';
    var src = opts.stripTashkeel ? stripDiacritics(text) : String(text);
    var segs = segmentText(src);
    var words = countWords(src);
    var warnings = [];

    if (!words || !targetSec) {
      return { tagged: src, speed: model === 'v4' ? null : 1, estSec: 0, pauseSec: 0, words: words, topic: detectTopic(src), tagsUsed: [], warnings: ['no-input'], wordDelta: 0, model: model };
    }

    // pause floor & ceiling
    var nSeg = segs.length;
    var nPara = segs.filter(function (s) { return s.paraEnd; }).length;
    var minPause = nSeg * 0.15 + nPara * 0.3;
    var maxPause = Math.min(targetSec * 0.35, nSeg * 0.9 + nPara * 1.2);

    // pick speed and pause budget.
    // v4 has NO Speed slider (per ElevenLabs docs), so fitting uses pauses + word count only.
    var speed = model === 'v4' ? null : 1, pauseBudget, wordDelta = 0;
    var speechAt1 = words / rate;
    var needed = targetSec - speechAt1;
    if (model === 'v4') {
      if (needed >= minPause && needed <= maxPause) {
        pauseBudget = needed;
      } else if (needed < minPause) {
        pauseBudget = minPause;
        wordDelta = Math.round(rate * (targetSec - minPause)) - words;
        warnings.push('too-long');
      } else {
        pauseBudget = maxPause;
        wordDelta = Math.round(rate * (targetSec - maxPause)) - words;
        warnings.push('too-short');
      }
    } else if (needed >= minPause && needed <= maxPause) {
      speed = 1; pauseBudget = needed;
    } else if (needed < minPause) {
      speed = words / (rate * (targetSec - minPause));
      if (speed > 1.2) {
        speed = 1.2;
        var fitWords = Math.round(rate * 1.2 * (targetSec - minPause));
        wordDelta = fitWords - words;
        warnings.push('too-long');
      }
      pauseBudget = minPause;
    } else {
      speed = words / (rate * (targetSec - maxPause));
      if (speed < 0.7) {
        speed = 0.7;
        var fitWords2 = Math.round(rate * 0.7 * (targetSec - maxPause));
        wordDelta = fitWords2 - words;
        warnings.push('too-short');
      }
      pauseBudget = Math.min(targetSec - words / (rate * speed), maxPause);
    }
    if (speed != null) speed = clamp(speed, 0.7, 1.2);

    // score boundaries: weight = importance; each v4/v3 '…' costs 0.6s, v2 break 0.5s unit
    var topic = detectTopic(src);
    var unit = (model === 'v4' || model === 'v3') ? 0.6 : 0.5;
    var boundaries = [];
    segs.forEach(function (s, i) {
      var w = 1;
      if (s.paraEnd) w = 3;
      if (/[؟?…]$/.test(s.text)) w = Math.max(w, 2);
      if (/(فجأة|المفاجأة|لكن |غير أن|الحقيقة)/.test(s.text)) w = Math.max(w, 2);
      boundaries.push({ seg: i, w: w, units: 0 });
    });
    boundaries.pop(); // no pause needed after the very last sentence

    // base pause already exists via punctuation (0.25s per sentence); budget is for EXTRA pauses
    var basePauses = nSeg * 0.25 + (src.match(/[،,;؛:]/g) || []).length * 0.12 + (src.match(/…/g) || []).length * 0.6;
    var extraBudget = clamp(pauseBudget - basePauses, 0, maxPause);
    var totalUnits = Math.floor(extraBudget / unit);
    // assign units by weight order, round-robin, max 3 units per boundary
    boundaries.sort(function (a, b) { return b.w - a.w; });
    var guard = 0;
    while (totalUnits > 0 && boundaries.length && guard < 500) {
      var gaveAny = false;
      for (var bi = 0; bi < boundaries.length && totalUnits > 0; bi++) {
        var cap = (model === 'v4' || model === 'v3') ? 2 : 3;
        if (boundaries[bi].units < cap) { boundaries[bi].units++; totalUnits--; gaveAny = true; }
      }
      if (!gaveAny) break;
      guard++;
    }

    // assemble tagged text
    var tagsUsed = {};
    var out = [];
    var lastTagWordsAgo = 999;
    segs.forEach(function (s, i) {
      var line = s.text;
      var segWords = countWords(line);
      // emotion tag (v4/v3 only), at most every ~15 words
      if ((model === 'v4' || model === 'v3') && lastTagWordsAgo >= 15 && !(i === 0)) {
        for (var ci = 0; ci < CUES.length; ci++) {
          var cue = CUES[ci];
          var hit = cue.words.some(function (w) { return line.indexOf(w) >= 0; });
          if (hit) { line = cue.tag + ' ' + line; tagsUsed[cue.tag] = 1; lastTagWordsAgo = 0; break; }
        }
      }
      lastTagWordsAgo += segWords;
      // pause after sentence
      var b = boundaries.find(function (x) { return x.seg === i; });
      if (b && b.units > 0) {
        if (model === 'v4' || model === 'v3') {
          line = line.replace(/\s*$/, '');
          if (!/[.!?؟…]$/.test(line)) line += '.';
          line += ' ' + new Array(b.units + 1).join('… ');
          line = line.replace(/…\s*$/, '…');
        } else {
          var secs = (b.units * 0.5);
          line += ' <break time="' + (Math.round(secs * 2) / 2) + 's" />';
        }
      }
      out.push(line);
    });

    // join: paragraph breaks as blank lines
    var tagged = '';
    segs.forEach(function (s, i) {
      tagged += out[i] + (s.paraEnd ? '\n\n' : '\n');
    });
    tagged = tagged.trim();

    // style prefix (v4/v3 only); v4 uses descriptive tags per the official prompting guide
    if (model === 'v4') {
      var styleTags = topic.tagsV4 || topic.tags;
      tagged = styleTags.join(' ') + ' ' + tagged;
      styleTags.forEach(function (tg) { tagsUsed[tg] = 1; });
    } else if (model === 'v3') {
      tagged = topic.tags.join(' ') + ' ' + tagged;
      topic.tags.forEach(function (tg) { tagsUsed[tg] = 1; });
    }

    // final estimate; v3/v2 get one corrective pass on speed, v4 has none
    var est = estimateSeconds(tagged, rate, speed || 1, model);
    var pausesActual = est.pauseSec;
    if (speed != null) {
      var speed2 = clamp(words / (rate * Math.max(1, targetSec - pausesActual)), 0.7, 1.2);
      if (Math.abs(speed2 - speed) > 0.03 && warnings.indexOf('too-long') < 0 && warnings.indexOf('too-short') < 0) speed = speed2;
      est = estimateSeconds(tagged, rate, speed, model);
      pausesActual = est.pauseSec;
    }

    return {
      tagged: tagged,
      speed: speed == null ? null : Math.round(speed * 100) / 100,
      estSec: est.totalSec,
      pauseSec: pausesActual,
      words: words,
      topic: topic,
      tagsUsed: Object.keys(tagsUsed),
      warnings: warnings,
      wordDelta: wordDelta,
      model: model
    };
  }

  // ---------- Gemini AI mode (pure helpers; network lives in app.js) ----------

  // free-tier text models, tried in order (per ai.google.dev/gemini-api/docs/pricing)
  var GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

  function normalizeWords(text) {
    var t = String(text)
      .replace(BREAK_TAG, ' ')
      .replace(TAG_RE, ' ')
      .replace(AR_DIACRITICS, '')
      .replace(/…/g, ' ')
      .replace(/<[^>]*>/g, ' ')
      .toLowerCase();
    return t.split(/\s+/)
      .map(function (w) { return w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); })
      .filter(function (w) { return /[\p{L}\p{N}]/u.test(w); });
  }

  // every original word must survive, unchanged and in order, after tags/ellipses are ignored
  function wordsPreserved(orig, tagged) {
    var a = normalizeWords(orig), b = normalizeWords(tagged);
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function cleanGeminiScript(raw) {
    var t = String(raw || '').trim();
    t = t.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();
    return t;
  }

  // system + user prompt for the Gemini Interactions API
  function buildGeminiPrompt(text, targetSec, opts) {
    opts = opts || {};
    var rate = opts.rate || 2.4;
    var sys = [
      'You are an expert script preparer for the ElevenLabs text-to-speech model "Eleven v4".',
      'Eleven v4 rules (from the official ElevenLabs docs):',
      '- Eleven v4 has NO Speed setting and does NOT support SSML break tags. Never output "<break".',
      '- Start the script with ONE descriptive style tag in square brackets, e.g. [calm, curious narration] or [serious, measured narration], chosen from the topic and mood of the text.',
      '- Add short audio/emotion tags in square brackets (e.g. [whispers], [curious], [sighs], [excited]) only where the content clearly calls for them, at most one every two or three sentences.',
      '- Pauses come ONLY from ellipses (…) and punctuation. Distribute … so the total spoken duration matches the target.',
      '- NEVER change, delete, add, reorder, translate or reword any word of the text. Keep the Arabic text and its diacritics exactly as given.',
      '- Output ONLY the tagged script: no explanations, no markdown fences, no title.'
    ].join('\n');
    var user = 'المدة المستهدفة: ' + Math.round(targetSec) + ' ثانية (' + formatDuration(targetSec) + '). سرعة صوت المستخدم التقريبية: ' + rate.toFixed(2) + ' كلمة/ثانية، والوقفة «…» ≈ 0.6 ثانية.\nوزّع الوقفات لتطابق المدة قدر الإمكان، وإن تعذّر ذلك فضع الوقفات الطبيعية فقط.\n\nالنص:\n' + text;
    return { systemInstruction: sys, userPrompt: user, models: GEMINI_MODELS.slice() };
  }

  // re-estimate after the user edits the output
  function refit(taggedText, targetSec, rate, model) {
    var words = countWords(taggedText);
    var est = estimateSeconds(taggedText, rate, 1, model);
    if (model === 'v4') {
      // no Speed setting in v4: report the estimate and whether it is off target
      return { speed: null, estSec: est.totalSec, pauseSec: est.pauseSec, words: words,
               clamped: Math.abs(est.totalSec - targetSec) > 3 };
    }
    var speed = clamp(words / (rate * Math.max(1, targetSec - est.pauseSec)), 0.7, 1.2);
    var final_ = estimateSeconds(taggedText, rate, speed, model);
    return { speed: Math.round(speed * 100) / 100, estSec: final_.totalSec, pauseSec: est.pauseSec, words: words,
             clamped: Math.abs(words / (rate * Math.max(1, targetSec - est.pauseSec))) > 1.2 || (words / (rate * Math.max(1, targetSec - est.pauseSec))) < 0.7 };
  }

  return {
    countWords: countWords,
    stripDiacritics: stripDiacritics,
    latinTokens: latinTokens,
    breakSeconds: breakSeconds,
    punctuationPauses: punctuationPauses,
    parseDuration: parseDuration,
    formatDuration: formatDuration,
    estimateSeconds: estimateSeconds,
    detectTopic: detectTopic,
    segmentText: segmentText,
    buildScript: buildScript,
    refit: refit,
    GEMINI_MODELS: GEMINI_MODELS,
    normalizeWords: normalizeWords,
    wordsPreserved: wordsPreserved,
    cleanGeminiScript: cleanGeminiScript,
    buildGeminiPrompt: buildGeminiPrompt
  };
});
