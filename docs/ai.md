# AI and document search

> **Planned, not built.** The product has no language model, chat or document search today. Documents are links with titles and dates, and their text isn't read. Choices marked "proposed" need the owner's approval after research.

## Aim

Answer questions about a company or market from real documents, as far back as the data goes, and show where each answer came from. For example: "What did this company say about its debt in the last five annual reports?"

## How it would work

```mermaid
flowchart LR
  A[Company reports<br/>and permitted web pages] --> B[Read text and tables]
  B --> C[Split by section, labelled<br/>with company, year and page]
  C --> D[(Postgres:<br/>text and vectors)]
  Q[Question] --> E[Find by keyword<br/>and by meaning]
  D --> E
  E --> F[Put the best first]
  F --> G[Language model writes<br/>from these passages only]
  G --> H{Is every claim<br/>in a passage?}
  H -->|yes| I[Answer with links<br/>to page and year]
  H -->|no| J[Say it wasn't found]
```

## Choices

| Part | Proposed | State |
|---|---|---|
| Storage | The same Postgres, with a vector extension | Proposed |
| Turning text into vectors | BGE-M3. MIT licence, many languages | Proposed |
| Search | Keyword and meaning together, then a second ranking | Proposed |
| Language model | To be compared: Gemini, models served by Groq, and open models | Not chosen |
| Cost | Free tiers and the owner's own credits. No paid plan | Decided |
| No good source found | Refuse to answer | Decided |
| Buy, sell or hold | Never | Decided |

## Sources

| Source | State |
|---|---|
| Companies' own investor pages | In use for links. Must obey robots.txt. Some companies refuse automated readers and are left out |
| US filings from the SEC | Linked when a contact address is set. Text not read |
| French filings, info-financiere | Open licence. Not built |
| UK filings | Reuse allowed, automated access still to be confirmed |
| EU portal | Due by July 2027 |
| China | No source cleared |
| Russia | On hold because of sanctions |

## Steps

| Step | Work |
|---|---|
| 1 | Research, shared with [machine learning](machine-learning.md#steps) |
| 2 | Write a test set of questions with known answers and pages, before building anything |
| 3 | Read and split one company's reports. Check tables by hand |
| 4 | Measure search alone: is the right page among the first results? |
| 5 | Add a language model. Measure correct answers, correct links and correct refusals |
| 6 | Add more companies, then more countries |
| 7 | Show it in the product once it passes the [guardrails](guardrails.md#before-any-model-ships) |

## What will be measured

| Measure | Question |
|---|---|
| Found | Was the right passage among the results? |
| Supported | Is each claim in the passage it links to? |
| Refused correctly | Did it say "not found" when the answer wasn't there? |
| Numbers | Do figures, units and years match the document exactly? |
| Speed and cost | How long and how much for each answer? |

Targets will be set after step 4, from measurements.
