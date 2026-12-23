# Private dashboard access

H09 uses Tailscale Serve to make the loopback dashboard reachable over HTTPS from a device in the same tailnet. The backend accepts a remote request only when Serve supplies the selected Director's `Tailscale-User-Login` identity. Local review continues on `127.0.0.1`. The macOS Tailscale client and its tailnet must be connected on the Mac and phone. [Tailscale Serve and identity headers](https://tailscale.com/docs/features/tailscale-serve)

Set `FORWARD_LOOP_TAILSCALE_HOST` to the Mac's Tailscale DNS name without a trailing dot. Set `FORWARD_LOOP_DIRECTOR_LOGIN` to the Director's exact Tailscale login name. Keep machine-specific values in `.local/` or the host's secret manager. Start the dashboard with both variables in its environment, then configure Serve to forward its local port.

```sh
npm start -- .local/pilot.sqlite
/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 4317
/Applications/Tailscale.app/Contents/MacOS/Tailscale serve status
```

Open the displayed HTTPS URL on the phone. Check that the inbox loads, a review form can be submitted from the same origin, and another tailnet identity gets a 403 response. Disconnecting the phone from the tailnet or removing its device access revokes its route. To disable the dashboard route on the Mac, run `Tailscale serve reset`. The dashboard itself stays bound to loopback. [Tailscale Serve controls](https://tailscale.com/docs/reference/tailscale-cli/serve)

The local dashboard process and Telegram worker still share the macOS user account. H09 worker identity isolation remains required before H10 runs a live coding agent.
