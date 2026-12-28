# Planet Maker · Current scope

Generate reproducible fictional worlds for tabletop games and stories.

The portable demo includes a seeded fictional world with Unicode names. Try a copy and check that its names and identifiers survive export and reimport.

## Validation boundaries

Start with the [source instructions](../README.md) and the [example or implementation](../fixtures/pmworld/top-down-demo/documents/world-bible.md). Compare the observed result with the expected behavior before relying on it.

Run `python scripts/check-public-source.py` with Python 3.10 or later for an offline link and inventory check. It does not install dependencies, start a service or validate application behavior.

## Test references

- [`tests/components/AlphaLifecycle.test.tsx`](../tests/components/AlphaLifecycle.test.tsx)
- [`tests/components/MapPreview.test.tsx`](../tests/components/MapPreview.test.tsx)
- [`tests/components/Page.test.tsx`](../tests/components/Page.test.tsx)

## Reporting results

Record the commit, operating system, tool versions, exact command and observed output. Distinguish source checks from interactive use, installation and release qualification. Mark checks that require unavailable inputs as unverified.
