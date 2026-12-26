# Protecting a server that can be reached from outside

The Otenvi server has **no sign-in of its own**. Anyone who can reach its port can read and change the whole
catalogue, print labels and use the AI keys stored on it. That is fine on a home network. A server that answers on
the internet has to be protected by whatever stands in front of it. This was decided on 2026-11-27: protection is
the reverse proxy's job, and the server stays without accounts.

There are three ways to use the app away from home. Pick one.

## 1. Do not expose it: home network only

Leave the server's port closed to the outside. The app works at home and shows its own copy of the catalogue
(search, where things are) everywhere else. Nothing to set up.

## 2. A VPN (Tailscale, WireGuard)

The server stays closed to the internet and the phone reaches it through the VPN. In the app, Settings → Server has
a second field for the address the server has on the VPN; the app uses whichever of the two addresses answers and
changes over by itself. `docs/self-hosting.md` shows this with `tailscale serve`.

## 3. A reverse proxy that asks for a key

The app can send a fixed header with every request, pictures and uploads included: `X-Inventory-Key`, with the
value typed into "Access key" on the set-up page or in Settings → Server. The server ignores the header. The proxy
is what checks it: requests that carry the right key go through, everything else gets the proxy's own sign-in or
is refused.

Rules for this to be safe:

- **HTTPS only.** The key travels with every request; over plain HTTP anyone on the way can read it.
- **A long random key**, for example the output of `openssl rand -hex 32`. It is a password for the whole
  catalogue. To change it, change it in the proxy and then in the app.
- **Refuse by default.** The rule that lets the key in must be the only way past, apart from the proxy's own
  sign-in for the web page.
- The server's port itself must not be reachable from outside, only the proxy.

Example for Caddy. The web page is behind a password, and the app gets in with the key:

```caddyfile
inventory.example.com {
	# the app: every request carries the key
	@app header X-Inventory-Key "PUT-THE-LONG-RANDOM-KEY-HERE"
	handle @app {
		reverse_proxy 127.0.0.1:4949
	}

	# everything else (the web page in a browser): a password
	handle {
		basic_auth {
			# caddy hash-password
			you $2a$14$REPLACE_WITH_THE_HASH
		}
		reverse_proxy 127.0.0.1:4949
	}
}
```

The same with nginx is an `if ($http_x_inventory_key != "…") { return 401; }` in the `location` that proxies to the
server; with Traefik, a `Headers` rule on the router.

What the app shows when the proxy refuses it: "Something in front of the server asked for a sign-in" on the set-up
page, and "Not connected" afterwards, with the phone's own copy of the catalogue.

## The link on a printed label

A label's QR code holds `<the server's public address>/q/<code>` (`PUBLIC_URL`). Scanned inside the app
it opens the container whatever the address is. Scanned with the phone's camera it opens that address in a browser,
so it meets the proxy's sign-in like any other page.
