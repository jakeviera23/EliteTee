# Error monitoring options for the free public launch

No services were purchased or activated.

## Launch posture

Use the first-party `client_error_events` table and the existing React error boundary. This needs no new vendor account and stores only a redacted message and sanitized path.

## Later options

| Service | Cost | Fit |
| --- | --- | --- |
| Sentry Developer | Free, 5,000 errors/month, 1 user | Best later choice for the Vite/React app |
| GlitchTip hosted | Free, 1,000 events/month | Smaller free allowance; Sentry SDK compatible |
| LaunchDarkly observability | Free, 5,000 errors/month | More than EliteTee needs for launch |
| Self-hosted GlitchTip | Infrastructure cost only | Only if vendor accounts are declined |

Sentry is the recommended next step after launch if Jake wants stack traces and source maps. Enable spike protection before sending production traffic.
