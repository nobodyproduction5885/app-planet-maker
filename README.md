# Planet Maker

**Fun project · Creative sandbox** · Source under review

Generate reproducible fictional worlds for tabletop games and stories.

[Current scope](docs/STATUS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## Try a small example

Start with [`fixtures/pmworld/top-down-demo/documents/world-bible.md`](fixtures/pmworld/top-down-demo/documents/world-bible.md).

Use the demo seed and check that names including Tír Solais survive a save and reimport. Treat exported worlds as fictional content.

## Scope and data

The portable demo includes a seeded fictional world with Unicode names. Try a copy and check that its names and identifiers survive export and reimport.

Use fictional inputs in a separate workspace. Keep credentials, personal data, exports and backups outside the checkout.

## Check the source

Use Node 24.18 or a compatible later 24.x release and `npm@11.16.0`. See [package scripts](package.json) for the full command list. Start in a clean checkout at the repository root.

```sh
npm ci --ignore-scripts
npm run build
```

Run `npm run test:acceptance-cli` to check argument handling, simulated host availability and the expected app document. The tests use synthetic observations and leave the installed app and its drivers alone. For a repeatability check, generate a disposable world twice with the same seed and compare the exported names and terrain. Record installed CLI acceptance separately.

These checks cover selected components. See [validation boundaries](docs/STATUS.md) before using the results to assess a release.

## License

[Source-available evaluation](LICENSE) applies to the original project material. Third-party components retain their own terms.
