# Security policy

## Reporting a vulnerability

Please don't open a public issue for a vulnerability. Report it privately with [Report a vulnerability](https://github.com/betterlib/typescript-bridge/security/advisories/new) on the repository's Security tab. A report is easiest to act on when it says:

- which versions of typescript-bridge, TypeScript and Node.js you use
- what an attacker controls, such as a source file or a tsconfig
- what happens, and what you expected instead

## Supported versions

Fixes go into a new release of the latest 0.x version. Older versions don't get backports, so please update to the latest release.

## What counts as a vulnerability

Source files, tsconfigs, file names and document URIs may come from people you don't trust. It is a vulnerability if such input makes typescript-bridge run code, changes objects outside the result, such as `Object.prototype`, or takes far more time than TypeScript itself needs for it.

These are not vulnerabilities in typescript-bridge:

- The `typescript` option names a module that is loaded and run, so never take it from untrusted input.
- A tsconfig can name files anywhere on the disk, and TypeScript reads them. To check untrusted projects, run the process where it can read only what it may.
- Crashes and slowness of TypeScript itself, such as with deeply nested JSON. Please report those to [TypeScript](https://github.com/microsoft/TypeScript/security).
