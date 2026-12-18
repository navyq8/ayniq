/*
 * Ayn IQ v3 — event evaluation, independent of the UI and detector.
 *
 * AynEval.score(truth, alerts, gaps, duration) uses seconds on ONE source
 * timeline. Score independent recordings separately. Each truth or alert is
 * {type: 'enter'|'placed', t: number}. Gaps are {start, end}, half-open.
 * Other fields are ignored. No mutation, persistence, network or video access.
 *
 * Precision and F1 penalize duplicates. System recall includes time offline.
 * Observed recall excludes truths during a gap. Undefined rates return null.
 * Intervals are two-sided Wilson 95% bounds on event recall, descriptive only
 * when events cluster by person, recording or camera. No true-negative count
 * is assumed for a continuous stream.
 */
(function (root) {
  'use strict';

  const early = 0.2;
  const late = Object.freeze({enter: 2, placed: 4});
  const epsilon = 1e-9; // Inclusive limits despite decimal time rounding.
  const ratio = (a, b) => b ? a / b : null;
  const order = (a,b) => a.t - b.t || a.index - b.index;

  function wilson(k, n) {
    if (!n) return [null, null];
    const z = 1.959963984540054, p = k / n, zz = z * z;
    const centre = p + zz / (2*n), denom = 1 + zz / n;
    const radius = z * Math.sqrt((p*(1-p) + zz/(4*n)) / n);
    return [k === 0 ? 0 : Math.max(0, (centre - radius) / denom),
            k === n ? 1 : Math.min(1, (centre + radius) / denom)];
  }

  function normalizeGaps(gaps, duration) {
    if (!Array.isArray(gaps)) throw new TypeError('gaps must be an array');
    const spans = Array.from(gaps, (g, i) => {
      if (!g || !Number.isFinite(g.start) || !Number.isFinite(g.end) || g.start > g.end)
        throw new RangeError('Invalid interval in gaps[' + i + ']');
      return {start: Math.max(0, g.start), end: Math.min(duration, g.end)};
    }).filter(g => g.end > g.start).sort((a,b) => a.start - b.start);
    const merged = [];
    for (const g of spans) {
      const prev = merged[merged.length - 1];
      if (prev && g.start <= prev.end) prev.end = Math.max(prev.end, g.end);
      else merged.push(g);
    }
    return merged;
  }

  function annotate(events, name, gaps, duration) {
    if (!Array.isArray(events)) throw new TypeError(name + ' must be an array');
    const rows = Array.from(events, (e,index) => {
      if (!e || (e.type !== 'enter' && e.type !== 'placed'))
        throw new TypeError('Invalid type in ' + name + '[' + index + ']');
      if (!Number.isFinite(e.t) || e.t < 0 || e.t > duration)
        throw new RangeError('Invalid time in ' + name + '[' + index + ']');
      return {type:e.type, t:e.t, index};
    }).sort(order);
    let i = 0;
    for (const e of rows) {
      while (i < gaps.length && gaps[i].end <= e.t) i++;
      e.segment = i < gaps.length && gaps[i].start <= e.t ? -1 : i;
    }
    return rows;
  }

  function metrics(matched, missed, extra, monitored) {
    const tp = matched.length, fn = missed.length, fp = extra.length;
    const coverageMisses = missed.filter(e => e.reason === 'coverage').length;
    const duplicates = extra.filter(e => e.reason === 'duplicate').length;
    const offlineAlerts = extra.filter(e => e.reason === 'offline').length;
    const recall = ratio(tp, tp + fn), inView = tp + fn - coverageMisses;
    const [wilsonLow, wilsonHigh] = wilson(tp, tp + fn);
    const [observedWilsonLow, observedWilsonHigh] = wilson(tp, inView);
    const delays = matched.map(e => e.delay).sort((a,b) => a - b);
    return {
      truth:tp+fn, alerts:tp+fp, tp, fp, fn, duplicates, offlineAlerts,
      coverageMisses, detectorMisses:fn-coverageMisses,
      precision:ratio(tp, tp+fp), recall, systemRecall:recall,
      observedRecall:ratio(tp, inView), f1:ratio(2*tp, 2*tp+fp+fn),
      wilsonLow, wilsonHigh, observedWilsonLow, observedWilsonHigh,
      falseAlertsPerHour:ratio(fp * 3600, monitored),
      duplicatesPerEvent:ratio(duplicates, tp+fn),
      delayP95Seconds:tp ? delays[Math.ceil(tp*.95)-1] : null
    };
  }

  function score(truth, alerts, gaps, duration) {
    if (!Number.isFinite(duration) || duration <= 0)
      throw new RangeError('duration must be a positive number of seconds');
    const merged = normalizeGaps(gaps, duration);
    const gapSeconds = Math.min(duration, merged.reduce((s,g) => s + (g.end - g.start), 0));
    const monitoredSeconds = duration - gapSeconds;
    const labels = annotate(truth, 'truth', merged, duration);
    const stream = annotate(alerts, 'alerts', merged, duration);
    const matches = [], missedTruth = [], unmatchedAlerts = [];
    const result = {
      duration, monitoredSeconds, gapSeconds, coverage:monitoredSeconds/duration,
      gaps:merged, matches, missedTruth, unmatchedAlerts
    };
    for (const type of Object.keys(late)) {
      const actual = labels.filter(e => e.type === type);
      const predicted = stream.filter(e => e.type === type);
      const matched = [], missed = [], extra = [];
      const miss = e => missed.push({type, truthIndex:e.index, t:e.t,
        reason:e.segment < 0 ? 'coverage' : 'detector'});
      let i = 0, lastMatch = null;
      // The windows are ordered and equal-width within each class, so matching
      // the earliest eligible truth to the earliest alert maximizes match count.
      // Never pair events across a restart, even if a gap was very short.
      for (const a of predicted) {
        if (a.segment < 0) {
          extra.push({type, alertIndex:a.index, t:a.t, reason:'offline'});
          continue;
        }
        while (i < actual.length && (actual[i].segment < a.segment ||
                 a.t - actual[i].t > late[type] + epsilon)) miss(actual[i++]);
        const e = actual[i];
        if (e && e.segment === a.segment && a.t - e.t >= -early - epsilon) {
          matched.push({type, truthIndex:e.index, alertIndex:a.index,
                        truthTime:e.t, alertTime:a.t, delay:a.t-e.t});
          lastMatch = e;
          i++;
        } else {
          const dup = lastMatch && lastMatch.segment === a.segment &&
            a.t - lastMatch.t <= late[type] + epsilon;
          extra.push({type, alertIndex:a.index, t:a.t,
                      reason:dup ? 'duplicate' : 'unmatched'});
        }
      }
      while (i < actual.length) miss(actual[i++]);
      result[type] = metrics(matched, missed, extra, monitoredSeconds);
      for (const m of matched) matches.push(m);
      for (const e of missed) missedTruth.push(e);
      for (const e of extra) unmatchedAlerts.push(e);
    }
    matches.sort((a,b) => a.truthTime-b.truthTime || a.truthIndex-b.truthIndex);
    missedTruth.sort((a,b) => a.t-b.t || a.truthIndex-b.truthIndex);
    unmatchedAlerts.sort((a,b) => a.t-b.t || a.alertIndex-b.alertIndex);
    result.overall = metrics(matches, missedTruth, unmatchedAlerts, monitoredSeconds);
    return result;
  }
  const api = Object.freeze({score});
  if (root) root.AynEval = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
