# Security

Found a way to cheat, or a security problem? Please report it privately with **Security → Report a vulnerability** on GitHub,
not in a public issue.

Cheating counts: seeing hidden cards, predicting a deal, or playing as someone else.

## Checking a deal

The server locks in the shuffle before a match and reveals it afterwards. To rebuild the deals of a
finished match:

```bash
npm run build
npm run verify:shuffle -- <seed> <commitment> [deals]
```
