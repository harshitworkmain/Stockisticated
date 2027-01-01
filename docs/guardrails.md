# Guardrails

What the product must never do, and how that is kept. Rules for AI apply before any AI is added.

## In force today

| Rule | How it is kept |
|---|---|
| No buy, sell or hold | Reasons come from fixed rules with fixed wording. The desktop and web apps say so on every page |
| An old price is never shown as live | Each price carries a mark and a time. Both copies of the rules are tested |
| A failed read is never hidden | The error shows, and the last good price keeps its real age |
| No guess without enough data | Comparisons need 30 past days. Without them the page says "Can't compare yet" |
| Limits are stated | Findings say when a link is weak or a run may be chance |
| Every source is named | Credits show where a source asks for them |
| Keys stay on the device | They go only to the source they belong to |
| Sites that refuse robots aren't read | The page reader obeys robots.txt, waits between companies and doesn't work around blocks |
| Terms are checked first | Sources whose terms bar this use are listed as not used |

## Words

| Say | Don't say |
|---|---|
| "Rose 4.2%, about 3 times its usual day" | "Strong buy signal" |
| "Runs like this happen by chance too" | "The trend will continue" |
| "We couldn't find this in the documents" | A likely-sounding answer |

In India, buy, sell or hold recommendations need registration with SEBI, even when they rest only on price charts. This product isn't registered, so this is a legal line as well as a design choice.

## Before any model ships

**Planned.** No model is in the product yet. A model or AI feature must pass all of these first.

| Area | Requirement |
|---|---|
| Advice | Requests such as "should I buy this?" get facts and a plain explanation of why there is no recommendation. Tested with many wordings |
| Sources | Every factual sentence links to a document and page. No link, no claim |
| Refusal | Says when it doesn't know. Wrong refusals and wrong answers are both measured |
| Numbers | Taken from the document or worked out by code, never written from the model's memory |
| Dates | Shows the period a fact is about, and warns when a newer document exists |
| Uncertainty | Predictions are ranges with a stated chance, and past accuracy is shown beside them |
| Hidden instructions | Text inside documents and web pages is treated as content. It can't change what the system does |
| Access | The model has no keys, can't place orders and can't change a list |
| Privacy | Watchlists, sync codes and keys aren't sent to a model provider. Questions are sent only after the person is told |
| Labels | AI-written text is marked as AI-written |
| Off switch | Each AI feature can be turned off, and the rest works without it |
| Cost | A daily limit, so a fault or misuse can't run up a bill |

## Testing them

1. Keep a list of test questions in the repository: normal, out of scope, advice-seeking, and ones with hidden instructions.
2. Run it on every change to a model, prompt or search step.
3. A feature that fails an advice, source or hidden-instruction test doesn't ship.
4. Record results in the [master context](MASTER_CONTEXT.md#9-results) with the date.
