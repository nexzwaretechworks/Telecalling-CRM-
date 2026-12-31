# 06 · Performance report

31 December 2026 · `npm run test:performance` (`scripts/load-test.mjs`)

## Where and how it was measured

| | |
|---|---|
| Machine | The development PC: AMD Ryzen 5 7600X (6 cores, 12 threads), 31 GB RAM, Windows 11, PostgreSQL 18.6, Redis 5.0. **Not the Hostinger VPS.** A VPS with 2–4 vCPU will be slower; these figures do **not** demonstrate VPS capacity. |
| Copy under test | A throwaway database `nexzware_perf` with its own API and worker (port 4200, Redis database 8), `NODE_ENV=development`. Dropped after each run. Real data was never touched. |
| Data | Synthetic enquiries marked `PERF-`, numbers `+91 109…`, spread over the telecallers, one open follow-up for every fifth; grown 1,000 → 10,000 → 50,000 → 100,000. |
| Virtual users | One signed-in session each; 80% telecallers, 20% management (who see everything, so their dashboards are heavier). Each waits 0.5–1.5 s between actions. **That is far busier than a real telecaller**, who acts every 10–30 seconds: 250 virtual users here are closer to 2,500 people at work than to 250. |
| Action mix | Dashboard 20%, enquiry list 25%, search 15%, follow-ups today 15%, enquiry detail 15%, notifications 10% |
| Duration | 20 seconds per level. Stop rule: errors over 5% or P95 over 10 s (never reached). |

## Results (first complete run)

| Enquiries | Users | Requests | Req/s | Avg ms | P95 ms | P99 ms | Errors | DB conns (max) | API memory |
|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 1,000 | 10 | 197 | 9.5 | 16.7 | 78.6 | 197.6 | 0% | 24 | 252 MB |
| 1,000 | 25 | 491 | 23.3 | 10.7 | 75.1 | 86 | 0% | 16 | 285 MB |
| 1,000 | 50 | 993 | 47.1 | 14.2 | 21.1 | 183.6 | 0% | 20 | 285 MB |
| 1,000 | 100 | 1981 | 93.4 | 20 | 89.5 | 294.7 | 0% | 20 | 357 MB |
| 1,000 | 250 | 4818 | 229.3 | 42.1 | 362.8 | 665.5 | 0% | 16 | 390 MB |
| 10,000 | 10 | 196 | 9.3 | 9.2 | 37.9 | 43.6 | 0% | 20 | 218 MB |
| 10,000 | 25 | 505 | 24 | 11.1 | 28.7 | 88.9 | 0% | 16 | 272 MB |
| 10,000 | 50 | 983 | 46.4 | 15.4 | 33.4 | 181.9 | 0% | 16 | 283 MB |
| 10,000 | 100 | 1957 | 92.4 | 22.5 | 30.6 | 327.6 | 0% | 19 | 334 MB |
| 10,000 | 250 | 4822 | 228.7 | 50.2 | 366.7 | 793.9 | 0% | 16 | 512 MB |
| 50,000 | 10 | 194 | 9.3 | 19.6 | 80.4 | 93.6 | 0% | 20 | 268 MB |
| 50,000 | 25 | 490 | 23.2 | 22.4 | 74.2 | 139.3 | 0% | 20 | 293 MB |
| 50,000 | 50 | 981 | 46.4 | 25.3 | 52.9 | 226.3 | 0% | 16 | 287 MB |
| 50,000 | 100 | 1939 | 91.6 | 44 | 91.5 | 542.7 | 0% | 20 | 341 MB |
| 50,000 | 250 | 3102 | 144.4 | 655.9 | **1370.5** | 1529.9 | 0% | 20 | 659 MB |
| 1,00,000 | 10 | 191 | 9.1 | 35 | 99.8 | 141.6 | 0% | 16 | 255 MB |
| 1,00,000 | 25 | 490 | 23.1 | 32.4 | 92.4 | 163.2 | 0% | 20 | 291 MB |
| 1,00,000 | 50 | 949 | 45.6 | 50 | 170.8 | 424.3 | 0% | 16 | 304 MB |
| 1,00,000 | 100 | 1880 | 88.9 | 80.9 | 284.9 | 779.3 | 0% | 16 | 414 MB |
| 1,00,000 | 250 | 2709 | 124.5 | 893.2 | **1861.4** | 2010.3 | 0% | 21 | 579 MB |

| Enquiries | Users | dashboard P95 | list P95 | search P95 | follow-ups P95 | detail P95 | notifications P95 |
|--:|--:|--:|--:|--:|--:|--:|--:|
| 1,000 | 100 | 22.9 | 249.6 | 249.7 | 282.4 | 14.9 | 11.8 |
| 1,000 | 250 | 660 | 543.7 | 45.1 | 620.9 | 28.9 | 510.3 |
| 10,000 | 100 | 327.6 | 22.8 | 247.6 | 18.8 | 297.6 | 11 |
| 10,000 | 250 | 793.9 | 559 | 46.4 | 44.4 | 716.4 | 373.4 |
| 50,000 | 100 | 91.5 | 375.6 | 378.6 | 39.2 | 510.4 | 18.2 |
| 50,000 | 250 | 1522.7 | 1370.5 | 1382.1 | 1448.8 | 1354.8 | 891.6 |
| 1,00,000 | 100 | 179.6 | 122.7 | 735.5 | 759 | 153.6 | 272.9 |
| 1,00,000 | 250 | 2010.3 | 1799 | 1826.4 | 1826.6 | 1908.4 | 828.2 |

## Repeat runs

| Run | 100,000 enquiries, 100 users P95 | 250 users P95 |
|---|--:|--:|
| First complete run | 285 ms | 1,861 ms |
| Database pool raised from 15 to 40 | 1,015 ms (just after loading 100,000 rows) | 1,997 ms |
| Repeat, default pool | 349 ms and 615 ms (two runs) | 1,809–2,469 ms |

## What the numbers show

- **No errors at any level**: 0% errors and no rate-limit refusals in every run, up to 250 users on 100,000 enquiries. No data loss and no duplicate records were seen (the integration tests cover concurrency separately: double clicks, five workers on one reminder, payment idempotency).
- **The P95 target (under 500 ms) is met** for every dataset size up to 50 users, and up to 100 users with 50,000 enquiries or fewer.
- **It is borderline at 100,000 enquiries with 100 users** (285–615 ms across runs) and **missed at 250 users from 50,000 enquiries up** (1.4–2.5 s P95).
- **The bottleneck is the single API process, not the database.** At 250 users PostgreSQL averaged only 6–7 busy connections out of 15, and a bigger pool made no difference. Every endpoint, even the trivial notifications list, slowed by the same amount, which is queueing in one Node.js process (about 115–230 requests a second). A tick profile showed the time spread over Prisma result mapping, the PostgreSQL protocol parser and the request pipeline, with no single hot spot.
- **Database size**: 84 MB with 100,000 enquiries and 20,000 follow-ups. Indexes, including trigram indexes for search, were already in place.
- **Background jobs under load**: 30 follow-ups due at the same moment, with 100,000 enquiries in the database: **30 of 30 reminders delivered, 0.79–0.84 s late on average, 0.92 s at worst** (three runs).

## Against the proposed launch targets

| Target | Result |
|---|---|
| Standard API P95 under 500 ms at expected normal load | **Met** for the expected launch size: up to about 100 employees acting at a realistic pace (≈ 5–15 of these virtual users). Not met at 250 very busy virtual users on large datasets. |
| Dashboard usable within 3 seconds | Met: dashboard P95 was 2.0 s at the heaviest level, under 0.8 s up to 100 users |
| Error rate under 1% | Met: 0% |
| No unexpected data loss, no duplicate business transactions | No loss or duplicate seen in the load test; concurrency rules proven by the integration tests |
| Reminder delay | Under 1 second |

**Not demonstrated**: the same figures on the Hostinger VPS. Run `npm run test:performance -- --sizes=10000 --users=10,25,50` on a staging copy of the VPS before launch, never on the live database.

## When you outgrow one API process

1. Measure first on the VPS (above).
2. Give the VPS more vCPU.
3. Run a second API container behind Nginx. Live updates then need the Socket.IO Redis adapter and sticky sessions, which **are not built yet**.
4. `DATABASE_POOL_MAX` (new, default 15) sets each process's pool. Keep API + worker pools well under PostgreSQL's `max_connections` (100).

## Front end

The production build compiles each page once and splits code by page, so the chart library loads only on the pages with charts (dashboard, analytics, pipeline). The calendar loads on demand (`next/dynamic`). There are no images except the logo. The browser tests check every page at 11 screen sizes with no failed requests and no script errors. A Lighthouse run was **not** made.

## Reproduce

```
npm run test:performance                                   # full run, about 12 minutes
npm run test:performance -- --sizes=100000 --users=100     # one level
```
Results go to `.e2e-logs/perf-results.json` (ignored by Git).
