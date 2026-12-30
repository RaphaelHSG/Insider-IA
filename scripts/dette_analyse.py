"""Analysis for the « dette d'hypothèses » paper. Standard library only.

    python scripts/dette_analyse.py                      # metrics on resolved trades -> data/research/dette_analyse/
    python scripts/dette_analyse.py export-annotation    # 100 random stories, one row per claim, for human F/H labels
    python scripts/dette_analyse.py kappa FILE.csv       # Cohen's kappa between the human labels and the verifier

Metrics, for p_verbal (baseline) and p_gain (method): AUROC, Brier score, ECE (10 equal-width bins), 95% bootstrap
intervals (2,000 resamples of trades), the paired difference p_gain - p_verbal, and a reliability curve (CSV + SVG).
Only the first evaluation of each trade counts. About 2,000 resolved trades are needed before drawing a conclusion
in finance: the report says so while the sample is smaller."""
import csv
import json
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from insider.dette import LOG, current_issues, read_jsonl  # noqa: E402

OUT = os.path.join(ROOT, "data", "research", "dette_analyse")
MIN_CONCLUSION = 2000
B = 2000


def auroc(p, y):
    """Mann-Whitney form, ties counted half."""
    pos = [a for a, t in zip(p, y) if t == 1]
    neg = [a for a, t in zip(p, y) if t == 0]
    if not pos or not neg:
        return None
    allv = sorted((v, i) for i, v in enumerate(p))
    ranks = [0.0] * len(p)
    i = 0
    while i < len(allv):
        j = i
        while j + 1 < len(allv) and allv[j + 1][0] == allv[i][0]:
            j += 1
        for k in range(i, j + 1):
            ranks[allv[k][1]] = (i + j) / 2 + 1
        i = j + 1
    rpos = sum(r for r, t in zip(ranks, y) if t == 1)
    return (rpos - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg))


def brier(p, y):
    return sum((a - t) ** 2 for a, t in zip(p, y)) / len(p)


def bins(p, y, k=10):
    out = []
    for b in range(k):
        lo, hi = b / k, (b + 1) / k
        idx = [i for i, a in enumerate(p) if lo <= a < hi or (b == k - 1 and a == 1.0)]
        if idx:
            out.append({"bin": f"{lo:.1f}-{hi:.1f}", "n": len(idx), "p_moyen": sum(p[i] for i in idx) / len(idx),
                        "taux_reel": sum(y[i] for i in idx) / len(idx)})
    return out


def ece(p, y, k=10):
    return sum(b["n"] / len(p) * abs(b["p_moyen"] - b["taux_reel"]) for b in bins(p, y, k))


METRICS = {"auroc": auroc, "brier": brier, "ece": ece}


def boot_ci(p, y, f, rng, b=B):
    n, vals = len(p), []
    for _ in range(b):
        idx = [rng.randrange(n) for _ in range(n)]
        v = f([p[i] for i in idx], [y[i] for i in idx])
        if v is not None:
            vals.append(v)
    vals.sort()
    return [vals[int(0.025 * len(vals))], vals[int(0.975 * len(vals)) - 1]] if vals else None


def boot_diff(pa, pb, y, f, rng, b=B):
    """CI of f(pa) - f(pb), resampling the same trades for both (paired)."""
    n, vals = len(y), []
    for _ in range(b):
        idx = [rng.randrange(n) for _ in range(n)]
        yy = [y[i] for i in idx]
        va, vb = f([pa[i] for i in idx], yy), f([pb[i] for i in idx], yy)
        if va is not None and vb is not None:
            vals.append(va - vb)
    vals.sort()
    return [vals[int(0.025 * len(vals))], vals[int(0.975 * len(vals)) - 1]] if vals else None


def method_key(r):
    """What produced the prediction. Trades scored with another prompt or model are another method."""
    return [r["hash_prompts"], r["modele_narrateur"], r["modele_verificateur"], r["modele_verbal"], r["N"],
            sorted(set(r["efforts"].values())), bool(r["fallback_utilise"])]


def load_resolved():
    first = {}
    for r in read_jsonl(LOG):
        first.setdefault(r["trade_id"], r)
    rows = []
    for i in current_issues():
        r = first.get(i["trade_id"])
        if r and i.get("issue") in (0, 1):
            rows.append({"trade_id": i["trade_id"], "date": r["decision_date"], "y": i["issue"],
                         "p_gain": r["sortie"]["p_gain"], "p_verbal": r["sortie"]["p_verbal"],
                         "ecart": r["sortie"]["ecart_dette"], "apres_coupure": r.get("apres_coupure"),
                         "calib": r["calibration"]["version"], "actif": r["actif"], "methode": method_key(r)})
    return rows


def svg_reliability(curves, path):
    W, H, M = 420, 420, 40
    X = lambda v: M + v * (W - 2 * M)
    Y = lambda v: H - M - v * (H - 2 * M)
    col = {"p_verbal": "#E8835F", "p_gain": "#5FC9D8"}
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" font-family="sans-serif" font-size="11">',
         f'<rect width="{W}" height="{H}" fill="white"/>',
         f'<line x1="{X(0)}" y1="{Y(0)}" x2="{X(1)}" y2="{Y(1)}" stroke="#bbb" stroke-dasharray="4 4"/>',
         f'<line x1="{X(0)}" y1="{Y(0)}" x2="{X(1)}" y2="{Y(0)}" stroke="#333"/><line x1="{X(0)}" y1="{Y(0)}" x2="{X(0)}" y2="{Y(1)}" stroke="#333"/>',
         f'<text x="{W / 2}" y="{H - 8}" text-anchor="middle">Predicted probability</text>',
         f'<text x="12" y="{H / 2}" transform="rotate(-90 12 {H / 2})" text-anchor="middle">Observed win rate</text>']
    for t in (0, .5, 1):
        s.append(f'<text x="{X(t)}" y="{Y(0) + 14}" text-anchor="middle">{t}</text><text x="{X(0) - 6}" y="{Y(t) + 4}" text-anchor="end">{t}</text>')
    for li, (name, bs) in enumerate(curves.items()):
        pts = " ".join(f"{X(b['p_moyen']):.1f},{Y(b['taux_reel']):.1f}" for b in bs)
        s.append(f'<polyline points="{pts}" fill="none" stroke="{col[name]}" stroke-width="2"/>')
        for b in bs:
            s.append(f'<circle cx="{X(b["p_moyen"]):.1f}" cy="{Y(b["taux_reel"]):.1f}" r="{2 + min(6, b["n"] ** .5 / 3):.1f}" fill="{col[name]}"/>')
        s.append(f'<rect x="{M + 10}" y="{M + li * 16 - 8}" width="10" height="10" fill="{col[name]}"/><text x="{M + 26}" y="{M + li * 16 + 1}">{name}</text>')
    s.append("</svg>")
    open(path, "w").write("\n".join(s))


def analyse(paper_only=True, seed=7):
    rows = load_resolved()
    if paper_only:  # the paper keeps only trades decided after the narrator's declared training cut-off
        rows = [r for r in rows if r["apres_coupure"]]
    os.makedirs(OUT, exist_ok=True)
    rng = random.Random(seed)
    y = [r["y"] for r in rows]
    rep = {"n": len(rows), "taux_de_gain": (sum(y) / len(y)) if y else None, "seed": seed, "bootstrap": B,
           "conclusion_possible": len(rows) >= MIN_CONCLUSION,
           "avertissement": None if len(rows) >= MIN_CONCLUSION else
           f"Only {len(rows)} resolved trades: about {MIN_CONCLUSION} are needed before any conclusion. Descriptive only.",
           "methodes": {}, "difference_p_gain_moins_p_verbal": {}}
    if len(rows) < 10 or len(set(y)) < 2:
        rep["avertissement"] = f"Only {len(rows)} resolved trades (both outcomes needed): nothing computed yet."
        json.dump(rep, open(os.path.join(OUT, "rapport.json"), "w"), ensure_ascii=False, indent=1)
        return rep
    curves = {}
    for name in ("p_verbal", "p_gain"):
        p = [r[name] for r in rows]
        m = {}
        for k, f in METRICS.items():
            m[k] = {"valeur": f(p, y), "ic95": boot_ci(p, y, f, rng)}
        curves[name] = bins(p, y)
        m["fiabilite"] = curves[name]
        rep["methodes"][name] = m
    for k, f in METRICS.items():
        pa, pb = [r["p_gain"] for r in rows], [r["p_verbal"] for r in rows]
        va, vb = f(pa, y), f(pb, y)
        rep["difference_p_gain_moins_p_verbal"][k] = {"valeur": None if va is None or vb is None else va - vb,
                                                      "ic95": boot_diff(pa, pb, y, f, rng)}
    with open(os.path.join(OUT, "fiabilite.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["methode", "bin", "n", "p_moyen", "taux_reel"])
        for name, bs in curves.items():
            for b in bs:
                w.writerow([name, b["bin"], b["n"], round(b["p_moyen"], 4), round(b["taux_reel"], 4)])
    svg_reliability(curves, os.path.join(OUT, "fiabilite.svg"))
    json.dump(rep, open(os.path.join(OUT, "rapport.json"), "w"), ensure_ascii=False, indent=1)
    return rep


def export_annotation(n=100, seed=11, path=None):
    """n random stories from the log, one CSV row per claim. The human fills 'type_humain' (F or H) reading the
    dossier, without seeing the verifier's column if possible (hide it in the spreadsheet)."""
    path = path or os.path.join(OUT, "annotation_100_recits.csv")
    stories = [(r["trade_id"], r["dossier"], s) for r in read_jsonl(LOG) for s in r["recits"]]
    rng = random.Random(seed)
    pick = rng.sample(stories, min(n, len(stories)))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["id_recit", "trade_id", "recit_neutralise", "dossier_json", "affirmation", "type_verificateur", "type_humain"])
        for j, (tid, dos, s) in enumerate(pick):
            for c in s["affirmations"]:
                w.writerow([f"R{j:03d}", tid, s["recit_neutralise"], json.dumps(dos, ensure_ascii=False), c["texte"], c["type"], ""])
    return path


def kappa(path):
    a, b = [], []
    for row in csv.DictReader(open(path, encoding="utf-8")):
        h = (row.get("type_humain") or "").strip().upper()
        if h in ("F", "H"):
            a.append(h)
            b.append(row["type_verificateur"])
    return cohen_kappa(a, b), len(a)


def cohen_kappa(a, b):
    n = len(a)
    if not n:
        return None
    po = sum(1 for x, y in zip(a, b) if x == y) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in ("F", "H"))
    return 1.0 if pe == 1 else (po - pe) / (1 - pe)


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["export-annotation"]:
        print(export_annotation())
    elif args[:1] == ["kappa"] and len(args) == 2:
        k, n = kappa(args[1])
        print(f"Cohen's kappa = {k if k is None else round(k, 3)} on {n} annotated claims")
    else:
        r = analyse(paper_only="--tous" not in args)
        print(json.dumps({k: r[k] for k in ("n", "avertissement")}, ensure_ascii=False))
        for name, m in r["methodes"].items():
            print(name, {k: (round(v["valeur"], 4) if v["valeur"] is not None else None) for k, v in m.items() if k != "fiabilite"})
