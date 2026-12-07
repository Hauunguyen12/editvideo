# Local performance changes

The application remains Next.js on loopback with a browser UI, SQLite and FFmpeg.

- Timeline mounts clips within the horizontal viewport plus 240 px overscan. Selected and dragged clips remain mounted. Marquee selection uses logical clip positions rather than DOM membership. Clip blocks subscribe only to their asset, FPS, lock and selection state; clipboard-only changes do not refresh the editor.
- The server shares a two-slot media scheduler across routes. At most one export runs. Probe/thumbnail work has priority over queued exports and background work. New waveform/proxy jobs wait during preview playback or an active export; existing jobs finish normally. Preview leases expire after seven seconds if a tab disappears. Queued exports can be cancelled without starting FFmpeg.
- Completed proxy cache defaults to 2048 MiB, configurable through `VIBE_PROXY_CACHE_MB`. On cache use/publication, least-recently-used generated proxies are evicted to meet the budget. Recent proxies are pinned for five minutes; insufficient space produces a source-preview fallback. Original media, thumbnails and exports are excluded. Abandoned proxy temporary files older than seven days are removed during pruning.
- Deep source trims use input seeking with two seconds of preroll and retain precise output filters. Encoder/quality settings remain unchanged. Internal `seekInputs: false` provides a reference path for verification.
- Production builds record a content fingerprint and BUILD_ID. The launcher rebuilds stale output before starting a stopped server. A running editor can report source/build mismatch; running sessions are not terminated automatically.

## Export measurement

Synthetic 95-second, 320×180, 30 FPS H.264/AAC source; three trimmed segments near second 82 at speeds 1, 0.75 and 1.4; 1080×1920 output. Median of three local renders:

| Reference | Input seeking | Result |
|---|---|---|
| 2210.54 ms | 1350.78 ms | 1.64× throughput; 38.9% less elapsed time |

Decoded video **and** audio frame hashes were identical. This measures this specific synthetic workload, not a promised speedup for every project. Clips near the source beginning receive little or no benefit.

Reproduce with `npx tsx tests/export-benchmark.ts --baseline`, then `npx tsx tests/export-benchmark.ts`. Artifacts and measurements stay under `storage/test/export-benchmark/`.

Additional render comparison covers 24/60 FPS sources, altered playback speeds, transitions, Vietnamese text, narration, layered/free-placement timelines and nonzero source timestamps. Run `npx tsx tests/seek-render-smoke.ts`.

## Real project: H.264 / 1080 portrait

Measured on 26 October 2026: i7-11800H, 16 logical cores, 31.8 GiB RAM, RTX 3050 Ti Laptop 4 GiB. Original source: H.264, 720×1280, 30 FPS. Outputs were validated as H.264, 1080×1920, with expected duration/frame counts. Three runs per configuration, original project and source unchanged:

| Workload | Video duration | CPU median | NVENC median |
|---|---:|---:|---:|
| Existing project: one video and one text layer | 20.00 s | 45.45 s | 26.99 s |
| Separate sample: 12 base clips, transitions, one overlay and text | 28.17 s | 184.08 s | 86.05 s |

The CPU row used about 95.5% whole-machine CPU on the existing project; the NVENC row averaged about 55.2%. Presets retain the app's existing settings: libx264 veryfast/CRF 20 versus NVENC p4/CQ 20. These are not equal-quality encodes; file sizes also differ. Other applications and OS caching affect timings. Per-run values and resource samples are in `storage/benchmarks/2026-10-26T07-49-54-097Z-18070e6c/report.json`; the same directory contains the Markdown summary.

Two bugs exposed by these real workloads were fixed: 64×64 encoder probes could falsely reject NVENC on this device (now probe 320×180), and a near-zero padding duration could be emitted in scientific notation, rejected by FFmpeg (now a fixed decimal duration).

The new **Bảng hiệu năng** panel shows live preview update rate, UI p95, decoder frame counters, machine CPU/RAM and NVIDIA GPU readings, plus the latest export matrix. It only polls while open. A benchmark can be started/cancelled in the panel without modifying the current project; temporary renders are removed.

Interactive browser checks verified the panel, preview playback and simultaneous export. Automated browser control and page visibility disturbed FPS samples, so no controlled native-browser FPS claim is made. Raw diagnostic snapshots and their limitations are saved under `storage/benchmark-ui-check/preview-observations.json`. A separate Auto export was confirmed by ffprobe to use `h264_nvenc` at 1080×1920. API smoke checks cover single-job exclusion, stale-cancel protection, cancellation, complete reports and preservation of the stored project.
