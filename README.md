# PkaaJobs
Recruitment &amp; Job Platform

## Foundation dashboard links

Append a fragment to the site's home URL to open a dashboard.

| Fragment | Required role in Foundation user_roles |
| --- | --- |
| `#/candidate` | candidate |
| `#/employer` | employer |
| `#/admin` | admin |

Visitors can browse vacancies without signing in. A dashboard link opens
the existing Supabase sign-in dialog for guests. After sign-in or session
restoration, the app checks the account's roles before opening the panel.
Closing the dialog cancels the pending destination. A missing or unverified
role leaves the requested dashboard closed.

This is a static site. The HTML remains public. Foundation row-level
security and server authorization must independently enforce data access.
Keep privileged keys out of the site. These links require no new migration
or hosting rewrite.

Run the offline checks from the repository root with Node.js and Chrome.

```sh
node tests/auth-static.mjs
node tests/auth-behavior.mjs
node tests/foundation-routes.mjs
node tests/browser-smoke.mjs
```

Set CHROME_BIN to your Chrome binary if it is not named google-chrome.
The browser checks use local fixtures and do not sign into Foundation.
