# Machine learning

> **Planned, not built.** No model is in the product. Today's reasons and findings are fixed rules, described in the [user guide](user-guide.md#what-counts-as-unusual). Nothing on this page is chosen until the research in step 1 is done.

## Aim

Help people understand a move sooner and judge it better. The same limit applies as everywhere else: explain, never advise. A model that says "buy" is out of scope, however accurate.

## Steps

| Step | Work | Done when |
|---|---|---|
| 1. Research | Problems that leading fintech companies and Y Combinator's requests for startups describe. Choose the ones this product can help with | A short list with sources, agreed by the owner |
| 2. Data | Find public datasets whose terms allow training. Record licence, period and gaps for each | Every dataset has a clear yes |
| 3. Baseline | Turn today's fixed rules into a score on past data | There is a number to beat |
| 4. Tournament | Compare model families on the same data and the same test periods | A table of results, including the failures |
| 5. Product | Add the winner behind a switch, beside the rule it replaces | It passes the [guardrails](guardrails.md#before-any-model-ships) |

## Candidate questions

These are ideas to test in step 1, not commitments.

| Question | Why it may help | What the answer looks like |
|---|---|---|
| Is this move unusual, given what the market and sector did? | Today's rule compares a share only with itself | A score with the reason |
| How large could the next days' swings be? | Shows risk without guessing a direction | A range with a stated chance |
| Which past days looked like today? | People learn from examples | Dated examples, good and bad outcomes alike |
| Which documents usually come with moves like this one? | Points to where to read | Ranked links |

Predicting the direction of a price is the weakest candidate. It is hard to do better than chance, easy to fool oneself about, and close to advice.

## Candidate inputs

| Group | Examples |
|---|---|
| Price | Returns over several periods, gaps, distance from the year's range |
| Swings | Past volatility, day range, India VIX |
| Volume | Against its own median |
| Market | Index, sector, currency, oil, yields |
| Calendar | Results dates, expiry days, holidays |
| Economy | Inflation, growth and rates, as first published |
| Documents | Kind and date of new filings |

## Candidate model families

Start simple, and add complexity only when it earns its place.

| Family | Use |
|---|---|
| Fixed rules and medians | The baseline |
| Linear and logistic regression | Easy to explain |
| GARCH-type models | Swings |
| Gradient-boosted trees | Mixed inputs in tables |
| Sequence models | Only if they clearly beat the trees |
| Anomaly detection | Unusual days without labels |

## How results will be judged

1. **Split by time.** Train on the past and test on later periods. Never shuffle days.
2. **No peeking.** Use only what was known on the day, including figures before later revisions.
3. **Include companies that failed or left the exchange.** Leaving them out makes results look better than they were.
4. **Keep a last period untouched** until the end, and use it once.
5. **Compare with the baseline and with "nothing changes".**
6. **Check that stated chances are true.** If a range claims 80%, about 80% of outcomes should fall inside it.
7. **Write down every attempt.** Testing many ideas finds lucky ones.

## Data limits already known

| Source | Limit |
|---|---|
| FRED | Its terms bar storing, so stored FRED data won't be used for training |
| Prices read with a person's own key | Stay on that person's device. They aren't collected for training |
| NSE website, Yahoo Finance | Terms bar automated collection |
| FinBERT, TimesFM 3.0 | Licences are non-commercial, so they were ruled out |

Where the training history will come from is the largest open question.
