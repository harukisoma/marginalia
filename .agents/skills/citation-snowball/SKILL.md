---
name: citation-snowball
description: Trace backward and forward citations from a known academic paper to find related work and document how each paper was found.
---

1. Identify the seed paper by DOI or arXiv ID. If you only have a title, search and confirm the title and year before choosing the seed. Ask for clarification if several plausible editions remain.
2. Use the [Semantic Scholar Academic Graph API](https://api.semanticscholar.org/api-docs/) or another citation index to retrieve references and papers citing the seed. Keep the direction attached to each result. Marginalia's paper editor exposes the same workflow in 「関連研究（Citation Snowball）」.
3. Read titles and abstracts to choose which papers to expand. Trace citations on the selected papers for another round. Keep a record of the direct parent paper for every hop and deduplicate by DOI or index ID. Check for alternate versions before counting papers separately.
4. Report the seed, the results with DOI or source links, the citation direction and parent, and why each paper is relevant. Label any incomplete result due to index coverage, rate limits, or unavailable abstracts. Verify citations against a source before reporting them.
