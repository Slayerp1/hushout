# Benchmarks

Reproduce with `npm run build && node scripts/bench.mjs`. All data is synthetic. Medians of 3–7 runs; numbers depend on the machine, so
compare runs on the same machine.

Measured 2026-12-07 on Windows 11, Node 26.14, x64 laptop:

| Benchmark | median ms |
|---|---:|
| redact 10 KB log, 0 known secrets | 0.11 |
| redact 100 KB log, 0 known secrets | 0.94 |
| redact 1024 KB log, 0 known secrets | 8.5 |
| redact 10 KB log, 20 known secrets | 0.16 |
| redact 100 KB log, 20 known secrets | 1.3 |
| redact 1024 KB log, 20 known secrets | 13 |
| redact 10 KB log, 200 known secrets | 0.65 |
| redact 100 KB log, 200 known secrets | 5.4 |
| redact 1024 KB log, 200 known secrets | 54 |
| redact 1 MB crafted worst case (jwt-like run) | 17 |
| hook process end to end, 1 KB output | 80 |
| hook process end to end, 100 KB output | 82 |
| hook process end to end, 1024 KB output | 98 |
| scan 20 transcripts (10 MB total) | 614 |

**Reading the numbers**

- The hook's cost is dominated by starting Node (~75 ms); redaction itself adds little.
- Time grows linearly with output size and with the number of known secrets (each known value has up to 7 forms to look for).
- **Worst case:** before 0.2.0, three rules were quadratic on crafted input: 100 KB of `eyJ-eyJ-…` took ~7.3 s, and roughly 250 KB would
  have exceeded the 30 s hook timeout (which lets the original output through). Since 0.2.0, the slowest known crafted input
  (`TOKEN=TOKEN=…`) takes ~0.7 s per MB, and `test/adversarial.test.ts` checks seven such inputs at 512 KB each.
