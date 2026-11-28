# Security policy

## Report a vulnerability privately

Don't report security vulnerabilities in public issues, pull requests, or discussions.

Report them through GitHub's private vulnerability reporting: open the repository's **Security** tab and select **Report a vulnerability**. If you can't use GitHub, email team@irsal.ai with the subject "Security report".

Include:

- what an attacker can do, and which account or data it affects
- the steps to reproduce it, with the request, route, or file involved
- the commit you tested, or the date you tested irsal.ai

We'll acknowledge your report, keep you informed while we fix it, and credit you when the fix is public, if you want credit. Please give us a reasonable time to fix the problem before you disclose it.

## Scope

In scope:

- the code in this repository, on the `main` branch
- the hosted service at irsal.ai

When you test the hosted service:

- Use only accounts and data that you own.
- Don't access, change, or delete other people's data. If you reach it by accident, stop, and tell us what you saw.
- Don't run denial-of-service, load, or spam tests.
- Don't use social engineering or phishing, and don't test physical security.
- Don't trigger paid provider work at scale, such as image generation or social publishing.

Out of scope:

- vulnerabilities in third-party services, such as WorkOS, Stripe, Runware, or social platforms, unless Irsal uses them unsafely
- reports that need a compromised device or browser
- missing security headers or best-practice suggestions without a demonstrated impact

## Supported versions

Only the latest commit on `main` and the current hosted service receive security fixes.
