# Synthetic save benchmark

Baseline dbc2175e8eb9fb70c3ccd45506f11cb0e121546b. Run from this checkout with Python Playwright installed, baseline available in git and CHROMIUM set to the browser executable. Run python benchmarks/save.py. The checked-in save.jsonl is the original output.

Chromium 158 headless, fresh context per click, fixture token, no remembered credentials. Local routes only, GitHub fetch simulated with a 50 ms timer per request and a 64 KiB padding field. Confirm zero for the default exam, click Study Atlas save. Alternate AB then BA. old=true uses git show. put is ms from captured button click to successful mock PUT response creation after conditional SHA check and decoding. ui is ms to observed confirmation. No real network, preflight or GitHub commit timing. Both variants make five GETs and one PUT. Independent privacy and legacy checks overlap twice. Failures abort the script.

|variant|n|mean ms|median ms|nearest-rank p95 ms|UI mean ms|bytes|extra call runs|
|---|---|---|---|---|---|---|---|
|old|20|324.27|322.2|336.8|324.7|67252|0|
|new|20|228.39|222.05|245.4|228.87|67252|0|
