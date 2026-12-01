import requests, json
s = requests.Session(); s.headers.update({"User-Agent": "InsiderIA research tool"})
r = s.get("https://fc.yahoo.com", timeout=15); print("fc", r.status_code, list(s.cookies.keys()))
r = s.get("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=15); print("crumb", r.status_code, r.text[:60])
c = r.text.strip()
r = s.get("https://query2.finance.yahoo.com/v10/finance/quoteSummary/NPCE", params={"modules": "assetProfile", "crumb": c}, timeout=20); print("qs", r.status_code, r.text[:400])
q = 'SELECT ?t ?coord ?hqLabel WHERE { ?c p:P414 ?x . ?x pq:P249 ?t . VALUES ?t { "NPCE" "DGICA" "HOS" "BH" "GNL" } ?c wdt:P159 ?hq . ?hq wdt:P625 ?coord . SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }'
r = requests.get("https://query.wikidata.org/sparql", params={"query": q, "format": "json"}, headers={"User-Agent": "InsiderIA research tool"}, timeout=60)
print("wd", r.status_code, [(b["t"]["value"], b["hqLabel"]["value"], b["coord"]["value"]) for b in r.json()["results"]["bindings"]] if r.ok else r.text[:200])
r = requests.get("https://data.sec.gov/submissions/CIK0001614806.json", headers={"User-Agent": "InsiderIA research tool"}, timeout=20); print("sec", r.status_code)
