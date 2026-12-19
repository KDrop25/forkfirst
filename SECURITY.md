# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security problems.

Email the maintainers at the address published on the ForkFirst site, with the subject line "Security". If no address is published yet, open a private security advisory on the GitHub repository instead.

Include what you found, how to reproduce it, and the version or commit. We aim to reply within five working days.

## Scope

In scope: the worker, the database schema, the GitHub client, and any published deployment of ForkFirst.

Out of scope: denial-of-service by volume, findings that need a compromised GitHub account, and social engineering.

## What we store

ForkFirst stores public issue metadata (repo, number, title, the first 500 characters of the body, labels) and, once Phase 2 ships, account data needed for sign-in and alerts. Resume text is never written to the database, logs or backups.

## Secrets

Tokens live in environment variables only. Never commit `.env`. If you find a committed secret, report it through the channel above and treat it as compromised.
