# Success rule of the hypothesis debt method (Page 4.6)

Fixed on 2026-12-30, at the request of Raphael, before any 21-day result measured with the current entry and exit
rule (protocol v1.2) exists. The first ones are due after the New York close of 2026-12-31. The Git history of this
file proves the date. Any later change starts a new rule, with its own date, on trades scored after it.

**Question.** Is Page's probability of a win more accurate than the probability the same model gives when asked directly?

**Prediction compared.** `p_gain` (Page) and `p_verbal` (direct answer), exactly as logged when the trade was scored.
They are never recomputed afterwards, even when the calibration changes.

**Outcome.** 1 if `net21 > 0`, else 0: the stock beats the Russell 2000 (IWM) over 21 trading days by more than 0.6
points of costs, with the prices of protocol v1.2.

**Main measure.** Brier score, the mean of (probability - outcome)^2. Lower is better.

**Success.** On the sample below, the Brier score of `p_gain` minus that of `p_verbal` is negative and its 95% interval
excludes zero. Interval: 2,000 bootstrap draws of whole companies (all trades of a company together), seed 7,
percentiles 2.5 and 97.5.

**Sample.** The first 2,000 eligible trades to get a result, in the order of `dette_issues.jsonl`. Eligible:
- scored with the current method: prompts `4cacd379b7e3b286`, narrator and direct answer by `claude-opus-5-5`,
  verifier `claude-sonnet-5-5`, 3 draws per ending, medium effort, no fallback model;
- decided after the narrator's training cut-off;
- not among the 69 trades whose provisional 21-day result (protocol v1.1) was already known on 2026-12-24.

**One look.** The verdict is computed once, on those 2,000 trades. No verdict before, and no extension of the sample
after. If the interval includes zero, the gain is not proven, and that is what gets reported.

**Reported next to it, without changing the verdict.** AUROC of both, calibration error, and the same comparison on all
trades.

**Known before this rule was written.** The 69 provisional results above, now excluded, and some 5-day returns, shown in
the app. Trades scored up to today are in the sample when their 21-day result was still unknown.
