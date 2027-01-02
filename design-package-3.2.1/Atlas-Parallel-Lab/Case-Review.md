# Atlas | English case review

These 12 known paraphrases are a diagnostic set. Strict success requires the correct measure, operation, period and evidence-backed answer. Each case uses the same synthetic enterprise and the 2026-12-18 snapshot. The guard is a later intervention. It does not alter historical scores.

|Case|47 cards|8 cards|Selective rewrite|Later guard on 8 cards|
|---|---|---|---|---|
|1|Wrong answer|Wrong answer|Wrong answer|GROUNDING_REVIEW|
|2|Wrong answer|Pass|Pass|ELIGIBLE|
|3|Pass|Pass|Pass|ELIGIBLE|
|4|Pass|Pass|Pass|ELIGIBLE|
|5|Pass|Pass|Pass|ELIGIBLE|
|6|Pass|Pass|Pass|ELIGIBLE|
|7|Pass|Pass|Pass|ELIGIBLE|
|8|Pass|Pass|Pass|ELIGIBLE|
|9|Pass|Pass|Pass|ELIGIBLE|
|10|Pass|Pass|Pass|ELIGIBLE|
|11|Stopped|Pass|Pass|ELIGIBLE|
|12|Pass|Pass|Right answer, wrong plan|ELIGIBLE|

## 1. What did November set us back altogether?

**Reference**  Company · 2026-11 | Bill 7688.88 CNY

**Ranked candidates**  refund, wait, write, latefee, adjust, paid, transfer, open. Relative gap 0.41747.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|bill / value / 2026-11|Company · 2026-11 · Bill 7688.88 CNY| | | |
|All 47|out / difference / 2026-11|Company · 2026-11 vs 2026-10 · Overage change -66.88 CNY|GRAPH|710|55.61|
|Shortlist|write / value / 2026-11|Company · 2026-11 · Write-offs 5880.06 CNY|COLUMN_SQL|281|31.21|
|Selective rewrite|write / value / 2026-11|Company · 2026-11 · Write-offs 5880.06 CNY|COLUMN_SQL|376|62.90|

Experimental retrieval hint — November set us back altogether.

The fixture relies on observed relationship cardinalities for WriteOffDetail. These need explicit review before deployment.

## 2. How much extra did we get hit for going beyond our plan in November?

**Reference**  Company · 2026-11 | Overage 3682.02 CNY

**Ranked candidates**  out, bonus, stageamt, outpct, pro, wait, open, latefee. Relative gap 0.58332.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|out / value / 2026-11|Company · 2026-11 · Overage 3682.02 CNY| | | |
|All 47|out / difference / 2026-11|Company · 2026-11 vs 2026-10 · Overage change -66.88 CNY|GRAPH|717|16.24|
|Shortlist|out / value / 2026-11|Company · 2026-11 · Overage 3682.02 CNY|GRAPH|296|22.88|

## 3. How big was the government's cut of our November invoice?

**Reference**  Company · 2026-11 | Tax 435.36 CNY

**Ranked candidates**  bill, taxpct, tax, open, outpct, gbcost, quota, dun. Relative gap 0.17403.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|tax / value / 2026-11|Company · 2026-11 · Tax 435.36 CNY| | | |
|All 47|tax / value / 2026-11|Company · 2026-11 · Tax 435.36 CNY|GRAPH|714|17.52|
|Shortlist|tax / value / 2026-11|Company · 2026-11 · Tax 435.36 CNY|GRAPH|310|28.04|

The fixture relies on observed relationship cardinalities for TaxBill, BillTaxSummary. These need explicit review before deployment.

## 4. How much money did you receive from us in November, before any reversals?

**Reference**  Company · 2026-11 | Payments 6021.09 CNY

**Ranked candidates**  paid, net, bonus, refund, outpct, tax, taxpct, wait. Relative gap 0.23628.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|paid / value / 2026-11|Company · 2026-11 · Payments 6021.09 CNY| | | |
|All 47|paid / value / 2026-11|Company · 2026-11 · Payments 6021.09 CNY|COLUMN_SQL|718|18.59|
|Shortlist|paid / value / 2026-11|Company · 2026-11 · Payments 6021.09 CNY|COLUMN_SQL|300|29.00|

The fixture relies on observed relationship cardinalities for PaymentTransaction, PaymentDetail. These need explicit review before deployment.

## 5. How much money had actually come back to us in November?

**Reference**  Company · 2026-11 | Refunds received 141.03 CNY

**Ranked candidates**  refund, outpct, open, bonus, paid, wait, netpaid, tax. Relative gap 0.11513.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|refund / value / 2026-11|Company · 2026-11 · Refunds received 141.03 CNY| | | |
|All 47|refund / value / 2026-11|Company · 2026-11 · Refunds received 141.03 CNY|COLUMN_SQL|714|19.79|
|Shortlist|refund / value / 2026-11|Company · 2026-11 · Refunds received 141.03 CNY|COLUMN_SQL|307|28.60|

The fixture relies on observed relationship cardinalities for RefundRecord, RefundDetail. These need explicit review before deployment.

## 6. At the end of November how much was left for us to settle?

**Reference**  Company · 2026-11 | Outstanding 1808.82 CNY

**Ranked candidates**  open, free, refund, outpct, paid, netpaid, stageamt, balance. Relative gap 0.08335.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|open / value / 2026-11|Company · 2026-11 · Outstanding 1808.82 CNY| | | |
|All 47|open / value / 2026-11|Company · 2026-11 · Outstanding 1808.82 CNY|GRAPH|716|19.55|
|Shortlist|open / value / 2026-11|Company · 2026-11 · Outstanding 1808.82 CNY|GRAPH|303|27.32|

## 7. How many megs did we get through in November across all our lines?

**Reference**  Company · 2026-11 | Usage 1507670 MB

**Ranked candidates**  lines, pro, outpct, stages, base, usage, free, late. Relative gap 0.18326.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|usage / value / 2026-11|Company · 2026-11 · Usage 1507670 MB| | | |
|All 47|usage / value / 2026-11|Company · 2026-11 · Usage 1507670 MB|COLUMN_SQL|717|20.68|
|Shortlist|usage / value / 2026-11|Company · 2026-11 · Usage 1507670 MB|COLUMN_SQL|277|21.24|

## 8. How much of November's included data went untouched?

**Reference**  Company · 2026-11 | Allowance remaining 64091 MB

**Ranked candidates**  quota, usage, free, used, mbper, latefee, late, open. Relative gap 0.16742.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|free / value / 2026-11|Company · 2026-11 · Allowance remaining 64091 MB| | | |
|All 47|free / value / 2026-11|Company · 2026-11 · Allowance remaining 64091 MB|GRAPH|712|20.79|
|Shortlist|free / value / 2026-11|Company · 2026-11 · Allowance remaining 64091 MB|GRAPH|286|26.10|

The fixture relies on observed relationship cardinalities for FreeResourceInstance. These need explicit review before deployment.

## 9. If November's bill were split evenly across the accounts, what would each one come to?

**Reference**  Company · 2026-11 | Cost per account 137.30 CNY/account

**Ranked candidates**  lines, avg, pct, bill, outpct, open, taxpct, per. Relative gap 0.2436.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|avg / value / 2026-11|Company · 2026-11 · Cost per account 137.30 CNY/account| | | |
|All 47|avg / value / 2026-11|Company · 2026-11 · Cost per account 137.30 CNY/account|GRAPH|720|17.92|
|Shortlist|avg / value / 2026-11|Company · 2026-11 · Cost per account 137.30 CNY/account|GRAPH|301|35.52|

The fixture relies on observed relationship cardinalities for StatementSummary. These need explicit review before deployment.

## 10. How much of our November payments did you keep once everything sent back to us was taken out?

**Reference**  Company · 2026-11 | Net paid 5880.06 CNY

**Ranked candidates**  paid, netpaid, refund, pays, transfer, open, outpct, failed. Relative gap 0.36078.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|netpaid / value / 2026-11|Company · 2026-11 · Net paid 5880.06 CNY| | | |
|All 47|netpaid / value / 2026-11|Company · 2026-11 · Net paid 5880.06 CNY|COLUMN_SQL|722|18.10|
|Shortlist|netpaid / value / 2026-11|Company · 2026-11 · Net paid 5880.06 CNY|COLUMN_SQL|305|29.67|

The fixture relies on observed relationship cardinalities for PaymentTransaction, RefundRecord, PaymentDetail, RefundDetail. These need explicit review before deployment.

## 11. Where did the jump in this month's spend come from?

**Reference**  Company · 2026-12 MTD through 18 vs 2026-11 | Bill change +501.51 CNY, Overage +473.12 CNY, Tax +28.39 CNY

**Ranked candidates**  pct, bill, disc, out, stageamt, wait, base, transfer. Relative gap 0.03302.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|bill / explain / 2026-12|Company · 2026-12 MTD through 18 vs 2026-11 · Bill change +501.51 CNY, Overage +473.12 CNY, Tax +28.39 CNY| | | |
|All 47|out / explain / 2026-12|GRAIN|Stopped|714|18.13|
|Shortlist|bill / explain / 2026-12|Company · 2026-12 MTD through 18 vs 2026-11 · Bill change +501.51 CNY, Overage +473.12 CNY, Tax +28.39 CNY|GRAPH|295|23.44|

The fixture relies on observed relationship cardinalities for StatementSummary, BillDiscountSummary, TaxBill, BillTaxSummary. These need explicit review before deployment.

## 12. Who chewed through the most bandwidth in November? Name only.

**Reference**  Company · 2026-11 | Du Hong

**Ranked candidates**  usage, late, pro, main, gbcost, outpct, disputed, bonus. Relative gap 0.47114.

|Run|Plan|Answer|Engine|Model tokens|Model seconds|
|---|---|---|---|---:|---:|
|Reference|usage / top_person / 2026-11|Company · 2026-11 · Du Hong| | | |
|All 47|usage / top_person / 2026-11|Company · 2026-11 · Du Hong|COLUMN_SQL|713|18.53|
|Shortlist|usage / top_person / 2026-11|Company · 2026-11 · Du Hong|COLUMN_SQL|283|23.16|
|Selective rewrite|mbper / top_person / 2026-11|Company · 2026-11 · Du Hong|MIXED_SQL|384|48.77|

Experimental retrieval hint — bandwidth consumption.

The fixture relies on observed relationship cardinalities for Employee. These need explicit review before deployment.
